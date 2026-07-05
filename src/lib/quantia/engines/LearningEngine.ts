import { db } from "@/lib/db";
import { BlendedAnalysis, ScenarioSet } from "../types";

export class LearningEngine {
  public static learningMode: "observe_only" | "active" = "observe_only";
  // Evaluates active/pending trade scenarios in the DB against subsequent price action
  // Recalibrates Scoring weights based on successes and failures
  public static async evaluateOutcomes(): Promise<{ updatedScenarios: number; recalibrated: boolean }> {
    if (!db) return { updatedScenarios: 0, recalibrated: false };

    try {
      const activeScenarios = await db.tradeScenario.findMany({
        where: {
          status: { in: ["PENDING", "ACTIVE"] },
        },
        include: {
          analysis: true,
        },
      });

      let updatedCount = 0;

      for (const scen of activeScenarios) {
        // Query subsequent OHLC bars for this pair since the scenario was created
        const bars = await db.ohlcBar.findMany({
          where: {
            pair: scen.analysis.pair,
            timestamp: {
              gte: scen.createdAt,
            },
          },
          orderBy: {
            timestamp: "asc",
          },
          take: 100, // Look up to next 100 bars
        });

        if (bars.length === 0) continue;

        let outcome: "HIT_TP" | "HIT_SL" | "EXPIRED" | null = null;
        let pipsProfit = 0;

        const pipDecimal = scen.entryPrice > 50 ? 2 : 4;
        const pipMultiplier = Math.pow(10, pipDecimal);

        // Scan bars chronologically to see if price hit TP or SL first
        for (const bar of bars) {
          if (scen.direction === "BULL") {
            // Did it hit Stop Loss?
            if (bar.low <= scen.stopLoss) {
              outcome = "HIT_SL";
              pipsProfit = (scen.stopLoss - scen.entryPrice) * pipMultiplier;
              break;
            }
            // Did it hit Take Profit?
            if (bar.high >= scen.takeProfit) {
              outcome = "HIT_TP";
              pipsProfit = (scen.takeProfit - scen.entryPrice) * pipMultiplier;
              break;
            }
          } else if (scen.direction === "BEAR") {
            // Did it hit Stop Loss?
            if (bar.high >= scen.stopLoss) {
              outcome = "HIT_SL";
              pipsProfit = (scen.entryPrice - scen.stopLoss) * pipMultiplier;
              break;
            }
            // Did it hit Take Profit?
            if (bar.low <= scen.takeProfit) {
              outcome = "HIT_TP";
              pipsProfit = (scen.entryPrice - scen.takeProfit) * pipMultiplier;
              break;
            }
          }
        }

        // If it hasn't hit SL or TP after 50 bars, mark it as EXPIRED
        if (!outcome && bars.length >= 50) {
          outcome = "EXPIRED";
          const finalClose = bars[bars.length - 1].close;
          pipsProfit = scen.direction === "BULL" 
            ? (finalClose - scen.entryPrice) * pipMultiplier
            : (scen.entryPrice - finalClose) * pipMultiplier;
        }

        if (outcome) {
          // Update database scenario outcome
          await db.tradeScenario.update({
            where: { id: scen.id },
            data: {
              status: "COMPLETED",
              outcome,
              pipsProfit,
            },
          });
          updatedCount++;
        }
      }

      // If we completed any scenarios, let's trigger a weights recalibration
      let recalibrated = false;
      if (updatedCount > 0) {
        recalibrated = await this.recalibrateWeights();
      }

      return { updatedScenarios: updatedCount, recalibrated };
    } catch (error) {
      console.error("Error in LearningEngine.evaluateOutcomes:", error);
      return { updatedScenarios: 0, recalibrated: false };
    }
  }

  // Recalibrates model weights based on historical trade outcomes
  // Implements a gradient-based feedback loop (reinforcement learning style)
  private static async recalibrateWeights(): Promise<boolean> {
    if (!db) return false;

    try {
      const activeConfig = await db.modelConfiguration.findFirst({
        where: { isActive: true },
      });

      if (!activeConfig) return false;

      // Get last 150 completed trade scenarios with their analysis logs
      const completedTrades = await db.tradeScenario.findMany({
        where: { status: "COMPLETED" },
        include: { analysis: true },
        orderBy: { updatedAt: "desc" },
        take: 150,
      });

      if (completedTrades.length < 100) {
        // Not enough trade data to recalibrate yet (MVP requirement: minimum 100 closed trades)
        return false;
      }

      // Learning parameters
      const alpha = 0.04; // learning rate
      const minWeight = 0.05; // never completely drop a sub-engine (rule requirement)

      // Active weights array
      const weights = {
        tech: activeConfig.techWeight,
        trend: activeConfig.trendWeight,
        priceAction: activeConfig.priceActionWeight,
        news: activeConfig.newsWeight,
        macro: activeConfig.macroWeight,
        sentiment: activeConfig.sentimentWeight,
        correlation: activeConfig.correlationWeight,
      };

      // Calculate adjustments
      for (const trade of completedTrades) {
        const outcome = trade.outcome;
        if (outcome === "EXPIRED") continue; // skip expired ranges

        const isWin = outcome === "HIT_TP";
        const tradeDirMultiplier = trade.direction === "BULL" ? 1.0 : -1.0;

        const subScores = {
          tech: trade.analysis.techScore,
          trend: trade.analysis.trendScore,
          priceAction: trade.analysis.priceActionScore,
          news: trade.analysis.newsScore,
          macro: trade.analysis.macroScore,
          sentiment: trade.analysis.sentimentScore,
          correlation: trade.analysis.correlationScore,
        };

        // We compare the sign of each engine score with the trade direction.
        // If an engine correctly pointed in the trade's direction:
        //   - If trade was WIN: Reward it (increase weight)
        //   - If trade was LOSS: Penalize it (decrease weight, since it was confident but wrong!)
        // If an engine pointed in the opposite direction:
        //   - If trade was WIN: Penalize it (decrease weight, since it tried to stop a winning trade)
        //   - If trade was LOSS: Reward it (increase weight, since it tried to warn us!)
        
        for (const [key, score] of Object.entries(subScores)) {
          const keyName = key as keyof typeof weights;
          const alignment = score * tradeDirMultiplier; // positive if aligned with trade, negative if opposite

          let adjustment = 0;
          if (isWin) {
            adjustment = alignment * alpha * 0.5; // reward alignment, penalize divergence
          } else {
            adjustment = -alignment * alpha * 0.5; // penalize alignment (misleading), reward divergence (warning)
          }

          weights[keyName] += adjustment;
          // Apply minimum constraint
          weights[keyName] = Math.max(minWeight, weights[keyName]);
        }
      }

      // 1. Limit weight changes to a maximum of 2% (0.02) from activeConfig values
      const maxChange = 0.02;
      weights.tech = Math.max(activeConfig.techWeight - maxChange, Math.min(activeConfig.techWeight + maxChange, weights.tech));
      weights.trend = Math.max(activeConfig.trendWeight - maxChange, Math.min(activeConfig.trendWeight + maxChange, weights.trend));
      weights.priceAction = Math.max(activeConfig.priceActionWeight - maxChange, Math.min(activeConfig.priceActionWeight + maxChange, weights.priceAction));
      weights.news = Math.max(activeConfig.newsWeight - maxChange, Math.min(activeConfig.newsWeight + maxChange, weights.news));
      weights.macro = Math.max(activeConfig.macroWeight - maxChange, Math.min(activeConfig.macroWeight + maxChange, weights.macro));
      weights.sentiment = Math.max(activeConfig.sentimentWeight - maxChange, Math.min(activeConfig.sentimentWeight + maxChange, weights.sentiment));
      weights.correlation = Math.max(activeConfig.correlationWeight - maxChange, Math.min(activeConfig.correlationWeight + maxChange, weights.correlation));

      // 2. Normalize weights so they sum exactly to 1.0
      const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0);
      for (const key of Object.keys(weights) as Array<keyof typeof weights>) {
        weights[key] = Number((weights[key] / totalWeight).toFixed(3));
      }

      // Re-normalize last decimal float drift
      const finalSum = Object.values(weights).reduce((a, b) => a + b, 0);
      if (finalSum !== 1.0) {
        weights.priceAction += Number((1.0 - finalSum).toFixed(3));
      }

      // Save suggestion or active config depending on mode and trade count
      const nextVersionNumber = Number(activeConfig.version.replace("v1.0.", "")) + 1;
      const nextVersion = `v1.0.${nextVersionNumber}`;

      const totalCompletedTrades = await db.tradeScenario.count({
        where: { status: "COMPLETED" },
      });

      // Calibrate automatically ONLY if active mode AND >= 300 trades are completed
      const isRealActiveMode = LearningEngine.learningMode === "active" && totalCompletedTrades >= 300;

      if (!isRealActiveMode) {
        // Observe only: Write suggestion without applying it
        await db.modelWeightsSuggestion.create({
          data: {
            version: nextVersion,
            techWeight: weights.tech,
            trendWeight: weights.trend,
            priceActionWeight: weights.priceAction,
            newsWeight: weights.news,
            macroWeight: weights.macro,
            sentimentWeight: weights.sentiment,
            correlationWeight: weights.correlation,
            description: `Sugerencia observe_only. Total trades: ${totalCompletedTrades}/300. (Auto-recalibración inhabilitada).`,
          },
        });
        
        // Record suggestion metrics in performance logs
        await this.calculateAndRecordMetrics(completedTrades, nextVersion + "_suggested");
        return false;
      }

      // Active mode: deactivate old configs and save new version as active (with rollback history)
      await db.modelConfiguration.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });

      await db.modelConfiguration.create({
        data: {
          version: nextVersion,
          isActive: true,
          techWeight: weights.tech,
          trendWeight: weights.trend,
          priceActionWeight: weights.priceAction,
          newsWeight: weights.news,
          macroWeight: weights.macro,
          sentimentWeight: weights.sentiment,
          correlationWeight: weights.correlation,
          description: `Pesos calibrados en modo activo. Versión anterior: ${activeConfig.version}. Trades: ${totalCompletedTrades}.`,
        },
      });

      // Recalculate and record platform performance metrics
      await this.calculateAndRecordMetrics(completedTrades, nextVersion);

      return true;
    } catch (error) {
      console.error("Error in LearningEngine.recalibrateWeights:", error);
      return false;
    }
  }

  // Computes Sharpe Ratio, Drawdown, Profit Factor, Expectancy, Win Rate
  private static async calculateAndRecordMetrics(trades: any[], version: string) {
    if (!db) return;

    try {
      const wins = trades.filter(t => t.outcome === "HIT_TP");
      const losses = trades.filter(t => t.outcome === "HIT_SL");
      const total = trades.length;

      if (total === 0) return;

      const winRate = wins.length / total;

      const sumWinsPips = wins.reduce((sum, t) => sum + (t.pipsProfit || 0), 0);
      const sumLossesPips = Math.abs(losses.reduce((sum, t) => sum + (t.pipsProfit || 0), 0));

      const profitFactor = sumLossesPips > 0 ? sumWinsPips / sumLossesPips : 1.0;

      // Expectancy = (Win% * AvgWin) - (Loss% * AvgLoss)
      const avgWin = wins.length > 0 ? sumWinsPips / wins.length : 0;
      const avgLoss = losses.length > 0 ? sumLossesPips / losses.length : 0;
      const expectancy = (winRate * avgWin) - ((1 - winRate) * avgLoss);

      // Simple Sharpe Ratio based on trades return variance (risk free rate = 0 for simplicity)
      const profits = trades.map(t => t.pipsProfit || 0);
      const avgProfit = profits.reduce((a, b) => a + b, 0) / total;
      const profitVariance = profits.reduce((sum, p) => sum + Math.pow(p - avgProfit, 2), 0) / total;
      const profitStdDev = Math.sqrt(profitVariance) || 1;
      const sharpeRatio = avgStdDevSharpe(avgProfit, profitStdDev);

      // Max drawdown estimation: peak-to-trough drop in historical accumulated equity
      let accumulatedEquity = 0;
      let peak = 0;
      let maxDrawdown = 0;

      // Chronological sort
      const chronoTrades = [...trades].sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
      
      for (const t of chronoTrades) {
        accumulatedEquity += t.pipsProfit || 0;
        if (accumulatedEquity > peak) {
          peak = accumulatedEquity;
        }
        const dd = peak - accumulatedEquity;
        if (dd > maxDrawdown) {
          maxDrawdown = dd;
        }
      }

      // Convert max drawdown to percentage approximation based on peak or absolute values
      const maxDrawdownPct = peak !== 0 ? maxDrawdown / peak : 0;

      // Save metrics in DB
      await db.performanceMetric.create({
        data: {
          modelVersion: version,
          winRate,
          sharpeRatio,
          maxDrawdown: maxDrawdownPct,
          profitFactor,
          expectancy,
          totalTrades: total,
        },
      });
    } catch (e) {
      console.error("Error calculating performance metrics:", e);
    }
  }

  public static async evaluatePaperTrade(tradeId: string): Promise<any> {
    if (!db) return null;

    try {
      const trade = await db.paperTrade.findUnique({
        where: { id: tradeId },
        include: { analysisLog: true },
      });

      if (!trade) return null;

      let closePrice = trade.closePrice;
      let closedAt = trade.closedAt;
      let result = trade.result;
      let pnlPips = trade.pnlPips;
      let pnlPercent = trade.pnlPercent;

      const pipDecimal = trade.entryPrice > 50 ? 2 : 4;
      const pipMultiplier = Math.pow(10, pipDecimal);

      if (trade.status === "OPEN") {
        const bars = await db.ohlcBar.findMany({
          where: {
            pair: trade.pair,
            timestamp: { gte: trade.openedAt },
          },
          orderBy: { timestamp: "asc" },
          take: 100,
        });

        let outcome: "WIN" | "LOSS" | "EXPIRED" | null = null;

        for (const bar of bars) {
          if (trade.direction === "BULL") {
            if (bar.low <= trade.stopLoss) {
              outcome = "LOSS";
              closePrice = trade.stopLoss;
              closedAt = bar.timestamp;
              pnlPips = (trade.stopLoss - trade.entryPrice) * pipMultiplier;
              break;
            }
            if (bar.high >= trade.takeProfit1) {
              outcome = "WIN";
              closePrice = trade.takeProfit1;
              closedAt = bar.timestamp;
              pnlPips = (trade.takeProfit1 - trade.entryPrice) * pipMultiplier;
              break;
            }
          } else if (trade.direction === "BEAR") {
            if (bar.high >= trade.stopLoss) {
              outcome = "LOSS";
              closePrice = trade.stopLoss;
              closedAt = bar.timestamp;
              pnlPips = (trade.entryPrice - trade.stopLoss) * pipMultiplier;
              break;
            }
            if (bar.low <= trade.takeProfit1) {
              outcome = "WIN";
              closePrice = trade.takeProfit1;
              closedAt = bar.timestamp;
              pnlPips = (trade.entryPrice - trade.takeProfit1) * pipMultiplier;
              break;
            }
          }
        }

        // Check if trade expired after 50 bars
        if (!outcome && bars.length >= 50) {
          outcome = "EXPIRED";
          const finalBar = bars[bars.length - 1];
          closePrice = finalBar.close;
          closedAt = finalBar.timestamp;
          pnlPips = trade.direction === "BULL"
            ? (finalBar.close - trade.entryPrice) * pipMultiplier
            : (trade.entryPrice - finalBar.close) * pipMultiplier;
        }

        if (outcome) {
          result = outcome;
          pnlPercent = (pnlPips / trade.entryPrice) * 100;
          
          const updated = await db.paperTrade.update({
            where: { id: trade.id },
            data: {
              status: "CLOSED",
              result,
              closePrice,
              closedAt,
              pnlPips,
              pnlPercent,
            },
          });
          
          await this.generateLearningSuggestion(updated);
          return await db.paperTrade.findUnique({
            where: { id: trade.id },
          });
        }
      } else {
        // Already closed manually, generate suggestion
        pnlPercent = (pnlPips / trade.entryPrice) * 100;
        await this.generateLearningSuggestion(trade);
        return await db.paperTrade.findUnique({
          where: { id: trade.id },
        });
      }

      return trade;
    } catch (error) {
      console.error("Error in LearningEngine.evaluatePaperTrade:", error);
      return null;
    }
  }

  public static async generateLearningSuggestion(trade: any): Promise<any> {
    if (!db) return null;

    try {
      let failureReason = "UNKNOWN";
      let isDirectionCorrect = false;

      if (trade.result === "WIN") {
        isDirectionCorrect = true;
      } else if (trade.result === "LOSS" || trade.result === "EXPIRED" || trade.result === "MANUAL_CLOSE") {
        const bars = await db.ohlcBar.findMany({
          where: {
            pair: trade.pair,
            timestamp: { gte: trade.openedAt },
          },
          orderBy: { timestamp: "asc" },
          take: 100,
        });

        for (const bar of bars) {
          if (trade.direction === "BULL" && bar.high >= trade.takeProfit1) {
            isDirectionCorrect = true;
            break;
          }
          if (trade.direction === "BEAR" && bar.low <= trade.takeProfit1) {
            isDirectionCorrect = true;
            break;
          }
        }
      }

      if (trade.result === "WIN") {
        failureReason = "";
      } else if (trade.result === "LOSS") {
        if (isDirectionCorrect) {
          const atr = 0.0015; // default estimation ATR
          const stopDistance = Math.abs(trade.entryPrice - trade.stopLoss);
          if (stopDistance < 1.2 * atr) {
            failureReason = "DIRECTION_RIGHT_STOP_TOO_TIGHT";
          } else {
            failureReason = "DIRECTION_RIGHT_ENTRY_BAD";
          }
        } else {
          failureReason = "HYPOTHESIS_WRONG";
        }
      } else if (trade.result === "EXPIRED" || trade.result === "MANUAL_CLOSE") {
        if (isDirectionCorrect) {
          failureReason = "DIRECTION_RIGHT_TARGET_TOO_AMBITIOUS";
        } else {
          failureReason = "HYPOTHESIS_WRONG";
        }
      }

      let suggestionText = "";
      if (failureReason === "") {
        suggestionText = "Mantener pesos actuales del Scoring. La hipótesis dominante y el sesgo cuantitativo fueron correctos.";
      } else if (failureReason === "HYPOTHESIS_WRONG") {
        suggestionText = `Reducir peso de la hipótesis dominante (${trade.hypothesisTitle}) en favor de los sensores para evitar falsos positivos de dirección.`;
      } else if (failureReason === "DIRECTION_RIGHT_STOP_TOO_TIGHT") {
        suggestionText = "Ajustar stop loss por ATR (usar al menos 2.0x ATR). La dirección del mercado fue correcta pero el stop loss fue muy ajustado.";
      } else if (failureReason === "DIRECTION_RIGHT_ENTRY_BAD") {
        suggestionText = "Mejorar nivel de entrada cuantitativo (esperar retroceso a zonas de soporte/OB confirmadas).";
      } else if (failureReason === "DIRECTION_RIGHT_TARGET_TOO_AMBITIOUS") {
        suggestionText = "Ajustar targets de take profit de forma más conservadora (por ejemplo, reducir la relación R:R a 1:1.5).";
      } else {
        suggestionText = "Analizar discrepancias técnicas adicionales. Mantener pesos en modo de observación.";
      }

      // Update paper trade with failure reason and learning notes
      await db.paperTrade.update({
        where: { id: trade.id },
        data: {
          failureReason,
          learningNotes: suggestionText,
        },
      });

      // Write suggestion to ModelWeightsSuggestion
      const activeConfig = await db.modelConfiguration.findFirst({
        where: { isActive: true },
      });
      const currentVersion = activeConfig?.version ?? "v1.0.0";
      const nextVersionNumber = Number(currentVersion.replace("v1.0.", "")) + 1;
      const nextVersion = `v1.0.${nextVersionNumber}`;

      const weights = {
        tech: activeConfig?.techWeight ?? 0.15,
        trend: activeConfig?.trendWeight ?? 0.15,
        priceAction: activeConfig?.priceActionWeight ?? 0.20,
        news: activeConfig?.newsWeight ?? 0.10,
        macro: activeConfig?.macroWeight ?? 0.15,
        sentiment: activeConfig?.sentimentWeight ?? 0.15,
        correlation: activeConfig?.correlationWeight ?? 0.10,
      };

      if (failureReason === "HYPOTHESIS_WRONG") {
        weights.trend = Math.max(0.05, weights.trend - 0.01);
        weights.priceAction = Math.max(0.05, weights.priceAction - 0.01);
        weights.tech = weights.tech + 0.02;
      }

      await db.modelWeightsSuggestion.create({
        data: {
          version: nextVersion,
          techWeight: weights.tech,
          trendWeight: weights.trend,
          priceActionWeight: weights.priceAction,
          newsWeight: weights.news,
          macroWeight: weights.macro,
          sentimentWeight: weights.sentiment,
          correlationWeight: weights.correlation,
          description: `Sugerencia originada por Paper Trade ID: ${trade.id} (${trade.pair} ${trade.direction}) - PnL: ${trade.pnlPips.toFixed(1)} pips. Recomendación: ${suggestionText}`,
        },
      });

      return { failureReason, suggestionText };
    } catch (error) {
      console.error("Error in LearningEngine.generateLearningSuggestion:", error);
      return null;
    }
  }
}

// Sharpe ratio estimation function
function avgStdDevSharpe(avg: number, stdDev: number): number {
  if (stdDev === 0) return 0;
  // Annualize approximation: assuming 250 trading days and average 1 trade/day -> sqrt(250)
  return (avg / stdDev) * Math.sqrt(250);
}
