import { OhlcBarData, TechnicalSignals } from "../types";

export class TechnicalEngine {
  // Computes all technical signals for the latest bar in the series
  public static analyze(bars: OhlcBarData[]): TechnicalSignals {
    if (bars.length < 52) {
      // We need at least 52 bars for Ichimoku and other indicators
      return this.emptySignals();
    }

    const n = bars.length;
    const latestBar = bars[n - 1];
    const prevBar = bars[n - 2];
    const closePrices = bars.map(b => b.close);
    const highPrices = bars.map(b => b.high);
    const lowPrices = bars.map(b => b.low);
    const volumes = bars.map(b => b.volume);

    // 1. SMA (Simple Moving Average)
    const sma200 = this.computeSMA(closePrices, 200) || latestBar.close;

    // 2. EMA (Exponential Moving Average)
    const ema20 = this.computeEMA(closePrices, 20) || latestBar.close;
    const ema50 = this.computeEMA(closePrices, 50) || latestBar.close;

    // 3. VWAP (Volume Weighted Average Price)
    const vwap = this.computeVWAP(bars) || latestBar.close;

    // 4. ATR (Average True Range)
    const atr = this.computeATR(bars, 14) || (latestBar.high - latestBar.low);

    // 5. RSI (Relative Strength Index)
    const rsi = this.computeRSI(closePrices, 14);

    // 6. MACD (Moving Average Convergence Divergence)
    const macd = this.computeMACD(closePrices);

    // 7. Bollinger Bands
    const bollinger = this.computeBollingerBands(closePrices, 20, 2);

    // 8. ADX (Average Directional Index)
    const adx = this.computeADX(bars, 14);

    // 9. Ichimoku Cloud
    const ichimoku = this.computeIchimoku(bars);

    // 10. CCI (Commodity Channel Index)
    const cci = this.computeCCI(bars, 20);

    // 11. Momentum
    const momentum = this.computeMomentum(closePrices, 14);

    // 12. OBV (On-Balance Volume)
    const obv = this.computeOBV(closePrices, volumes);

    // 13. Supertrend
    const supertrend = this.computeSupertrend(bars, 10, 3.0);

    // 14. Stochastic Oscilator
    const stochastic = this.computeStochastic(bars, 14, 3, 3);

    // --- SCORING & EXPLAINER SYSTEM ---
    const explanation: string[] = [];
    let scoreSum = 0;
    let weightSum = 0;

    // A. Trend-following indicators (EMA, SMA, Supertrend, Ichimoku)
    // Weighted higher if ADX > 25 (strong trend)
    const trendWeight = adx > 25 ? 1.5 : 0.8;

    // EMA Cross/Alignment
    if (ema20 > ema50) {
      scoreSum += 0.5 * trendWeight;
      explanation.push(`EMA alignment is BULLISH (EMA20 > EMA50 by ${(ema20 - ema50).toFixed(4)}).`);
    } else {
      scoreSum += -0.5 * trendWeight;
      explanation.push(`EMA alignment is BEARISH (EMA20 < EMA50 by ${(ema50 - ema20).toFixed(4)}).`);
    }
    weightSum += 0.5 * trendWeight;

    // SMA 200 Reversion / Support
    if (latestBar.close > sma200) {
      scoreSum += 0.4 * trendWeight;
      explanation.push(`Price is trading ABOVE the SMA200 (Long-term BULLISH).`);
    } else {
      scoreSum += -0.4 * trendWeight;
      explanation.push(`Price is trading BELOW the SMA200 (Long-term BEARISH).`);
    }
    weightSum += 0.4 * trendWeight;

    // Supertrend
    if (supertrend.trend === "up") {
      scoreSum += 0.8 * trendWeight;
      explanation.push(`Supertrend is BUY (Bullish).`);
    } else {
      scoreSum += -0.8 * trendWeight;
      explanation.push(`Supertrend is SELL (Bearish).`);
    }
    weightSum += 0.8 * trendWeight;

    // Ichimoku Cloud position
    const midCloud = (ichimoku.senkouA + ichimoku.senkouB) / 2;
    if (latestBar.close > ichimoku.senkouA && latestBar.close > ichimoku.senkouB) {
      scoreSum += 0.6 * trendWeight;
      explanation.push(`Price is ABOVE the Ichimoku Cloud (Bullish structure).`);
    } else if (latestBar.close < ichimoku.senkouA && latestBar.close < ichimoku.senkouB) {
      scoreSum += -0.6 * trendWeight;
      explanation.push(`Price is BELOW the Ichimoku Cloud (Bearish structure).`);
    } else {
      explanation.push(`Price is INSIDE the Ichimoku Cloud (Neutral/Consolidation).`);
    }
    weightSum += 0.6 * trendWeight;

    // B. Mean-reverting / Oscillator indicators (RSI, Stochastic, CCI)
    // Weighted higher if ADX < 20 (ranging/sideways market)
    const rangeWeight = adx < 20 ? 1.5 : 0.6;

    // RSI Overbought / Oversold
    if (rsi > 70) {
      scoreSum += -0.8 * rangeWeight;
      explanation.push(`RSI is OVERBOUGHT at ${rsi.toFixed(1)} (Bearish pullback expected).`);
    } else if (rsi < 30) {
      scoreSum += 0.8 * rangeWeight;
      explanation.push(`RSI is OVERSOLD at ${rsi.toFixed(1)} (Bullish bounce expected).`);
    } else {
      // Neutral contribution but logged
      const offset = (rsi - 50) / 20; // -1 to +1
      scoreSum += offset * 0.1 * rangeWeight;
      explanation.push(`RSI is neutral at ${rsi.toFixed(1)}.`);
    }
    weightSum += 0.8 * rangeWeight;

    // Stochastic Oscillator
    if (stochastic.k > 80) {
      scoreSum += -0.5 * rangeWeight;
      explanation.push(`Stochastic is Overbought (K: ${stochastic.k.toFixed(1)}, D: ${stochastic.d.toFixed(1)}).`);
    } else if (stochastic.k < 20) {
      scoreSum += 0.5 * rangeWeight;
      explanation.push(`Stochastic is Oversold (K: ${stochastic.k.toFixed(1)}, D: ${stochastic.d.toFixed(1)}).`);
    }
    weightSum += 0.5 * rangeWeight;

    // C. Momentum & Volume indicators (MACD, OBV, VWAP)
    // MACD Histogram
    if (macd.histogram > 0) {
      scoreSum += 0.4;
      explanation.push(`MACD histogram is POSITIVE (${macd.histogram.toFixed(6)}).`);
    } else {
      scoreSum += -0.4;
      explanation.push(`MACD histogram is NEGATIVE (${macd.histogram.toFixed(6)}).`);
    }
    weightSum += 0.4;

    // VWAP
    if (latestBar.close > vwap) {
      scoreSum += 0.3;
      explanation.push(`Price is ABOVE the intraday VWAP.`);
    } else {
      scoreSum += -0.3;
      explanation.push(`Price is BELOW the intraday VWAP.`);
    }
    weightSum += 0.3;

    // Bollinger Band extremes
    if (latestBar.close > bollinger.upper) {
      scoreSum += -0.7 * rangeWeight;
      explanation.push(`Price is ABOVE Bollinger Upper Band (Mean reversion risk).`);
    } else if (latestBar.close < bollinger.lower) {
      scoreSum += 0.7 * rangeWeight;
      explanation.push(`Price is BELOW Bollinger Lower Band (Mean reversion bounce).`);
    }
    weightSum += 0.7 * rangeWeight;

    // Normalizing final score to [-1.0, 1.0]
    const rawScore = scoreSum / weightSum;
    const score = Math.max(-1.0, Math.min(1.0, rawScore));

    return {
      rsi,
      macd,
      ema20,
      ema50,
      sma200,
      vwap,
      adx,
      atr,
      bollinger,
      ichimoku,
      cci,
      momentum,
      obv,
      supertrend,
      stochastic,
      score,
      explanation,
    };
  }

  // --- MATHEMATICAL FORMULAS ---

  private static computeSMA(prices: number[], period: number): number | null {
    if (prices.length < period) return null;
    const slice = prices.slice(prices.length - period);
    const sum = slice.reduce((a, b) => a + b, 0);
    return sum / period;
  }

  private static computeEMA(prices: number[], period: number): number | null {
    if (prices.length < period) return null;
    let ema = this.computeSMA(prices.slice(0, period), period);
    if (ema === null) return null;
    
    const k = 2 / (period + 1);
    for (let i = period; i < prices.length; i++) {
      ema = (prices[i] - ema) * k + ema;
    }
    return ema;
  }

  private static computeVWAP(bars: OhlcBarData[]): number | null {
    let tpSum = 0;
    let volSum = 0;
    
    // Calculate for the current day/session context (last 24 bars for simplicity)
    const limit = Math.min(24, bars.length);
    const slice = bars.slice(bars.length - limit);
    
    for (const bar of slice) {
      const typicalPrice = (bar.high + bar.low + bar.close) / 3;
      tpSum += typicalPrice * bar.volume;
      volSum += bar.volume;
    }
    
    return volSum === 0 ? null : tpSum / volSum;
  }

  private static computeATR(bars: OhlcBarData[], period: number): number | null {
    if (bars.length < period + 1) return null;
    
    const trs: number[] = [];
    for (let i = 1; i < bars.length; i++) {
      const high = bars[i].high;
      const low = bars[i].low;
      const prevClose = bars[i - 1].close;
      
      const tr = Math.max(
        high - low,
        Math.abs(high - prevClose),
        Math.abs(low - prevClose)
      );
      trs.push(tr);
    }
    
    // Wilder's Moving Average of True Range
    let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < trs.length; i++) {
      atr = (atr * (period - 1) + trs[i]) / period;
    }
    return atr;
  }

  private static computeRSI(prices: number[], period: number): number {
    if (prices.length < period + 1) return 50;

    let gains = 0;
    let losses = 0;

    // First RSI step
    for (let i = 1; i <= period; i++) {
      const diff = prices[i] - prices[i - 1];
      if (diff > 0) gains += diff;
      else losses -= diff;
    }

    let avgGain = gains / period;
    let avgLoss = losses / period;

    // Smooth average gains and losses
    for (let i = period + 1; i < prices.length; i++) {
      const diff = prices[i] - prices[i - 1];
      if (diff > 0) {
        avgGain = (avgGain * (period - 1) + diff) / period;
        avgLoss = (avgLoss * (period - 1)) / period;
      } else {
        avgGain = (avgGain * (period - 1)) / period;
        avgLoss = (avgLoss * (period - 1) - diff) / period;
      }
    }

    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  }

  private static computeMACD(prices: number[]): { line: number; signal: number; histogram: number } {
    const ema12 = this.computeEMASeries(prices, 12);
    const ema26 = this.computeEMASeries(prices, 26);

    const macdLine: number[] = [];
    const minLength = Math.max(ema12.length, ema26.length);

    // Align series
    const start12 = prices.length - ema12.length;
    const start26 = prices.length - ema26.length;

    for (let i = 0; i < prices.length; i++) {
      const val12 = i >= start12 ? ema12[i - start12] : null;
      const val26 = i >= start26 ? ema26[i - start26] : null;

      if (val12 !== null && val26 !== null) {
        macdLine.push(val12 - val26);
      }
    }

    const signalLine = this.computeEMASeries(macdLine, 9);
    
    const latestMacd = macdLine[macdLine.length - 1] || 0;
    const latestSignal = signalLine[signalLine.length - 1] || 0;
    const latestHistogram = latestMacd - latestSignal;

    return {
      line: latestMacd,
      signal: latestSignal,
      histogram: latestHistogram,
    };
  }

  private static computeEMASeries(prices: number[], period: number): number[] {
    if (prices.length < period) return [];
    const ema: number[] = [];
    
    let seedSma = 0;
    for (let i = 0; i < period; i++) {
      seedSma += prices[i];
    }
    seedSma /= period;
    ema.push(seedSma);

    const k = 2 / (period + 1);
    for (let i = period; i < prices.length; i++) {
      const nextEma = (prices[i] - ema[ema.length - 1]) * k + ema[ema.length - 1];
      ema.push(nextEma);
    }
    return ema;
  }

  private static computeBollingerBands(
    prices: number[],
    period: number,
    stdDevMult: number
  ): { upper: number; middle: number; lower: number } {
    const latestPrices = prices.slice(prices.length - period);
    const middle = latestPrices.reduce((a, b) => a + b, 0) / period;
    
    // Variance
    const variance = latestPrices.reduce((a, b) => a + Math.pow(b - middle, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    return {
      upper: middle + stdDevMult * stdDev,
      middle: middle,
      lower: middle - stdDevMult * stdDev,
    };
  }

  private static computeADX(bars: OhlcBarData[], period: number): number {
    if (bars.length < period * 2) return 20; // Default buffer

    const trs: number[] = [];
    const plusDM: number[] = [];
    const minusDM: number[] = [];

    for (let i = 1; i < bars.length; i++) {
      const high = bars[i].high;
      const low = bars[i].low;
      const prevHigh = bars[i - 1].high;
      const prevLow = bars[i - 1].low;
      const prevClose = bars[i - 1].close;

      const tr = Math.max(
        high - low,
        Math.abs(high - prevClose),
        Math.abs(low - prevClose)
      );
      trs.push(tr);

      const upMove = high - prevHigh;
      const downMove = prevLow - low;

      let pDM = 0;
      let mDM = 0;

      if (upMove > 0 && upMove > downMove) pDM = upMove;
      if (downMove > 0 && downMove > upMove) mDM = downMove;

      plusDM.push(pDM);
      minusDM.push(mDM);
    }

    // Smooth via Wilder's
    let trSmoothed = trs.slice(0, period).reduce((a, b) => a + b, 0);
    let pdmSmoothed = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
    let mdmSmoothed = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

    const dxs: number[] = [];

    for (let i = period; i < trs.length; i++) {
      trSmoothed = trSmoothed - trSmoothed / period + trs[i];
      pdmSmoothed = pdmSmoothed - pdmSmoothed / period + plusDM[i];
      mdmSmoothed = mdmSmoothed - mdmSmoothed / period + minusDM[i];

      const plusDI = trSmoothed === 0 ? 0 : 100 * (pdmSmoothed / trSmoothed);
      const minusDI = trSmoothed === 0 ? 0 : 100 * (mdmSmoothed / trSmoothed);

      const diSum = plusDI + minusDI;
      const dx = diSum === 0 ? 0 : 100 * (Math.abs(plusDI - minusDI) / diSum);
      dxs.push(dx);
    }

    // Smooth DX to get ADX
    if (dxs.length < period) return 20;
    let adx = dxs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < dxs.length; i++) {
      adx = (adx * (period - 1) + dxs[i]) / period;
    }

    return adx;
  }

  private static computeIchimoku(
    bars: OhlcBarData[]
  ): { tenkan: number; kijun: number; senkouA: number; senkouB: number } {
    const getHighestHigh = (b: OhlcBarData[], lookback: number) => {
      const slice = b.slice(b.length - lookback);
      return Math.max(...slice.map(bar => bar.high));
    };

    const getLowestLow = (b: OhlcBarData[], lookback: number) => {
      const slice = b.slice(b.length - lookback);
      return Math.min(...slice.map(bar => bar.low));
    };

    const tenkan = (getHighestHigh(bars, 9) + getLowestLow(bars, 9)) / 2;
    const kijun = (getHighestHigh(bars, 26) + getLowestLow(bars, 26)) / 2;

    // Senkou Span A calculated at current bar
    const senkouA = (tenkan + kijun) / 2;

    // Senkou Span B over past 52 bars
    const senkouB = (getHighestHigh(bars, 52) + getLowestLow(bars, 52)) / 2;

    return { tenkan, kijun, senkouA, senkouB };
  }

  private static computeCCI(bars: OhlcBarData[], period: number): number {
    if (bars.length < period) return 0;
    const slice = bars.slice(bars.length - period);
    const tps = slice.map(b => (b.high + b.low + b.close) / 3);
    
    const smaTp = tps.reduce((a, b) => a + b, 0) / period;
    
    // Mean Deviation
    const meanDev = tps.reduce((sum, tp) => sum + Math.abs(tp - smaTp), 0) / period;
    if (meanDev === 0) return 0;

    const latestTp = tps[tps.length - 1];
    return (latestTp - smaTp) / (0.015 * meanDev);
  }

  private static computeMomentum(prices: number[], period: number): number {
    if (prices.length < period) return 0;
    return prices[prices.length - 1] - prices[prices.length - 1 - period];
  }

  private static computeOBV(prices: number[], volumes: number[]): number {
    let obv = 0;
    for (let i = 1; i < prices.length; i++) {
      if (prices[i] > prices[i - 1]) {
        obv += volumes[i];
      } else if (prices[i] < prices[i - 1]) {
        obv -= volumes[i];
      }
    }
    return obv;
  }

  private static computeSupertrend(
    bars: OhlcBarData[],
    period: number,
    multiplier: number
  ): { trend: "up" | "down"; value: number } {
    // Requires ATR
    const atrSeries: number[] = [];
    // Precalculate ATR for the whole series to trace Supertrend
    for (let i = period; i <= bars.length; i++) {
      const slice = bars.slice(0, i);
      const atrVal = this.computeATR(slice, period) || 0;
      atrSeries.push(atrVal);
    }

    const trs = bars.map((b, i) => {
      if (i === 0) return b.high - b.low;
      return Math.max(
        b.high - b.low,
        Math.abs(b.high - bars[i - 1].close),
        Math.abs(b.low - bars[i - 1].close)
      );
    });

    let trend: "up" | "down" = "up";
    let supertrendValue = 0;

    const n = bars.length;
    let prevLowerBand = 0;
    let prevUpperBand = 0;
    let prevSupertrend = 0;
    let prevTrend: "up" | "down" = "up";

    // Trace from start of ATR availability (index = period)
    for (let i = period; i < n; i++) {
      const bar = bars[i];
      // Get ATR at this index (align index)
      const currentAtr = atrSeries[i - period] || 0.001;

      const hl2 = (bar.high + bar.low) / 2;
      let basicUpperBand = hl2 + multiplier * currentAtr;
      let basicLowerBand = hl2 - multiplier * currentAtr;

      let upperBand = basicUpperBand;
      let lowerBand = basicLowerBand;

      // Lock in bands
      if (i > period) {
        const prevBar = bars[i - 1];
        if (basicUpperBand < prevUpperBand || prevBar.close > prevUpperBand) {
          upperBand = basicUpperBand;
        } else {
          upperBand = prevUpperBand;
        }

        if (basicLowerBand > prevLowerBand || prevBar.close < prevLowerBand) {
          lowerBand = basicLowerBand;
        } else {
          lowerBand = prevLowerBand;
        }
      }

      // Switch trend
      if (i === period) {
        trend = bar.close > upperBand ? "up" : "down";
        supertrendValue = trend === "up" ? lowerBand : upperBand;
      } else {
        if (prevTrend === "up" && bar.close < lowerBand) {
          trend = "down";
          supertrendValue = upperBand;
        } else if (prevTrend === "down" && bar.close > upperBand) {
          trend = "up";
          supertrendValue = lowerBand;
        } else {
          trend = prevTrend;
          supertrendValue = trend === "up" ? lowerBand : upperBand;
        }
      }

      prevLowerBand = lowerBand;
      prevUpperBand = upperBand;
      prevSupertrend = supertrendValue;
      prevTrend = trend;
    }

    return { trend, value: supertrendValue };
  }

  private static computeStochastic(
    bars: OhlcBarData[],
    period: number,
    kPeriod: number,
    dPeriod: number
  ): { k: number; d: number } {
    if (bars.length < period + kPeriod + dPeriod) {
      return { k: 50, d: 50 };
    }

    const rawKs: number[] = [];

    // Calculate raw %K values for the recent bars to smooth them later
    const buffer = kPeriod + dPeriod + 2;
    for (let offset = buffer; offset >= 0; offset--) {
      const endIdx = bars.length - offset;
      const slice = bars.slice(endIdx - period, endIdx);
      
      const highestHigh = Math.max(...slice.map(b => b.high));
      const lowestLow = Math.min(...slice.map(b => b.low));
      const currentClose = bars[endIdx - 1].close;

      const num = currentClose - lowestLow;
      const den = highestHigh - lowestLow;
      const rawK = den === 0 ? 50 : 100 * (num / den);
      rawKs.push(rawK);
    }

    // %K is smoothed rawK over kPeriod
    const kSeries: number[] = [];
    for (let i = kPeriod; i <= rawKs.length; i++) {
      const slice = rawKs.slice(i - kPeriod, i);
      const avgK = slice.reduce((a, b) => a + b, 0) / kPeriod;
      kSeries.push(avgK);
    }

    // %D is smoothed %K over dPeriod
    const latestK = kSeries[kSeries.length - 1] || 50;
    const dSeries = kSeries.slice(kSeries.length - dPeriod);
    const latestD = dSeries.reduce((a, b) => a + b, 0) / dPeriod;

    return { k: latestK, d: latestD };
  }

  private static emptySignals(): TechnicalSignals {
    return {
      rsi: 50,
      macd: { line: 0, signal: 0, histogram: 0 },
      ema20: 0,
      ema50: 0,
      sma200: 0,
      vwap: 0,
      adx: 20,
      atr: 0,
      bollinger: { upper: 0, middle: 0, lower: 0 },
      ichimoku: { tenkan: 0, kijun: 0, senkouA: 0, senkouB: 0 },
      cci: 0,
      momentum: 0,
      obv: 0,
      supertrend: { trend: "up", value: 0 },
      stochastic: { k: 50, d: 50 },
      score: 0,
      explanation: ["Insufficient data to calculate technical signals."],
    };
  }
}
