import { MarketDataProvider, MacroAssetProvider, OhlcBarData, TickData } from "../types";

// Seeded random helper for deterministic simulation
export class SeededRandom {
  private seed: number;

  constructor(seedString: string) {
    this.seed = this.hashCode(seedString);
  }

  private hashCode(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const character = str.charCodeAt(i);
      hash = (hash << 5) - hash + character;
      hash = hash & hash;
    }
    return Math.abs(hash);
  }

  public next(): number {
    const x = Math.sin(this.seed++) * 10000;
    return x - Math.floor(x);
  }

  public nextRange(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  public nextNormal(mean = 0, stdDev = 1): number {
    const u1 = this.next() || 0.0001;
    const u2 = this.next();
    const randStdNormal = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + stdDev * randStdNormal;
  }
}

// Configured standard forex symbols and related macro assets metadata
export const PAIR_METADATA: Record<string, { basePrice: number; pipDecimal: number; description: string }> = {
  // Forex Pairs
  EUR_USD: { basePrice: 1.08500, pipDecimal: 4, description: "Euro / US Dollar" },
  GBP_USD: { basePrice: 1.27200, pipDecimal: 4, description: "British Pound / US Dollar" },
  USD_JPY: { basePrice: 157.50, pipDecimal: 2, description: "US Dollar / Japanese Yen" },
  AUD_USD: { basePrice: 0.66500, pipDecimal: 4, description: "Australian Dollar / US Dollar" },
  USD_CAD: { basePrice: 1.36800, pipDecimal: 4, description: "US Dollar / Canadian Dollar" },
  USD_CHF: { basePrice: 0.89200, pipDecimal: 4, description: "US Dollar / Swiss Franc" },
  
  // Macro Assets (Coupled indicators)
  DXY: { basePrice: 105.00, pipDecimal: 2, description: "US Dollar Index" },
  XAU_USD: { basePrice: 2330.00, pipDecimal: 2, description: "Gold / US Dollar" },
  SP500: { basePrice: 5450.00, pipDecimal: 2, description: "S&P 500 Index" },
  NASDAQ: { basePrice: 19500.00, pipDecimal: 2, description: "NASDAQ 100 Index" },
  VIX: { basePrice: 13.50, pipDecimal: 2, description: "CBOE Volatility Index" },
  US10Y: { basePrice: 4.25, pipDecimal: 2, description: "US 10-Year Bond Yield" },
  BTC_USD: { basePrice: 62000.00, pipDecimal: 2, description: "Bitcoin / US Dollar" },
};

export class SimulatedMarketDataProvider implements MarketDataProvider, MacroAssetProvider {
  // Implements MarketDataProvider
  public async getHistoricalBars(
    pair: string,
    timeframe: string,
    limit: number
  ): Promise<OhlcBarData[]> {
    return this.generateBars(pair, timeframe, limit);
  }

  // Implements MacroAssetProvider
  public async getHistoricalAssetBars(
    asset: string,
    timeframe: string,
    limit: number
  ): Promise<OhlcBarData[]> {
    return this.generateBars(asset, timeframe, limit);
  }

  // Core generator algorithm
  private generateBars(
    symbol: string,
    timeframe: string,
    limit: number
  ): Promise<OhlcBarData[]> {
    const meta = PAIR_METADATA[symbol] || { basePrice: 1.00000, pipDecimal: 4, description: "Mock Asset" };
    const pipSize = Math.pow(10, -meta.pipDecimal);
    const bars: OhlcBarData[] = [];
    const now = new Date();
    const tfMs = this.getTimeframeMs(timeframe);
    
    let currentPrice = meta.basePrice;
    
    const seriesRand = new SeededRandom(symbol + "_" + timeframe + "_series");
    
    const cyclePeriod1 = seriesRand.nextRange(150, 300);
    const cycleAmp1 = seriesRand.nextRange(50, 150) * pipSize;
    const cyclePeriod2 = seriesRand.nextRange(30, 80);
    const cycleAmp2 = seriesRand.nextRange(10, 40) * pipSize;
    
    const volBase = seriesRand.nextRange(8, 15) * pipSize;
    const volRegimePeriod = seriesRand.nextRange(100, 200);

    const tempBars: OhlcBarData[] = [];
    const startTimestamp = now.getTime() - limit * tfMs;

    for (let i = 0; i < limit; i++) {
      const barTime = new Date(startTimestamp + i * tfMs);
      const index = i;
      
      const barRand = new SeededRandom(symbol + "_" + timeframe + "_" + barTime.getTime());
      
      // MATHEMATICAL COUPLING FOR CROSS-ASSET CORRELATION
      // A shared macro cycle index ensures coupled moves across symbols
      const macroCycle1 = Math.sin(index / 80) * 0.45;
      const macroCycle2 = Math.cos(index / 30) * 0.20;
      const macroFactor = macroCycle1 + macroCycle2; // ranges from -0.65 to 0.65

      let trendPrice = meta.basePrice;
      const secularTrend = (index / limit) * seriesRand.nextRange(-40, 40) * pipSize;

      // Adjust trend prices based on the coupled macro factor
      if (symbol === "EUR_USD") {
        trendPrice = meta.basePrice - (macroFactor * 120 * pipSize) + secularTrend;
      } else if (symbol === "GBP_USD") {
        trendPrice = meta.basePrice - (macroFactor * 140 * pipSize) + secularTrend;
      } else if (symbol === "USD_JPY") {
        trendPrice = meta.basePrice + (macroFactor * 3.5) + secularTrend;
      } else if (symbol === "AUD_USD") {
        trendPrice = meta.basePrice - (macroFactor * 90 * pipSize) + secularTrend;
      } else if (symbol === "USD_CAD") {
        trendPrice = meta.basePrice + (macroFactor * 110 * pipSize) + secularTrend;
      } else if (symbol === "USD_CHF") {
        trendPrice = meta.basePrice + (macroFactor * 100 * pipSize) + secularTrend;
      } 
      // Macro assets dependency
      else if (symbol === "DXY") {
        trendPrice = meta.basePrice + (macroFactor * 2.8) + secularTrend; // Strongly aligned with macroFactor
      } else if (symbol === "XAU_USD") {
        trendPrice = meta.basePrice - (macroFactor * 65.0) + secularTrend; // Inversely correlated to DXY
      } else if (symbol === "SP500") {
        trendPrice = meta.basePrice - (macroFactor * 140.0) + secularTrend; // Inversely correlated to DXY
      } else if (symbol === "NASDAQ") {
        trendPrice = meta.basePrice - (macroFactor * 520.0) + secularTrend; // Correlated with SP500
      } else if (symbol === "VIX") {
        trendPrice = meta.basePrice + (macroFactor * 1.8) + secularTrend; // Inversely correlated to SP500
      } else if (symbol === "US10Y") {
        trendPrice = meta.basePrice + (macroFactor * 0.12) + secularTrend; // Aligned with DXY
      } else if (symbol === "BTC_USD") {
        trendPrice = meta.basePrice - (macroFactor * 2200.0) + secularTrend; // Risk-on asset, correlated to SP500
      } else {
        // Fallback for general mock assets
        trendPrice = 
          meta.basePrice + 
          Math.sin(index / cyclePeriod1) * cycleAmp1 + 
          Math.cos(index / cyclePeriod2) * cycleAmp2 +
          secularTrend;
      }

      const isVolatilitySpikeTime = this.checkMacroSpikeTime(barTime);
      const volMultiplier = isVolatilitySpikeTime ? barRand.nextRange(3, 8) : 1;
      
      const currentVolRegime = volBase * (1 + 0.5 * Math.sin(index / volRegimePeriod));
      const currentVol = currentVolRegime * volMultiplier;

      const barOpen = currentPrice;
      const change = barRand.nextNormal(0, currentVol);
      let barClose = barOpen + change;
      
      // Reversion force to follow the coupled path
      const devFromTrend = trendPrice - barClose;
      const reversionForce = devFromTrend * 0.15;
      barClose += reversionForce;
      
      const maxExtremum = Math.max(barOpen, barClose);
      const minExtremum = Math.min(barOpen, barClose);
      
      const barHigh = maxExtremum + Math.abs(barRand.nextNormal(0, currentVol * 0.6));
      const barLow = minExtremum - Math.abs(barRand.nextNormal(0, currentVol * 0.6));
      
      const baseVol = 1000 * (tfMs / (60 * 1000));
      const barVolume = Math.round(
        baseVol * barRand.nextRange(0.5, 2.0) * (1 + Math.abs(change) / (10 * pipSize) + (isVolatilitySpikeTime ? 10 : 0))
      );

      const baseSpread = meta.pipDecimal === 2 ? 2.5 : 1.5;
      const spreadMultiplier = isVolatilitySpikeTime ? barRand.nextRange(3, 6) : barRand.nextRange(0.9, 1.3);
      const barSpread = Number((baseSpread * spreadMultiplier).toFixed(1));

      const mockAtr = currentVol * 1.5 / pipSize;

      const bar: OhlcBarData = {
        timestamp: barTime,
        open: Number(barOpen.toFixed(meta.pipDecimal + 1)),
        high: Number(barHigh.toFixed(meta.pipDecimal + 1)),
        low: Number(barLow.toFixed(meta.pipDecimal + 1)),
        close: Number(barClose.toFixed(meta.pipDecimal + 1)),
        volume: barVolume,
        spread: barSpread,
        atr: Number(mockAtr.toFixed(1)),
      };

      tempBars.push(bar);
      currentPrice = barClose;
    }

    return Promise.resolve(tempBars);
  }

  // Implements tick prices
  public async getLatestTick(pair: string): Promise<TickData> {
    const meta = PAIR_METADATA[pair] || { basePrice: 1.00000, pipDecimal: 4, description: "Mock Pair" };
    const pipSize = Math.pow(10, -meta.pipDecimal);
    const now = new Date();
    
    const rand = new SeededRandom(pair + "_tick_" + now.getMinutes() + "_" + now.getSeconds());
    
    const dev = rand.nextNormal(0, 1.5 * pipSize);
    const basePrice = (await this.generateBars(pair, "M5", 2))[1]?.close || meta.basePrice;
    
    const tickPrice = basePrice + dev;
    const isVolatilitySpike = this.checkMacroSpikeTime(now);
    const baseSpread = meta.pipDecimal === 2 ? 2.5 : 1.5;
    const spreadVal = baseSpread * (isVolatilitySpike ? rand.nextRange(3.0, 5.0) : rand.nextRange(0.9, 1.3));

    return {
      timestamp: now,
      price: Number(tickPrice.toFixed(meta.pipDecimal + 1)),
      volume: Math.round(rand.nextRange(1, 20)),
      spread: Number(spreadVal.toFixed(1)),
    };
  }

  private getTimeframeMs(timeframe: string): number {
    switch (timeframe) {
      case "M5": return 5 * 60 * 1000;
      case "M15": return 15 * 60 * 1000;
      case "H1": return 60 * 60 * 1000;
      case "H4": return 4 * 60 * 60 * 1000;
      case "D1": return 24 * 60 * 60 * 1000;
      default: return 60 * 60 * 1000;
    }
  }

  private checkMacroSpikeTime(date: Date): boolean {
    const hours = date.getUTCHours();
    const day = date.getUTCDay();
    const minutes = date.getUTCMinutes();

    if (hours >= 13 && hours <= 15) {
      return true;
    }
    if (day === 3 && hours === 14 && minutes >= 0 && minutes <= 30) {
      return true;
    }
    if (day === 5 && hours === 13 && minutes >= 30 && minutes <= 45) {
      return true;
    }
    return false;
  }
}
