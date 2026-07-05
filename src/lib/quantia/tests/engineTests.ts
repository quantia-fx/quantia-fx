import { CorrelationEngine } from "../engines/CorrelationEngine";
import { TrendEngine } from "../engines/TrendEngine";
import { PriceActionEngine } from "../engines/PriceActionEngine";
import { LearningEngine } from "../engines/LearningEngine";
import { MarketIntelligenceEngine } from "../engines/MarketIntelligenceEngine";
import { HypothesisEngine } from "../engines/HypothesisEngine";
import { OhlcBarData, MacroAssetProvider } from "../types";
import { db } from "../../../lib/db";

// Helper: Generates a base template candle bar
function createBaseBar(index: number, close: number, atr = 10): OhlcBarData {
  return {
    timestamp: new Date(Date.now() - (200 - index) * 60 * 1000),
    open: close,
    high: close + 0.0005,
    low: close - 0.0005,
    close,
    volume: 1000,
    spread: 1.5,
    atr,
  };
}

async function runTests() {
  console.log("=== STARTING QUANTIA FX MATH ENGINES AUDIT SUITE ===");
  let passedCount = 0;
  let failedCount = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passedCount++;
    } else {
      console.error(`[FAIL] ${testName}`);
      failedCount++;
    }
  }

  // ==========================================
  // 1. CORRELATION ENGINE TESTS
  // ==========================================
  console.log("\n--- Testing Correlation Engine ---");
  
  // Test case 1: Perfect positive correlation (+1.0)
  const seriesA = Array.from({ length: 50 }, (_, i) => i * 0.01);
  const seriesB = Array.from({ length: 50 }, (_, i) => i * 0.01);
  const rPositive = CorrelationEngine.calculatePearson(seriesA, seriesB);
  assert(Math.abs(rPositive - 1.0) < 0.001, "Pearson correlation +1 (Perfect Positive)");

  // Test case 2: Perfect negative correlation (-1.0)
  const seriesC = Array.from({ length: 50 }, (_, i) => -i * 0.01);
  const rNegative = CorrelationEngine.calculatePearson(seriesA, seriesC);
  assert(Math.abs(rNegative - (-1.0)) < 0.001, "Pearson correlation -1 (Perfect Negative)");

  // Test case 3: Correlation near 0 (Trend vs White Noise)
  const seriesD = Array.from({ length: 50 }, (_, i) => (i % 2 === 0 ? 0.05 : -0.05));
  const rNearZero = CorrelationEngine.calculatePearson(seriesA, seriesD);
  assert(Math.abs(rNearZero) < 0.15, `Pearson correlation near 0 (Noise): got ${rNearZero.toFixed(4)}`);


  // ==========================================
  // 2. TREND ENGINE TESTS (Linear Regression)
  // ==========================================
  console.log("\n--- Testing Trend Engine ---");

  // Test case 4: Perfect Linear Trend
  // Close price increases by exactly 10 pips (0.0010) per bar
  const linearBars: OhlcBarData[] = Array.from({ length: 50 }, (_, i) => {
    const price = 1.0850 + i * 0.0010;
    return createBaseBar(i, price);
  });
  const trendResultPerfect = TrendEngine.analyze(linearBars);
  assert(
    trendResultPerfect.structure === "BULLISH" &&
    trendResultPerfect.channel !== null &&
    trendResultPerfect.channel.r2 > 0.99 &&
    trendResultPerfect.channel.slope > 0,
    `Linear regression perfect up-trend (R2: ${trendResultPerfect.channel?.r2})`
  );

  // Test case 5: Trend with Noise/Sideways Range
  // Oscillator sequence
  const noisyBars: OhlcBarData[] = Array.from({ length: 50 }, (_, i) => {
    const price = 1.0850 + (i % 2 === 0 ? 0.0005 : -0.0005);
    return createBaseBar(i, price);
  });
  const trendResultNoise = TrendEngine.analyze(noisyBars);
  assert(
    trendResultNoise.isConsolidating === true &&
    trendResultNoise.channel !== null &&
    trendResultNoise.channel.r2 < 0.20,
    `Linear regression sideways consolidation (R2: ${trendResultNoise.channel?.r2})`
  );


  // ==========================================
  // 3. PRICE ACTION ENGINE TESTS (FVG & OB)
  // ==========================================
  console.log("\n--- Testing Price Action Engine ---");

  // Test case 6: FVG valid (large gap > 0.2 * ATR)
  const fvgValidBars: OhlcBarData[] = Array.from({ length: 30 }, (_, i) => {
    const bar = createBaseBar(i, i >= 11 ? 1.0845 : 1.0800, 10); // ATR = 10 pips (0.0010)
    return bar;
  });
  // Setup FVG sequence at indexes 10, 11, 12
  fvgValidBars[10] = { ...fvgValidBars[10], open: 1.0800, high: 1.0810, low: 1.0795, close: 1.0805 }; // Candle 1
  fvgValidBars[11] = { ...fvgValidBars[11], open: 1.0805, high: 1.0845, low: 1.0805, close: 1.0840 }; // Candle 2 (Expansive Bull)
  fvgValidBars[12] = { ...fvgValidBars[12], open: 1.0840, high: 1.0850, low: 1.0830, close: 1.0845 }; // Candle 3
  // Gap size = Low[12] - High[10] = 1.0830 - 1.0810 = 20 pips (0.0020). 0.2 * ATR = 0.2 * 10 = 2 pips. 20 > 2 (Valid)
  const fvgResultValid = PriceActionEngine.analyze(fvgValidBars);
  const hasValidFvg = fvgResultValid.fvgs.some(f => f.type === "BULLISH" && !f.isFilled);
  assert(hasValidFvg, "Fair Value Gap (FVG) valid (size > 0.2 * ATR)");

  // Test case 7: FVG invalid by size (gap size < 0.2 * ATR)
  const fvgInvalidBars: OhlcBarData[] = Array.from({ length: 30 }, (_, i) => {
    const bar = createBaseBar(i, 1.0800, 10); // ATR = 10 pips (0.0010)
    return bar;
  });
  // Setup micro gap
  fvgInvalidBars[10] = { ...fvgInvalidBars[10], open: 1.0800, high: 1.0810, low: 1.0795, close: 1.0805 }; // Candle 1
  fvgInvalidBars[11] = { ...fvgInvalidBars[11], open: 1.0805, high: 1.0815, low: 1.0805, close: 1.0812 }; // Candle 2 (Weak expansion)
  fvgInvalidBars[12] = { ...fvgInvalidBars[12], open: 1.0812, high: 1.0825, low: 1.0811, close: 1.0820 }; // Candle 3
  // Gap size = Low[12] - High[10] = 1.0811 - 1.0810 = 1 pip (0.0001). 0.2 * ATR = 2 pips. 1 < 2 (Invalid)
  const fvgResultInvalid = PriceActionEngine.analyze(fvgInvalidBars);
  const hasInvalidFvg = fvgResultInvalid.fvgs.some(f => f.type === "BULLISH");
  assert(!hasInvalidFvg, "Fair Value Gap (FVG) invalid by size (< 0.2 * ATR)");

  // Test case 8: Order Block invalid without BOS/MSB
  const obInvalidBars: OhlcBarData[] = Array.from({ length: 30 }, (_, i) => createBaseBar(i, 1.0800, 10));
  // Create bearish candle (potential OB) at index 10
  obInvalidBars[10] = { ...obInvalidBars[10], open: 1.0820, high: 1.0825, low: 1.0810, close: 1.0812 }; // Bearish OB candidate
  // Strong bullish move follows at index 11
  obInvalidBars[11] = { ...obInvalidBars[11], open: 1.0812, high: 1.0845, low: 1.0812, close: 1.0840 }; // Bullish move > 2 * ATR
  // But no BOS occurs (there is no prior swing high structure broken)
  const obResultInvalid = PriceActionEngine.analyze(obInvalidBars);
  const hasObWithoutBos = obResultInvalid.orderBlocks.some(ob => ob.type === "BULLISH");
  assert(!hasObWithoutBos, "Order Block invalid without BOS/MSB structure");

  // Test case 9: Order Block valid with BOS/MSB
  const obValidBars: OhlcBarData[] = Array.from({ length: 30 }, (_, i) => createBaseBar(i, i >= 11 ? 1.0835 : 1.0800, 10));
  // Establish a swing high at index 5
  obValidBars[5] = { ...obValidBars[5], open: 1.0810, high: 1.0830, low: 1.0805, close: 1.0820 }; // Swing peak
  // Potential OB at index 10
  obValidBars[10] = { ...obValidBars[10], open: 1.0810, high: 1.0815, low: 1.0800, close: 1.0802 }; // Bearish OB candidate
  // Strong bullish move at index 11
  obValidBars[11] = { ...obValidBars[11], open: 1.0802, high: 1.0845, low: 1.0802, close: 1.0840 }; // Bullish move > 2 * ATR (reaches 1.0840)
  // BOS check: Close[11] = 1.0840 which is HIGHER than swing high at index 5 (1.0830) -> BOS Confirmed!
  const obResultValid = PriceActionEngine.analyze(obValidBars);
  const hasObWithBos = obResultValid.orderBlocks.some(ob => ob.type === "BULLISH" && ob.status === "valid");
  assert(hasObWithBos, "Order Block valid with BOS/MSB structure confirmed");


  // ==========================================
  // 4. LEARNING ENGINE TESTS (Observe Only)
  // ==========================================
  console.log("\n--- Testing Learning Engine ---");

  // Test case 10: Learning Engine observe_only mode does NOT activate weights in DB
  if (db) {
    try {
      // Set to observe_only
      LearningEngine.learningMode = "observe_only";

      // Seed initial active configuration if not exists
      const initialActive = await db.modelConfiguration.findFirst({ where: { isActive: true } });
      if (!initialActive) {
        await db.modelConfiguration.create({
          data: { version: "v1.0.0", isActive: true, techWeight: 0.15, trendWeight: 0.15, priceActionWeight: 0.20, newsWeight: 0.10, macroWeight: 0.15, sentimentWeight: 0.15, correlationWeight: 0.10 }
        });
      }

      const activeBefore = await db.modelConfiguration.findFirst({ where: { isActive: true } });
      
      // Seed enough completed trades (at least 5) to trigger the engine calculations
      const mockLog = await db.analysisLog.create({
        data: { pair: "EUR_USD", timeframe: "H1", score: 0.5, confidence: 0.8, riskScore: 0.1, techScore: 0.5, trendScore: 0.5, priceActionScore: 0.5, newsScore: 0.5, macroScore: 0.5, sentimentScore: 0.5, correlationScore: 0.5, explanation: "{}", modelVersion: "v1.0.0" }
      });

      for (let i = 0; i < 101; i++) {
        await db.tradeScenario.create({
          data: {
            direction: "BULL",
            entryPrice: 1.0800,
            stopLoss: 1.0750,
            takeProfit: 1.0925,
            probability: 0.70,
            invalidationTrigger: "Cierre por debajo de 1.0750",
            catalysts: "[]",
            risks: "[]",
            status: "COMPLETED",
            outcome: "HIT_TP",
            pipsProfit: 125.0,
            analysisId: mockLog.id
          }
        });
      }

      // Run recalibrateWeights directly (cast as any since it is private)
      const result = await (LearningEngine as any).recalibrateWeights();
      
      // Assert no new weights were set to active
      const activeAfter = await db.modelConfiguration.findFirst({ where: { isActive: true } });
      
      assert(
        activeBefore?.version === activeAfter?.version,
        `Learning Engine observe_only weights block (Active config version remained: ${activeAfter?.version})`
      );

      // Verify a recommendation was logged in the suggested table
      const suggestion = await db.modelWeightsSuggestion.findFirst({
        orderBy: { createdAt: "desc" }
      });
      
      assert(
        suggestion !== null,
        `Learning Engine logged suggestions in ModelWeightsSuggestion table (Suggested version: ${suggestion?.version})`
      );

      // Clean up test data
      await db.tradeScenario.deleteMany({ where: { analysisId: mockLog.id } });
      await db.analysisLog.delete({ where: { id: mockLog.id } });
      if (suggestion) {
        await db.modelWeightsSuggestion.delete({ where: { id: suggestion.id } });
      }

    } catch (e: any) {
      console.error("Learning Engine DB test error:", e);
      failedCount++;
    }
  } else {
    console.log("[SKIP] Learning Engine DB tests (Prisma DB not initialized in test context)");
  }


  // ==========================================
  // 5. MARKET INTELLIGENCE ENGINE & HYPOTHESIS ENGINE TESTS
  // ==========================================
  console.log("\n--- Testing Market Intelligence & Hypothesis Engines ---");
  try {
    const testBars: OhlcBarData[] = Array.from({ length: 30 }, (_, i) => createBaseBar(i, 1.0800, 10));
    
    const mockTechnical = {
      rsi: 65,
      macd: { line: 0.1, signal: 0.08, histogram: 0.02 },
      ema20: 1.0820,
      ema50: 1.0800,
      sma200: 1.0750,
      vwap: 1.0815,
      adx: 30,
      atr: 0.0012,
      bollinger: { upper: 1.0840, middle: 1.0800, lower: 1.0760 },
      ichimoku: { tenkan: 1.0810, kijun: 1.0800, senkouA: 1.0790, senkouB: 1.0780 },
      cci: 110,
      momentum: 0.0020,
      obv: 15000,
      supertrend: { trend: "up" as "up" | "down", value: 1.0770 },
      stochastic: { k: 75, d: 70 },
      score: 0.6,
      explanation: ["Bullish momentum rising"]
    };

    const mockTrend = {
      structure: "BULLISH" as "BULLISH" | "BEARISH" | "SIDEWAYS",
      swings: [],
      breakout: "NONE" as "UP" | "DOWN" | "NONE",
      channel: {
        upperLine: 1.0830,
        lowerLine: 1.0770,
        slope: 0.15,
        r2: 0.85,
        stdDev: 0.0015,
        channelStrength: 0.85,
        isBreakout: false
      },
      isConsolidating: false,
      score: 0.8,
      explanation: ["Linear channel uptrend confirmed"]
    };

    const mockPriceAction = {
      patterns: ["Pin Bar"],
      orderBlocks: [
        { type: "BULLISH" as "BULLISH" | "BEARISH", topPrice: 1.0780, bottomPrice: 1.0760, timestamp: new Date(), status: "valid" as "valid" | "mitigated" | "invalidated" | "weak" }
      ],
      fvgs: [
        { type: "BULLISH" as "BULLISH" | "BEARISH", topPrice: 1.0795, bottomPrice: 1.0785, timestamp: new Date(), isFilled: false, gapSizePips: 1.0, distancePips: 20.0 }
      ],
      liquidityPools: [
        { type: "BUY_SIDE" as "BUY_SIDE" | "SELL_SIDE", price: 1.0760, description: "Support Liquidity" }
      ],
      supplyDemandZones: [
        { type: "DEMAND" as "SUPPLY" | "DEMAND", topPrice: 1.0780, bottomPrice: 1.0760 }
      ],
      score: 0.7,
      explanation: ["Bullish demand active"]
    };

    const mockNews = {
      score: 0.5,
      articles: [
        { title: "Euro Strength Prevails", source: "Bloomberg", sentiment: 0.5, impact: "HIGH" as "HIGH" | "MEDIUM" | "LOW", timestamp: new Date(), publishedAt: new Date(), fetchedAt: new Date(), relevance: 0.9, confidence: 0.8, decayScore: 1.0 }
      ],
      explanation: ["Positive outlook"]
    };

    const mockCalendar = {
      score: 0.4,
      events: [
        { indicator: "GDP Growth Rate", country: "EUR", actual: 1.5, forecast: 1.2, previous: 1.1, impact: "HIGH" as "HIGH" | "MEDIUM" | "LOW", deviationScore: 1.2, timestamp: new Date() }
      ],
      explanation: ["Strong deviations"]
    };

    const mockCorrelation = {
      score: 0.6,
      matrix: { "GBP_USD": 0.85 },
      explanation: ["Positively aligned"]
    };

    const mockSentiment = {
      score: 0.4,
      retailLongRatio: 0.35,
      cotInstitutionalNet: 0.45,
      explanation: ["Institutions are buying"]
    };

    const mockRisk = {
      overallRisk: 0.25,
      volatilityRank: "NORMAL" as "LOW" | "NORMAL" | "HIGH" | "EXTREME",
      spreadRank: "LOW" as "LOW" | "NORMAL" | "HIGH",
      contradictionScore: 0.1,
      warnings: [],
      explanation: ["Low risk profile"]
    };

    // Analyze MIE
    const state = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
      technical: mockTechnical,
      trend: mockTrend,
      priceAction: mockPriceAction,
      news: mockNews,
      calendar: mockCalendar,
      correlation: mockCorrelation,
      sentiment: mockSentiment,
      risk: mockRisk
    });

    assert(state.trend.structure === "BULLISH", "MarketIntelligenceEngine synthesized Trend Structure");
    assert(state.trend.phase === "MARK_UP" || state.trend.phase === "ACCUMULATION", "MarketIntelligenceEngine classified Trend Phase");
    assert(state.confidence > 0.7, "MarketIntelligenceEngine computed healthy confidence score");

    // Analyze HE
    const hypotheses = HypothesisEngine.generate(state);

    assert(hypotheses.length >= 2, "HypothesisEngine generated multiple alternative hypotheses");
    
    // Check probabilities sum to 1.0
    const sumProb = hypotheses.reduce((s, h) => s + h.probability, 0);
    assert(Math.abs(sumProb - 1.0) < 0.001, "HypothesisEngine normalized probabilities sum exactly to 1.0");

    // The dominant hypothesis should be INSTITUTIONAL_ACCUMULATION
    assert(hypotheses[0].id === "INSTITUTIONAL_ACCUMULATION", `HypothesisEngine dominant hypothesis: expected INSTITUTIONAL_ACCUMULATION, got ${hypotheses[0].id}`);
    
  } catch (e: any) {
    console.error("MIE/HE Unit Tests Error:", e);
    failedCount++;
  }


  // ==========================================
  // RESULTS SUMMARY
  // ==========================================
  console.log("\n=== QUANTIA FX ENGINE TESTS RESULTS ===");
  console.log(`Total tests passed: ${passedCount}`);
  console.log(`Total tests failed: ${failedCount}`);

  if (failedCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTests();
