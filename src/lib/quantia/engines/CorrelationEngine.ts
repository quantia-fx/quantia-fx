import { CorrelationSignals, OhlcBarData, MacroAssetProvider } from "../types";

export class CorrelationEngine {
  // Expected standard macro-correlation direction for standard pairs (reference table)
  private static EXPECTED_CORRELATIONS: Record<string, Record<string, "POSITIVE" | "NEGATIVE">> = {
    EUR_USD: { DXY: "NEGATIVE", XAU_USD: "POSITIVE", SP500: "POSITIVE", NASDAQ: "POSITIVE", VIX: "NEGATIVE", US10Y: "NEGATIVE", BTC_USD: "POSITIVE" },
    GBP_USD: { DXY: "NEGATIVE", XAU_USD: "POSITIVE", SP500: "POSITIVE", NASDAQ: "POSITIVE", VIX: "NEGATIVE", US10Y: "NEGATIVE", BTC_USD: "POSITIVE" },
    USD_JPY: { DXY: "POSITIVE", XAU_USD: "NEGATIVE", SP500: "NEGATIVE", NASDAQ: "NEGATIVE", VIX: "POSITIVE", US10Y: "POSITIVE", BTC_USD: "NEGATIVE" },
    AUD_USD: { DXY: "NEGATIVE", XAU_USD: "POSITIVE", SP500: "POSITIVE", NASDAQ: "POSITIVE", VIX: "NEGATIVE", US10Y: "NEGATIVE", BTC_USD: "POSITIVE" },
    USD_CAD: { DXY: "POSITIVE", XAU_USD: "NEGATIVE", SP500: "NEGATIVE", NASDAQ: "NEGATIVE", VIX: "POSITIVE", US10Y: "POSITIVE", BTC_USD: "NEGATIVE" },
    USD_CHF: { DXY: "POSITIVE", XAU_USD: "NEGATIVE", SP500: "NEGATIVE", NASDAQ: "NEGATIVE", VIX: "POSITIVE", US10Y: "POSITIVE", BTC_USD: "NEGATIVE" },
  };

  /**
   * Performs real Pearson correlation analysis on log returns using multiple windows.
   * Leverages the MacroAssetProvider abstraction.
   */
  public static async analyze(
    pair: string,
    timeframe: string,
    pairBars: OhlcBarData[],
    macroProvider: MacroAssetProvider
  ): Promise<CorrelationSignals & { metadata: { source: string } }> {
    const explanations: string[] = [];
    const n = pairBars.length;

    // We need enough bars for the maximum window (200 + 1)
    if (n < 201) {
      return this.emptySignals(pair);
    }

    const macroAssets = ["DXY", "XAU_USD", "SP500", "NASDAQ", "VIX", "US10Y", "BTC_USD"];
    const windows = [20, 50, 100, 200];
    
    // Store Pearson coefficients: asset -> window -> coefficient
    const coefficients: Record<string, Record<number, number>> = {};
    for (const asset of macroAssets) {
      coefficients[asset] = {};
    }

    // Expected correlations for the selected pair
    const expected = this.EXPECTED_CORRELATIONS[pair] || {
      DXY: "NEGATIVE", XAU_USD: "POSITIVE", SP500: "POSITIVE", NASDAQ: "POSITIVE", VIX: "NEGATIVE", US10Y: "NEGATIVE", BTC_USD: "POSITIVE"
    };

    // Calculate logs returns for pair on all possible windows
    // returns[i] = ln(close[i] / close[i-1])
    const pairCloses = pairBars.map(b => b.close);
    const pairReturns = this.calculateLogReturns(pairCloses);

    // Fetch macro assets historical bars and compute log returns
    for (const asset of macroAssets) {
      try {
        // Fetch max lookback + 1 to align returns length with windows
        const assetBars = await macroProvider.getHistoricalAssetBars(asset, timeframe, n);
        if (assetBars.length < n) {
          throw new Error(`Insufficient bars returned for macro asset ${asset}`);
        }
        
        const assetCloses = assetBars.map(b => b.close);
        const assetReturns = this.calculateLogReturns(assetCloses);

        // Compute Pearson for each window
        for (const w of windows) {
          const slicePair = pairReturns.slice(pairReturns.length - w);
          const sliceAsset = assetReturns.slice(assetReturns.length - w);
          
          coefficients[asset][w] = this.calculatePearson(slicePair, sliceAsset);
        }
      } catch (err: any) {
        console.error(`Error calculating correlation for ${asset}:`, err);
        // Fallback to neutral correlation if asset load fails
        for (const w of windows) {
          coefficients[asset][w] = 0;
        }
      }
    }

    // Evaluate alignments and divergences on the 20-period window (most reactive to current shift)
    const alignedAssets: string[] = [];
    const divergentAssets: string[] = [];
    let alignmentScoreSum = 0;
    let alignmentCount = 0;

    for (const asset of macroAssets) {
      const coeff20 = coefficients[asset][20];
      const expectedDir = expected[asset];

      // Check if correlation matches expectation
      const isExpectedMatch = 
        (expectedDir === "POSITIVE" && coeff20 > 0.15) || 
        (expectedDir === "NEGATIVE" && coeff20 < -0.15);

      if (isExpectedMatch) {
        alignedAssets.push(asset);
        // Add to scoring weight (higher correlation strength increases contribution)
        alignmentScoreSum += coeff20 * (expectedDir === "POSITIVE" ? 1.0 : -1.0);
      } else if (
        (expectedDir === "POSITIVE" && coeff20 < -0.3) ||
        (expectedDir === "NEGATIVE" && coeff20 > 0.3)
      ) {
        // Severe alignment break
        divergentAssets.push(asset);
        alignmentScoreSum -= coeff20 * (expectedDir === "POSITIVE" ? 1.0 : -1.0);
      }
      alignmentCount++;
    }

    // Blend score in [-1.0, 1.0] representing macro alignment factor
    // positive = aligned with normal macro dynamics
    // negative = diverged/contrarian macro conditions
    const rawScore = alignmentCount > 0 ? alignmentScoreSum / alignmentCount : 0;
    const score = Math.max(-1.0, Math.min(1.0, rawScore));

    // Compile explanations and detail tables
    explanations.push(`[DATA SOURCE: simulated_correlation_data] Pearson cross-asset correlation computed.`);
    explanations.push(`Correlation Score: ${score.toFixed(2)} (Directional alignment with global macro drivers).`);

    if (divergentAssets.length > 0) {
      explanations.push(`Divergences: ${divergentAssets.join(", ")} broke typical correlation patterns.`);
    } else {
      explanations.push("Alignment check: All macro assets are in typical lock-step alignment.");
    }

    // Detailed window output for audit logs
    for (const asset of macroAssets) {
      const w20 = coefficients[asset][20].toFixed(2);
      const w50 = coefficients[asset][50].toFixed(2);
      const w100 = coefficients[asset][100].toFixed(2);
      const w200 = coefficients[asset][200].toFixed(2);
      explanations.push(
        `- ${asset} (Expected: ${expected[asset]}): r_20: ${w20}, r_50: ${w50}, r_100: ${w100}, r_200: ${w200}`
      );
    }

    return {
      score,
      matrix: this.getMatrix20(coefficients),
      explanation: explanations,
      metadata: {
        source: "simulated_correlation_data",
      },
    };
  }

  // Helper: log returns series
  public static calculateLogReturns(prices: number[]): number[] {
    const returns: number[] = [];
    for (let i = 1; i < prices.length; i++) {
      if (prices[i - 1] === 0) {
        returns.push(0);
      } else {
        returns.push(Math.log(prices[i] / prices[i - 1]));
      }
    }
    return returns;
  }

  // Helper: Pearson correlation coefficient calculation
  public static calculatePearson(x: number[], y: number[]): number {
    const n = x.length;
    if (n === 0 || n !== y.length) return 0;
    
    const meanX = x.reduce((a, b) => a + b, 0) / n;
    const meanY = y.reduce((a, b) => a + b, 0) / n;
    
    let num = 0;
    let denX = 0;
    let denY = 0;
    
    for (let i = 0; i < n; i++) {
      const diffX = x[i] - meanX;
      const diffY = y[i] - meanY;
      num += diffX * diffY;
      denX += diffX * diffX;
      denY += diffY * diffY;
    }
    
    if (denX === 0 || denY === 0) return 0;
    return num / Math.sqrt(denX * denY);
  }

  private static getMatrix20(coefficients: Record<string, Record<number, number>>): Record<string, number> {
    const matrix: Record<string, number> = {};
    for (const [asset, windows] of Object.entries(coefficients)) {
      matrix[asset] = windows[20];
    }
    return matrix;
  }

  private static emptySignals(pair: string): CorrelationSignals & { metadata: { source: string } } {
    return {
      score: 0,
      matrix: {},
      explanation: ["Insufficient history to calculate Pearson log-returns correlation."],
      metadata: {
        source: "simulated_correlation_data",
      },
    };
  }
}
