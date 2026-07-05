import { BlendedAnalysis, ScenarioSet, ScenarioDetails, MarketHypothesis } from "../types";

export class ScenarioEngine {
  // Generates Bull, Bear, and Neutral probabilistic scenarios mapped to hypotheses
  public static generate(analysis: BlendedAnalysis, latestPrice: number): ScenarioSet {
    const atr = analysis.technicalSignals.atr;
    const pipDecimal = latestPrice > 50 ? 2 : 4;
    const pipSize = Math.pow(10, -pipDecimal);

    const hypotheses = analysis.hypotheses ?? [];
    const dominantHypothesis = hypotheses[0];
    const trendStructure = analysis.trendSignals.structure;

    // 1. Calculate direction probabilities by summing probabilities of supporting hypotheses
    let pBull = 0.05;
    let pBear = 0.05;
    let pNeutral = 0.05;

    for (const h of hypotheses) {
      if (h.id === "INSTITUTIONAL_ACCUMULATION") {
        pBull += h.probability;
      } else if (h.id === "INSTITUTIONAL_DISTRIBUTION") {
        pBear += h.probability;
      } else if (h.id === "RANGE_CONSOLIDATION") {
        pNeutral += h.probability;
      } else if (h.id === "FALSE_BREAKOUT" || h.id === "PROFIT_TAKING") {
        if (trendStructure === "BULLISH") {
          pBear += h.probability;
        } else if (trendStructure === "BEARISH") {
          pBull += h.probability;
        } else {
          pNeutral += h.probability;
        }
      } else if (h.id === "MACRO_SHOCK_RESPONSE") {
        const scoreSum = analysis.calendarSignals.score + analysis.newsSignals.score;
        if (scoreSum > 0) {
          pBull += h.probability;
        } else {
          pBear += h.probability;
        }
      }
    }

    // Normalize so they sum exactly to 1.0
    const sum = pBull + pBear + pNeutral;
    const pBullNorm = Number((pBull / sum).toFixed(2));
    const pBearNorm = Number((pBear / sum).toFixed(2));
    const pNeutralNorm = Number((1.0 - pBullNorm - pBearNorm).toFixed(2));

    // 2. Locate closest support & resistance zones for structural stop/entry logic
    const demandZones = analysis.priceActionSignals.supplyDemandZones.filter(z => z.type === "DEMAND");
    const supplyZones = analysis.priceActionSignals.supplyDemandZones.filter(z => z.type === "SUPPLY");

    // Falls back to ATR buffers if no zones exist
    const supportLevel = demandZones.length > 0 ? demandZones[0].topPrice : latestPrice - 1.5 * atr;
    const invalidationSupport = demandZones.length > 0 ? demandZones[0].bottomPrice : supportLevel - 0.5 * atr;

    const resistanceLevel = supplyZones.length > 0 ? supplyZones[0].bottomPrice : latestPrice + 1.5 * atr;
    const invalidationResistance = supplyZones.length > 0 ? supplyZones[0].topPrice : resistanceLevel + 0.5 * atr;

    // --- BULL SCENARIO SETUP ---
    const bullEntry = Number(Math.min(latestPrice, supportLevel + 0.2 * atr).toFixed(pipDecimal + 1));
    const bullSL = Number(Math.min(bullEntry - 1.2 * atr, invalidationSupport).toFixed(pipDecimal + 1));
    const bullRisk = bullEntry - bullSL;
    const bullTP = Number((bullEntry + bullRisk * 2.5).toFixed(pipDecimal + 1));

    // Find first hypothesis supporting BULL
    const bullHypo = hypotheses.find(h => 
      h.id === "INSTITUTIONAL_ACCUMULATION" || 
      ((h.id === "FALSE_BREAKOUT" || h.id === "PROFIT_TAKING") && trendStructure === "BEARISH") ||
      (h.id === "MACRO_SHOCK_RESPONSE" && (analysis.calendarSignals.score + analysis.newsSignals.score) > 0)
    ) || dominantHypothesis;

    const bullScenario: ScenarioDetails = {
      direction: "BULL",
      probability: pBullNorm,
      entryPrice: bullEntry,
      stopLoss: bullSL,
      takeProfit: bullTP,
      invalidationTrigger: bullHypo?.invalidationConditions.map(c => c.description).join(" o ") || `H1 close below support at ${bullSL.toFixed(pipDecimal + 1)}`,
      catalysts: bullHypo?.evidenceFor.slice(0, 3).map(e => `${e.factor}: ${e.description}`) || ["Bullish order block mitigation confirmation."],
      risks: bullHypo?.evidenceAgainst.slice(0, 2).map(e => `${e.factor}: ${e.description}`) || ["Unpredicted hawkish central bank speech."],
    };

    // --- BEAR SCENARIO SETUP ---
    const bearEntry = Number(Math.max(latestPrice, resistanceLevel - 0.2 * atr).toFixed(pipDecimal + 1));
    const bearSL = Number(Math.max(bearEntry + 1.2 * atr, invalidationResistance).toFixed(pipDecimal + 1));
    const bearRisk = bearSL - bearEntry;
    const bearTP = Number((bearEntry - bearRisk * 2.5).toFixed(pipDecimal + 1));

    // Find first hypothesis supporting BEAR
    const bearHypo = hypotheses.find(h => 
      h.id === "INSTITUTIONAL_DISTRIBUTION" || 
      ((h.id === "FALSE_BREAKOUT" || h.id === "PROFIT_TAKING") && trendStructure === "BULLISH") ||
      (h.id === "MACRO_SHOCK_RESPONSE" && (analysis.calendarSignals.score + analysis.newsSignals.score) <= 0)
    ) || dominantHypothesis;

    const bearScenario: ScenarioDetails = {
      direction: "BEAR",
      probability: pBearNorm,
      entryPrice: bearEntry,
      stopLoss: bearSL,
      takeProfit: bearTP,
      invalidationTrigger: bearHypo?.invalidationConditions.map(c => c.description).join(" o ") || `H1 close above resistance at ${bearSL.toFixed(pipDecimal + 1)}`,
      catalysts: bearHypo?.evidenceFor.slice(0, 3).map(e => `${e.factor}: ${e.description}`) || ["Bearish engulfing confirmation on H1."],
      risks: bearHypo?.evidenceAgainst.slice(0, 2).map(e => `${e.factor}: ${e.description}`) || ["Sudden geopolitical flight to safe havens."],
    };

    // --- NEUTRAL SCENARIO SETUP ---
    const neutEntry = Number(latestPrice.toFixed(pipDecimal + 1));
    const neutSL = Number((latestPrice - 2.0 * atr).toFixed(pipDecimal + 1));
    const neutTP = Number((latestPrice + 1.0 * atr).toFixed(pipDecimal + 1));

    const neutralHypo = hypotheses.find(h => h.id === "RANGE_CONSOLIDATION") || dominantHypothesis;

    const neutralScenario: ScenarioDetails = {
      direction: "NEUTRAL",
      probability: pNeutralNorm,
      entryPrice: neutEntry,
      stopLoss: neutSL,
      takeProfit: neutTP,
      invalidationTrigger: neutralHypo?.invalidationConditions.map(c => c.description).join(" o ") || "Breakout of range: high volume breach of support/resistance.",
      catalysts: neutralHypo?.evidenceFor.slice(0, 3).map(e => `${e.factor}: ${e.description}`) || ["Lack of upcoming high-impact economic releases."],
      risks: neutralHypo?.evidenceAgainst.slice(0, 2).map(e => `${e.factor}: ${e.description}`) || ["Late-session breakout momentum."],
    };

    return {
      analysisId: analysis.pair + "_" + analysis.timeframe,
      bull: bullScenario,
      bear: bearScenario,
      neutral: neutralScenario,
    };
  }
}
