"use server";

import { db } from "@/lib/db";
import { SimulatedMarketDataProvider } from "@/lib/quantia/providers/SimulatedMarketDataProvider";
import { ScoringEngine } from "@/lib/quantia/engines/ScoringEngine";
import { ScenarioEngine } from "@/lib/quantia/engines/ScenarioEngine";
import { LearningEngine } from "@/lib/quantia/engines/LearningEngine";

// Action 1: Get all forex pairs
export async function getForexPairs() {
  try {
    if (!db) return [];
    return await db.forexPair.findMany({
      where: { isActive: true },
      orderBy: { symbol: "asc" },
    });
  } catch (error) {
    console.error("Error in getForexPairs action:", error);
    return [];
  }
}

// Action 2: Run complete quantitative analysis and save results
export async function analyzePairAction(symbol: string, timeframe: string) {
  try {
    if (!db) throw new Error("Database offline");

    const provider = new SimulatedMarketDataProvider();
    // Retrieve 250 bars to compute SMA200 and long oscillators properly
    const bars = await provider.getHistoricalBars(symbol, timeframe, 250);
    const tick = await provider.getLatestTick(symbol);

    // Save bar prices to DB to build a history that the learning engine can trace
    // Only write bars that do not conflict with the unique constraint
    const baseDate = new Date();
    await db.$transaction(
      bars.slice(bars.length - 50).map((b) =>
        db.ohlcBar.upsert({
          where: {
            pair_timeframe_timestamp: {
              pair: symbol,
              timeframe,
              timestamp: b.timestamp,
            },
          },
          update: {
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            spread: b.spread,
            atr: b.atr,
          },
          create: {
            pair: symbol,
            timeframe,
            timestamp: b.timestamp,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            spread: b.spread,
            atr: b.atr,
          },
        })
      )
    );

    // Run Scoring Engine
    const analysis = await ScoringEngine.analyze(symbol, timeframe, bars, tick.spread);

    // Create AnalysisLog entry
    const log = await db.analysisLog.create({
      data: {
        pair: symbol,
        timeframe,
        score: analysis.score,
        confidence: analysis.confidence,
        riskScore: analysis.riskScore,
        techScore: analysis.techScore,
        trendScore: analysis.trendScore,
        priceActionScore: analysis.priceActionScore,
        newsScore: analysis.newsScore,
        macroScore: analysis.macroScore,
        sentimentScore: analysis.sentimentScore,
        correlationScore: analysis.correlationScore,
        explanation: JSON.stringify({
          technical: analysis.technicalSignals.explanation,
          trend: analysis.trendSignals.explanation,
          priceAction: analysis.priceActionSignals.explanation,
          news: analysis.newsSignals.explanation,
          calendar: analysis.calendarSignals.explanation,
          correlation: analysis.correlationSignals.explanation,
          sentiment: analysis.sentimentSignals.explanation,
          risk: analysis.riskSignals.explanation,
          warnings: analysis.riskSignals.warnings,
          mathematicalBreakdown: analysis.mathematicalBreakdown,
        }),
        modelVersion: analysis.modelVersion,
        // New Market Intelligence fields
        dominantHypothesisId: analysis.hypotheses?.[0]?.id || null,
        dominantHypothesisTitle: analysis.hypotheses?.[0]?.title || null,
        marketPhase: analysis.marketState?.trend.phase || null,
        trendStructure: analysis.marketState?.trend.structure || null,
        volatilityRegime: analysis.marketState?.volatility.regime || null,
        marketStateJson: analysis.marketState ? JSON.stringify(analysis.marketState) : null,
        hypothesesJson: analysis.hypotheses ? JSON.stringify(analysis.hypotheses) : null,
      },
    });

    // Generate Scenarios
    const scenarioSet = ScenarioEngine.generate(analysis, tick.price);

    // Save Trade Scenarios
    const savedScenarios = await Promise.all([
      db.tradeScenario.create({
        data: {
          analysisId: log.id,
          direction: "BULL",
          probability: scenarioSet.bull.probability,
          entryPrice: scenarioSet.bull.entryPrice,
          stopLoss: scenarioSet.bull.stopLoss,
          takeProfit: scenarioSet.bull.takeProfit,
          invalidationTrigger: scenarioSet.bull.invalidationTrigger,
          catalysts: JSON.stringify(scenarioSet.bull.catalysts),
          risks: JSON.stringify(scenarioSet.bull.risks),
          status: "PENDING",
        },
      }),
      db.tradeScenario.create({
        data: {
          analysisId: log.id,
          direction: "BEAR",
          probability: scenarioSet.bear.probability,
          entryPrice: scenarioSet.bear.entryPrice,
          stopLoss: scenarioSet.bear.stopLoss,
          takeProfit: scenarioSet.bear.takeProfit,
          invalidationTrigger: scenarioSet.bear.invalidationTrigger,
          catalysts: JSON.stringify(scenarioSet.bear.catalysts),
          risks: JSON.stringify(scenarioSet.bear.risks),
          status: "PENDING",
        },
      }),
      db.tradeScenario.create({
        data: {
          analysisId: log.id,
          direction: "NEUTRAL",
          probability: scenarioSet.neutral.probability,
          entryPrice: scenarioSet.neutral.entryPrice,
          stopLoss: scenarioSet.neutral.stopLoss,
          takeProfit: scenarioSet.neutral.takeProfit,
          invalidationTrigger: scenarioSet.neutral.invalidationTrigger,
          catalysts: JSON.stringify(scenarioSet.neutral.catalysts),
          risks: JSON.stringify(scenarioSet.neutral.risks),
          status: "PENDING",
        },
      }),
    ]);

    // Automatically check outcomes of previous pending trades
    await LearningEngine.evaluateOutcomes();

    // Automatically check outcomes of open paper trades
    try {
      const openTrades = await db.paperTrade.findMany({
        where: { status: "OPEN" },
      });
      for (const t of openTrades) {
        await LearningEngine.evaluatePaperTrade(t.id);
      }
    } catch (err) {
      console.error("Error evaluating open paper trades in action:", err);
    }

    return {
      success: true,
      analysis,
      scenarios: {
        bull: savedScenarios[0],
        bear: savedScenarios[1],
        neutral: savedScenarios[2],
      },
      bars,
      currentPrice: tick.price,
      spread: tick.spread,
    };
  } catch (error: any) {
    console.error("Error in analyzePairAction:", error);
    return {
      success: false,
      error: error.message || "An error occurred during quantitative analysis.",
    };
  }
}

// Action 3: Get metrics and weights history
export async function getPerformanceMetrics() {
  try {
    if (!db) return null;

    const latestMetrics = await db.performanceMetric.findFirst({
      orderBy: { timestamp: "desc" },
    });

    const activeConfig = await db.modelConfiguration.findFirst({
      where: { isActive: true },
    });

    const totalAnalyses = await db.analysisLog.count();
    const totalScenarios = await db.tradeScenario.count();
    const completedScenarios = await db.tradeScenario.findMany({
      where: { status: "COMPLETED" },
      orderBy: { updatedAt: "desc" },
      take: 5,
    });

    return {
      metrics: latestMetrics,
      weights: activeConfig,
      totalAnalyses,
      totalScenarios,
      recentTrades: completedScenarios,
    };
  } catch (error) {
    console.error("Error in getPerformanceMetrics:", error);
    return null;
  }
}

// Action 4: Run a simulated backtest to populate data and trigger dynamic learning
export async function runSimulatedBacktestAction(symbol: string, timeframe: string) {
  try {
    if (!db) throw new Error("Database offline");

    const provider = new SimulatedMarketDataProvider();
    
    // We will generate 30 historical analyses backwards in time to simulate active trade feedback
    const baseDate = new Date();
    const stepMs = 4 * 60 * 60 * 1000; // 4 hours step

    console.log(`Starting simulated backtest for ${symbol}...`);

    let simulationsAdded = 0;

    for (let step = 30; step > 0; step--) {
      const stepTime = new Date(baseDate.getTime() - step * stepMs);
      
      // Seed a historical bar set ending at stepTime
      const seedRand = new SimulatedMarketDataProvider();
      const allBars = await seedRand.getHistoricalBars(symbol, timeframe, 150);
      
      // Shift timestamps of bars to match historical timeline
      const shiftedBars = allBars.map((b, idx) => ({
        ...b,
        timestamp: new Date(stepTime.getTime() - (150 - idx) * (stepMs / 4)),
      }));

      // Write historical bars to DB
      await db.$transaction(
        shiftedBars.slice(shiftedBars.length - 20).map((b) =>
          db.ohlcBar.upsert({
            where: {
              pair_timeframe_timestamp: {
                pair: symbol,
                timeframe,
                timestamp: b.timestamp,
              },
            },
            update: {
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume,
              spread: b.spread,
              atr: b.atr,
            },
            create: {
              pair: symbol,
              timeframe,
              timestamp: b.timestamp,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume,
              spread: b.spread,
              atr: b.atr,
            },
          })
        )
      );

      const latestBar = shiftedBars[shiftedBars.length - 1];

      // Run Scoring
      const analysis = await ScoringEngine.analyze(symbol, timeframe, shiftedBars, latestBar.spread);

      // Create historical AnalysisLog
      const log = await db.analysisLog.create({
        data: {
          pair: symbol,
          timeframe,
          timestamp: stepTime,
          score: analysis.score,
          confidence: analysis.confidence,
          riskScore: analysis.riskScore,
          techScore: analysis.techScore,
          trendScore: analysis.trendScore,
          priceActionScore: analysis.priceActionScore,
          newsScore: analysis.newsScore,
          macroScore: analysis.macroScore,
          sentimentScore: analysis.sentimentScore,
          correlationScore: analysis.correlationScore,
          explanation: JSON.stringify({
            technical: analysis.technicalSignals.explanation,
            trend: analysis.trendSignals.explanation,
            priceAction: analysis.priceActionSignals.explanation,
            news: analysis.newsSignals.explanation,
            calendar: analysis.calendarSignals.explanation,
            correlation: analysis.correlationSignals.explanation,
            sentiment: analysis.sentimentSignals.explanation,
            risk: analysis.riskSignals.explanation,
            warnings: analysis.riskSignals.warnings,
          }),
          modelVersion: analysis.modelVersion,
          // New Market Intelligence fields
          dominantHypothesisId: analysis.hypotheses?.[0]?.id || null,
          dominantHypothesisTitle: analysis.hypotheses?.[0]?.title || null,
          marketPhase: analysis.marketState?.trend.phase || null,
          trendStructure: analysis.marketState?.trend.structure || null,
          volatilityRegime: analysis.marketState?.volatility.regime || null,
          marketStateJson: analysis.marketState ? JSON.stringify(analysis.marketState) : null,
          hypothesesJson: analysis.hypotheses ? JSON.stringify(analysis.hypotheses) : null,
        },
      });

      // Generate Scenarios
      const scenarioSet = ScenarioEngine.generate(analysis, latestBar.close);

      // Choose a scenario to activate (higher probability one)
      const isBull = scenarioSet.bull.probability > scenarioSet.bear.probability;
      const activeDir = isBull ? "BULL" : "BEAR";
      const activeScen = isBull ? scenarioSet.bull : scenarioSet.bear;

      // Save a trade scenario marked as ACTIVE (historically)
      await db.tradeScenario.create({
        data: {
          analysisId: log.id,
          direction: activeDir,
          probability: activeScen.probability,
          entryPrice: activeScen.entryPrice,
          stopLoss: activeScen.stopLoss,
          takeProfit: activeScen.takeProfit,
          invalidationTrigger: activeScen.invalidationTrigger,
          catalysts: JSON.stringify(activeScen.catalysts),
          risks: JSON.stringify(activeScen.risks),
          status: "ACTIVE",
          createdAt: stepTime,
        },
      });

      simulationsAdded++;
    }

    // After inserting historical active trades, let's write newer bars to simulate the timeline progress
    const forwardBars = await provider.getHistoricalBars(symbol, timeframe, 100);
    await db.$transaction(
      forwardBars.map((b) =>
        db.ohlcBar.upsert({
          where: {
            pair_timeframe_timestamp: {
              pair: symbol,
              timeframe,
              timestamp: b.timestamp,
            },
          },
          update: {
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            spread: b.spread,
            atr: b.atr,
          },
          create: {
            pair: symbol,
            timeframe,
            timestamp: b.timestamp,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
            spread: b.spread,
            atr: b.atr,
          },
        })
      )
    );

    // Trigger outcome check and weight calibration
    const outcomeResult = await LearningEngine.evaluateOutcomes();

    return {
      success: true,
      simulationsAdded,
      outcomeResult,
    };
  } catch (error: any) {
    console.error("Error running backtest action:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}

// Action 5: Open a new paper trade
export async function openPaperTradeAction(
  analysisLogId: string,
  direction: string,
  entryPrice: number,
  stopLoss: number,
  takeProfit: number
) {
  try {
    if (!db) throw new Error("Database offline");

    const analysis = await db.analysisLog.findUnique({
      where: { id: analysisLogId },
    });

    if (!analysis) throw new Error("Analysis log not found");

    const trade = await db.paperTrade.create({
      data: {
        analysisLogId,
        pair: analysis.pair,
        timeframe: analysis.timeframe,
        direction,
        entryPrice,
        stopLoss,
        takeProfit1: takeProfit,
        hypothesisId: analysis.dominantHypothesisId ?? "UNKNOWN",
        hypothesisTitle: analysis.dominantHypothesisTitle ?? "Hypothesis",
        confidenceAtEntry: analysis.confidence,
        riskAtEntry: analysis.riskScore,
        scoreAtEntry: analysis.score,
        status: "OPEN",
        result: "UNKNOWN",
      },
    });

    return {
      success: true,
      trade,
    };
  } catch (error: any) {
    console.error("Error in openPaperTradeAction server action:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}

// Action 6: Close an open paper trade manually
export async function closePaperTradeAction(tradeId: string, closePrice: number) {
  try {
    if (!db) throw new Error("Database offline");

    const trade = await db.paperTrade.findUnique({
      where: { id: tradeId },
    });

    if (!trade) throw new Error("Paper trade not found");

    const pipDecimal = trade.entryPrice > 50 ? 2 : 4;
    const pipMultiplier = Math.pow(10, pipDecimal);

    const pnlPips = trade.direction === "BULL"
      ? (closePrice - trade.entryPrice) * pipMultiplier
      : (trade.entryPrice - closePrice) * pipMultiplier;

    let result = "MANUAL_CLOSE";
    if (pnlPips > 0.1) {
      result = "WIN";
    } else if (pnlPips < -0.1) {
      result = "LOSS";
    } else {
      result = "BREAKEVEN";
    }

    const updated = await db.paperTrade.update({
      where: { id: tradeId },
      data: {
        status: "CLOSED",
        result,
        closePrice,
        closedAt: new Date(),
        pnlPips,
      },
    });

    const evaluated = await LearningEngine.evaluatePaperTrade(tradeId);

    return {
      success: true,
      trade: evaluated || updated,
    };
  } catch (error: any) {
    console.error("Error in closePaperTradeAction server action:", error);
    return {
      success: false,
      error: error.message,
    };
  }
}

// Action 7: Get recent paper trades
export async function getPaperTradesAction() {
  try {
    if (!db) return [];
    return await db.paperTrade.findMany({
      orderBy: { openedAt: "desc" },
      take: 20,
    });
  } catch (error) {
    console.error("Error in getPaperTradesAction server action:", error);
    return [];
  }
}
