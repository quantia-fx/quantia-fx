import { OhlcBarData, RiskSignals } from "../types";

export class RiskEngine {
  // Evaluates risk levels, market volatility, spread, and signal contradictions
  public static analyze(
    bars: OhlcBarData[],
    subScores: {
      tech: number;
      trend: number;
      priceAction: number;
      news: number;
      macro: number;
      sentiment: number;
      correlation: number;
    },
    latestSpread: number,
    isMacroEventImminent: boolean
  ): RiskSignals {
    const explanations: string[] = [];
    const warnings: string[] = [];
    const latestBar = bars[bars.length - 1];

    // 1. Volatility Assessment (using ATR as percentage of price)
    const atrRatio = latestBar.atr / latestBar.close;
    let volatilityRank: "LOW" | "NORMAL" | "HIGH" | "EXTREME" = "NORMAL";
    let volRiskContrib = 0.2;

    if (atrRatio > 0.008) {
      volatilityRank = "EXTREME";
      volRiskContrib = 1.0;
      warnings.push("Extreme volatility regime detected (ATR is highly elevated).");
    } else if (atrRatio > 0.004) {
      volatilityRank = "HIGH";
      volRiskContrib = 0.7;
      warnings.push("High volatility detected. Widen stop loss targets.");
    } else if (atrRatio < 0.001) {
      volatilityRank = "LOW";
      volRiskContrib = 0.1;
      explanations.push("Market is in low-volatility compression. Breakout pending.");
    } else {
      volatilityRank = "NORMAL";
      volRiskContrib = 0.3;
    }

    // 2. Spread Assessment
    let spreadRank: "LOW" | "NORMAL" | "HIGH" = "NORMAL";
    let spreadRiskContrib = 0.1;
    const pipDecimal = latestBar.close > 50 ? 2 : 4;
    const normalSpread = pipDecimal === 2 ? 3.0 : 2.0;

    if (latestSpread > normalSpread * 2.5) {
      spreadRank = "HIGH";
      spreadRiskContrib = 0.8;
      warnings.push(`Spread is extremely WIDE (${latestSpread} pips). Avoid market executions.`);
    } else if (latestSpread < normalSpread * 0.9) {
      spreadRank = "LOW";
      spreadRiskContrib = 0.0;
    } else {
      spreadRank = "NORMAL";
      spreadRiskContrib = 0.2;
    }

    // 3. Contradiction Score (variance between engine scores)
    const scores = Object.values(subScores);
    const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    const variance = scores.reduce((sum, s) => sum + Math.pow(s - mean, 2), 0) / scores.length;
    
    // Contradiction score ranges from 0.0 (perfect agreement) to 1.0 (polar disagreement)
    // Max theoretical variance is 1.0 (if half are +1 and half are -1)
    const contradictionScore = Math.min(1.0, Math.sqrt(variance));
    if (contradictionScore > 0.5) {
      warnings.push(
        `High signal contradiction detected (Engine divergence is ${(contradictionScore * 100).toFixed(0)}%).`
      );
    }

    // 4. Macro risk
    const macroRiskContrib = isMacroEventImminent ? 0.8 : 0.0;
    if (isMacroEventImminent) {
      warnings.push("Imminent high-impact macroeconomic event. Risk of slippage.");
    }

    // Blend risk components:
    // 30% Volatility + 20% Spread + 30% Contradiction + 20% Macro Proximity
    const overallRisk = 
      0.3 * volRiskContrib + 
      0.2 * spreadRiskContrib + 
      0.3 * contradictionScore + 
      0.2 * macroRiskContrib;

    explanations.push(`Overall Risk Score: ${(overallRisk * 100).toFixed(0)}%`);
    explanations.push(`Signal Contradiction: ${(contradictionScore * 100).toFixed(0)}%`);
    explanations.push(`Volatility: ${volatilityRank} (ATR: ${latestBar.atr} pips).`);
    explanations.push(`Spread: ${spreadRank} (${latestSpread} pips).`);

    return {
      overallRisk: Math.max(0.0, Math.min(1.0, overallRisk)),
      volatilityRank,
      spreadRank,
      contradictionScore,
      warnings,
      explanation: explanations,
    };
  }
}
