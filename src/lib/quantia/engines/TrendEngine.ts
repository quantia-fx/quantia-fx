import { OhlcBarData, TrendSignals } from "../types";

export class TrendEngine {
  /**
   * Analyzes trend structure using least-squares linear regression on closing prices,
   * complemented by swing point geometry.
   */
  public static analyze(bars: OhlcBarData[]): TrendSignals {
    const n = bars.length;
    if (n < 30) {
      return this.emptySignals();
    }

    const latestBar = bars[n - 1];
    const pipDecimal = latestBar.close > 50 ? 2 : 4;
    const pipSize = Math.pow(10, -pipDecimal);

    const explanations: string[] = [];

    // --- 1. LOCAL SWING POINTS SCANNER ---
    // Identifies peaks and troughs using a 3-bar window
    interface LocalSwing {
      type: "HH" | "HL" | "LH" | "LL";
      price: number;
      timestamp: Date;
      index: number;
    }
    const swings: LocalSwing[] = [];
    const lookback = 3;
    let lastHigh: number | null = null;
    let lastLow: number | null = null;

    for (let i = lookback; i < n - lookback; i++) {
      const high = bars[i].high;
      const low = bars[i].low;
      let isHigh = true;
      let isLow = true;

      for (let j = 1; j <= lookback; j++) {
        if (bars[i - j].high >= high || bars[i + j].high > high) isHigh = false;
        if (bars[i - j].low <= low || bars[i + j].low < low) isLow = false;
      }

      if (isHigh) {
        let type: "HH" | "LH" = "HH";
        if (lastHigh !== null && high < lastHigh) {
          type = "LH";
        }
        swings.push({ type, price: high, timestamp: bars[i].timestamp, index: i });
        lastHigh = high;
      }

      if (isLow) {
        let type: "HL" | "LL" = "HL";
        if (lastLow !== null && low > lastLow) {
          type = "LL";
        }
        swings.push({ type, price: low, timestamp: bars[i].timestamp, index: i });
        lastLow = low;
      }
    }

    // Map to public type format
    const publicSwings = swings.map(s => ({
      type: s.type,
      price: s.price,
      timestamp: s.timestamp,
    }));


    // --- 2. LEAST-SQUARES LINEAR REGRESSION CHANNEL ---
    // Window length: last 50 bars (or all bars if n < 50)
    const w = Math.min(50, n);
    const slice = bars.slice(n - w);
    const y = slice.map(b => b.close);
    const x = Array.from({ length: w }, (_, i) => i);

    const meanX = (w - 1) / 2;
    const meanY = y.reduce((sum, val) => sum + val, 0) / w;

    let num = 0;
    let den = 0;
    for (let i = 0; i < w; i++) {
      const diffX = x[i] - meanX;
      const diffY = y[i] - meanY;
      num += diffX * diffY;
      den += diffX * diffX;
    }

    // Slope (m) and Intercept (b)
    const slope = den !== 0 ? num / den : 0;
    const intercept = meanY - slope * meanX;

    // Calculate Residuals, standard deviation, and R2 (coefficient of determination)
    let residualSumSq = 0;
    let totalSumSq = 0;
    const residuals: number[] = [];

    for (let i = 0; i < w; i++) {
      const predictedY = slope * x[i] + intercept;
      const residual = y[i] - predictedY;
      residuals.push(residual);
      
      residualSumSq += residual * residual;
      totalSumSq += (y[i] - meanY) * (y[i] - meanY);
    }

    // Standard deviation of residuals (sigma)
    const stdDev = Math.sqrt(residualSumSq / w);
    // R2 coefficient of determination (clamped between 0 and 1)
    const r2 = totalSumSq > 0 ? Math.max(0, Math.min(1.0, 1 - residualSumSq / totalSumSq)) : 0;

    // Channel projections for the latest bar (x = w - 1)
    const latestCenter = slope * (w - 1) + intercept;
    const upperLine = latestCenter + 2 * stdDev;
    const lowerLine = latestCenter - 2 * stdDev;

    const slopePips = slope / pipSize; // slope scaled to pips per bar

    // Breakout checking: price closes outside bands with strong candle body (> 1.5 * ATR)
    let breakout: "UP" | "DOWN" | "NONE" = "NONE";
    let isBreakout = false;
    const latestAtr = latestBar.atr * pipSize;

    if (latestBar.close > upperLine && (latestBar.close - latestBar.open) > 1.2 * latestAtr) {
      breakout = "UP";
      isBreakout = true;
    } else if (latestBar.close < lowerLine && (latestBar.open - latestBar.close) > 1.2 * latestAtr) {
      breakout = "DOWN";
      isBreakout = true;
    }

    const channelStrength = r2; // R2 directly maps to trend linearity strength

    const channelData = {
      upperLine: Number(upperLine.toFixed(pipDecimal + 1)),
      lowerLine: Number(lowerLine.toFixed(pipDecimal + 1)),
      slope: Number(slopePips.toFixed(4)),
      r2: Number(r2.toFixed(3)),
      stdDev: Number(stdDev.toFixed(pipDecimal + 1)),
      channelStrength: Number(channelStrength.toFixed(3)),
      isBreakout,
    };


    // --- 3. CONFIRMATION AND SCORE FUSION ---
    // Evaluates structure based on both regression slope and geometric swing points
    let structure: "BULLISH" | "BEARISH" | "SIDEWAYS" = "SIDEWAYS";
    let score = 0;

    // Determine primary direction from regression slope
    const isSlopeBullish = slopePips > 0.05;
    const isSlopeBearish = slopePips < -0.05;

    // Determine direction from last two swings
    const lastTwoSwings = swings.slice(-2);
    let swingBullish = false;
    let swingBearish = false;

    if (lastTwoSwings.length === 2) {
      const types = lastTwoSwings.map(s => s.type);
      if (types.includes("HH") || types.includes("HL")) {
        swingBullish = true;
      }
      if (types.includes("LH") || types.includes("LL")) {
        swingBearish = true;
      }
    }

    if (isSlopeBullish) {
      structure = "BULLISH";
      // Full score if swings confirm the slope
      score = swingBullish ? 0.85 : 0.40; // reduced score if swings diverge (warning of exhaustion)
    } else if (isSlopeBearish) {
      structure = "BEARISH";
      score = swingBearish ? -0.85 : -0.40;
    } else {
      structure = "SIDEWAYS";
      score = 0;
    }

    // Breakout adjustments
    if (breakout === "UP") score += 0.35;
    if (breakout === "DOWN") score -= 0.35;

    // Consolidating check (ATR squeeze or flat channel with low R2)
    const isConsolidating = r2 < 0.25 && Math.abs(slopePips) < 0.08;

    // Compile explanations
    explanations.push(`Linear regression channel calculated over last ${w} bars.`);
    explanations.push(`Regression Slope: ${slopePips.toFixed(2)} pips/bar (R²: ${r2.toFixed(2)}, stdDev: ${(stdDev / pipSize).toFixed(1)} pips).`);
    
    if (isConsolidating) {
      explanations.push("Market state: Sideways consolidation (Low R² linearity, flat slope).");
    } else {
      explanations.push(`Market state: ${structure} trend. Linearity is ${r2 > 0.65 ? "strong" : "moderate"}.`);
    }

    if (isBreakout) {
      explanations.push(`BREAKOUT DETECTED: Price broke ${breakout === "UP" ? "above" : "below"} the 2-standard-deviation channel.`);
    }

    if (lastTwoSwings.length > 0) {
      const swingStr = lastTwoSwings.map(s => `${s.type} at ${s.price.toFixed(pipDecimal + 1)}`).join(", ");
      explanations.push(`Recent structural swings: ${swingStr}.`);
    }

    return {
      structure,
      swings: publicSwings,
      breakout,
      channel: channelData,
      isConsolidating,
      score: Math.max(-1.0, Math.min(1.0, score)),
      explanation: explanations,
    };
  }

  private static emptySignals(): TrendSignals {
    return {
      structure: "SIDEWAYS",
      swings: [],
      breakout: "NONE",
      channel: null,
      isConsolidating: true,
      score: 0,
      explanation: ["Insufficient bars to calculate linear regression channels."],
    };
  }
}
