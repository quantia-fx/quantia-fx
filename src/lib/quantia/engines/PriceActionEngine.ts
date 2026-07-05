import { OhlcBarData, PriceActionSignals, OrderBlock, FvgZone } from "../types";

export class PriceActionEngine {
  /**
   * Analyzes Price Action setups, including structural Order Blocks (requiring BOS)
   * and ATR-filtered Fair Value Gaps (FVGs).
   */
  public static analyze(bars: OhlcBarData[]): PriceActionSignals {
    const n = bars.length;
    if (n < 25) {
      return this.emptySignals();
    }

    const latestBar = bars[n - 1];
    const pipDecimal = latestBar.close > 50 ? 2 : 4;
    const pipSize = Math.pow(10, -pipDecimal);

    const patterns: string[] = [];
    const explanations: string[] = [];

    // Helper closures
    const bodyOf = (b: OhlcBarData) => Math.abs(b.close - b.open);
    const rangeOf = (b: OhlcBarData) => b.high - b.low;
    const isBull = (b: OhlcBarData) => b.close > b.open;
    const isBear = (b: OhlcBarData) => b.close < b.open;

    // --- 1. LOCAL SWING POINTS SCANNER ---
    // We scan for local highs and lows to verify BOS/MSB
    interface Swing {
      price: number;
      index: number;
      type: "HIGH" | "LOW";
    }
    const swings: Swing[] = [];
    const lookback = 3;

    for (let i = lookback; i < n - lookback; i++) {
      const high = bars[i].high;
      const low = bars[i].low;
      let isHigh = true;
      let isLow = true;

      for (let j = 1; j <= lookback; j++) {
        if (bars[i - j].high >= high || bars[i + j].high > high) isHigh = false;
        if (bars[i - j].low <= low || bars[i + j].low < low) isLow = false;
      }

      if (isHigh) swings.push({ price: high, index: i, type: "HIGH" });
      if (isLow) swings.push({ price: low, index: i, type: "LOW" });
    }


    // --- 2. REDESIGNED ORDER BLOCKS (OB) WITH BOS/MSB ---
    const orderBlocks: OrderBlock[] = [];

    // Scan for candidates (excluding the last 8 bars to allow impulse/BOS detection)
    for (let i = 5; i < n - 8; i++) {
      const candle = bars[i];
      const atr = candle.atr;
      
      // BULLISH ORDER BLOCK CANDIDATE: Last bearish candle before bullish move
      if (isBear(candle)) {
        // Look for bullish impulse: next 1 to 4 candles move up > 2 * ATR
        let hasImpulse = false;
        let impulseEndIndex = -1;
        for (let j = 1; j <= 4; j++) {
          const move = bars[i + j].close - candle.close;
          if (move > 2.0 * atr * pipSize) {
            hasImpulse = true;
            impulseEndIndex = i + j;
            break;
          }
        }

        if (hasImpulse) {
          // Find the last swing high that occurred BEFORE the impulse
          const priorSwings = swings.filter(s => s.type === "HIGH" && s.index < i);
          const lastSwingHigh = priorSwings.length > 0 ? priorSwings[priorSwings.length - 1] : null;

          // BOS/MSB Check: A subsequent close must break above that prior swing high
          let confirmedBOS = false;
          if (lastSwingHigh) {
            for (let k = i + 1; k < n; k++) {
              if (bars[k].close > lastSwingHigh.price) {
                confirmedBOS = true;
                break;
              }
            }
          }

          if (confirmedBOS) {
            // Valid Bullish Order Block zone: candle body / range boundaries
            const topPrice = candle.high;
            const bottomPrice = candle.low;
            
            // Check subsequent mitigation and invalidation
            let status: "valid" | "mitigated" | "invalidated" | "weak" = "valid";
            
            for (let k = impulseEndIndex + 1; k < n; k++) {
              const testBar = bars[k];
              // Close below bottom boundary invalidates the block
              if (testBar.close < bottomPrice) {
                status = "invalidated";
                break;
              }
              // Touch of top boundary mitigates it
              if (testBar.low <= topPrice) {
                status = "mitigated";
              }
            }

            orderBlocks.push({
              type: "BULLISH",
              topPrice,
              bottomPrice,
              timestamp: candle.timestamp,
              status,
            });
          }
        }
      }

      // BEARISH ORDER BLOCK CANDIDATE: Last bullish candle before bearish move
      if (isBull(candle)) {
        let hasImpulse = false;
        let impulseEndIndex = -1;
        for (let j = 1; j <= 4; j++) {
          const move = candle.close - bars[i + j].close;
          if (move > 2.0 * atr * pipSize) {
            hasImpulse = true;
            impulseEndIndex = i + j;
            break;
          }
        }

        if (hasImpulse) {
          const priorSwings = swings.filter(s => s.type === "LOW" && s.index < i);
          const lastSwingLow = priorSwings.length > 0 ? priorSwings[priorSwings.length - 1] : null;

          // BOS/MSB Check: A subsequent close must break below the prior swing low
          let confirmedBOS = false;
          if (lastSwingLow) {
            for (let k = i + 1; k < n; k++) {
              if (bars[k].close < lastSwingLow.price) {
                confirmedBOS = true;
                break;
              }
            }
          }

          if (confirmedBOS) {
            const topPrice = candle.high;
            const bottomPrice = candle.low;
            
            let status: "valid" | "mitigated" | "invalidated" | "weak" = "valid";
            
            for (let k = impulseEndIndex + 1; k < n; k++) {
              const testBar = bars[k];
              if (testBar.close > topPrice) {
                status = "invalidated";
                break;
              }
              if (testBar.high >= bottomPrice) {
                status = "mitigated";
              }
            }

            orderBlocks.push({
              type: "BEARISH",
              topPrice,
              bottomPrice,
              timestamp: candle.timestamp,
              status,
            });
          }
        }
      }
    }


    // --- 3. REDESIGNED FAIR VALUE GAPS (FVG) ---
    const fvgs: FvgZone[] = [];

    for (let i = 2; i < n; i++) {
      const c1 = bars[i - 2];
      const c2 = bars[i - 1]; // expansion bar
      const c3 = bars[i];
      const atr = c2.atr;

      // Bullish FVG: Low of candle 3 is above High of candle 1
      if (isBull(c2) && c3.low > c1.high) {
        const gapSize = c3.low - c1.high;
        const gapSizePips = gapSize / pipSize;

        // Apply ATR noise filter: gap must be at least 0.2 * ATR
        if (gapSize >= 0.2 * atr * pipSize) {
          // Check subsequent bars for mitigation/filling
          let isFilled = false;
          for (let k = i + 1; k < n; k++) {
            if (bars[k].low <= c1.high) {
              isFilled = true;
              break;
            }
          }

          const distancePips = Number(((c1.high - latestBar.close) / pipSize).toFixed(1));

          fvgs.push({
            type: "BULLISH",
            topPrice: c3.low,
            bottomPrice: c1.high,
            timestamp: c2.timestamp,
            isFilled,
            gapSizePips: Number(gapSizePips.toFixed(1)),
            distancePips,
          });
        }
      }

      // Bearish FVG: High of candle 3 is below Low of candle 1
      if (isBear(c2) && c3.high < c1.low) {
        const gapSize = c1.low - c3.high;
        const gapSizePips = gapSize / pipSize;

        if (gapSize >= 0.2 * atr * pipSize) {
          let isFilled = false;
          for (let k = i + 1; k < n; k++) {
            if (bars[k].high >= c1.low) {
              isFilled = true;
              break;
            }
          }

          const distancePips = Number(((latestBar.close - c1.low) / pipSize).toFixed(1));

          fvgs.push({
            type: "BEARISH",
            topPrice: c1.low,
            bottomPrice: c3.high,
            timestamp: c2.timestamp,
            isFilled,
            gapSizePips: Number(gapSizePips.toFixed(1)),
            distancePips,
          });
        }
      }
    }


    // --- 4. CANDLESTICK PATTERN RECOGNITION (Standard) ---
    const prevBar = bars[n - 2];
    const lowerWick = latestBar.close > latestBar.open ? latestBar.open - latestBar.low : latestBar.close - latestBar.low;
    const upperWick = latestBar.close > latestBar.open ? latestBar.high - latestBar.close : latestBar.high - latestBar.open;

    // Doji
    if (rangeOf(latestBar) > 0 && bodyOf(latestBar) / rangeOf(latestBar) < 0.08) {
      patterns.push("Doji");
      explanations.push("Doji detected (Market indecision).");
    }

    // Engulfing
    if (isBear(prevBar) && isBull(latestBar) && latestBar.open <= prevBar.close && latestBar.close >= prevBar.open) {
      patterns.push("Bullish Engulfing");
      explanations.push("Bullish Engulfing pattern formed.");
    }
    if (isBull(prevBar) && isBear(latestBar) && latestBar.open >= prevBar.close && latestBar.close <= prevBar.open) {
      patterns.push("Bearish Engulfing");
      explanations.push("Bearish Engulfing pattern formed.");
    }

    // Hammer / Pin Bars
    if (rangeOf(latestBar) > 0) {
      if (lowerWick > rangeOf(latestBar) * 0.65 && upperWick < rangeOf(latestBar) * 0.12) {
        patterns.push("Pin Bar Bullish");
        explanations.push("Bullish Pin Bar / Hammer (Lower price rejection).");
      }
      if (upperWick > rangeOf(latestBar) * 0.65 && lowerWick < rangeOf(latestBar) * 0.12) {
        patterns.push("Pin Bar Bearish");
        explanations.push("Bearish Pin Bar / Shooting Star (Higher price rejection).");
      }
    }

    // Inside / Outside Bars
    if (latestBar.high < prevBar.high && latestBar.low > prevBar.low) {
      patterns.push("Inside Bar");
    }
    if (latestBar.high > prevBar.high && latestBar.low < prevBar.low) {
      patterns.push("Outside Bar");
    }


    // --- 5. LIQUIDITY POOLS (Sweep check) ---
    const recentCloses = bars.slice(n - 30).map(b => b.close);
    const highest30 = Math.max(...bars.slice(n - 30, n - 1).map(b => b.high));
    const lowest30 = Math.min(...bars.slice(n - 30, n - 1).map(b => b.low));

    const liquidityPools = [
      { type: "BUY_SIDE" as const, price: highest30, description: "Buy-side Liquidity Pool (30-bar peak)" },
      { type: "SELL_SIDE" as const, price: lowest30, description: "Sell-side Liquidity Pool (30-bar trough)" },
    ];

    // Sweep trigger checks
    const sweptSell = latestBar.low < lowest30 && latestBar.close > lowest30;
    if (sweptSell) {
      explanations.push("Liquidity Sweep: Price swept sell-side liquidity before recovering (Bullish rejection).");
    }
    const sweptBuy = latestBar.high > highest30 && latestBar.close < highest30;
    if (sweptBuy) {
      explanations.push("Liquidity Sweep: Price swept buy-side liquidity before rejecting (Bearish rejection).");
    }


    // --- 6. SUPPLY & DEMAND ZONES (Based on Active OBs) ---
    const supplyDemandZones: { type: "SUPPLY" | "DEMAND"; topPrice: number; bottomPrice: number }[] = [];
    const activeOBs = orderBlocks.filter(ob => ob.status === "valid");

    for (const ob of activeOBs) {
      if (ob.type === "BULLISH") {
        supplyDemandZones.push({ type: "DEMAND", topPrice: ob.topPrice, bottomPrice: ob.bottomPrice });
      } else {
        supplyDemandZones.push({ type: "SUPPLY", topPrice: ob.topPrice, bottomPrice: ob.bottomPrice });
      }
    }

    // Add FVG / OB audits to explanations
    const activeFVGs = fvgs.filter(f => !f.isFilled);
    if (activeFVGs.length > 0) {
      explanations.push(`Found ${activeFVGs.length} unmitigated FVGs.`);
      for (const f of activeFVGs.slice(0, 2)) {
        explanations.push(`- FVG ${f.type} (${f.gapSizePips.toFixed(1)} pips wide), distance: ${f.distancePips.toFixed(1)} pips.`);
      }
    }

    if (activeOBs.length > 0) {
      explanations.push(`Found ${activeOBs.length} active Order Blocks (BOS confirmed).`);
      for (const o of activeOBs.slice(0, 2)) {
        explanations.push(`- OB ${o.type} [${o.bottomPrice.toFixed(pipDecimal + 1)} - ${o.topPrice.toFixed(pipDecimal + 1)}]`);
      }
    }


    // --- 7. SCORING SYSTEM ---
    let score = 0;

    if (patterns.includes("Bullish Engulfing")) score += 0.35;
    if (patterns.includes("Pin Bar Bullish")) score += 0.30;
    if (patterns.includes("Bearish Engulfing")) score -= 0.35;
    if (patterns.includes("Pin Bar Bearish")) score -= 0.30;

    // Check if price is sitting inside a valid/unmitigated OB zone
    const insideDemand = activeOBs.some(o => o.type === "BULLISH" && latestBar.low <= o.topPrice && latestBar.close >= o.bottomPrice);
    if (insideDemand) {
      score += 0.65;
      explanations.push("Price resides inside active Demand OB zone. Structural long interest.");
    }

    const insideSupply = activeOBs.some(o => o.type === "BEARISH" && latestBar.high >= o.bottomPrice && latestBar.close <= o.topPrice);
    if (insideSupply) {
      score -= 0.65;
      explanations.push("Price resides inside active Supply OB zone. Structural short interest.");
    }

    // Sweeps adjustments
    if (sweptSell) score += 0.40;
    if (sweptBuy) score -= 0.40;

    // FVG pulls: an unfilled FVG below acts as support/magnet, FVG above as resistance
    const unfilledBullBelow = activeFVGs.some(f => f.type === "BULLISH" && f.topPrice <= latestBar.close);
    if (unfilledBullBelow) score += 0.15;
    
    const unfilledBearAbove = activeFVGs.some(f => f.type === "BEARISH" && f.bottomPrice >= latestBar.close);
    if (unfilledBearAbove) score -= 0.15;

    return {
      patterns,
      orderBlocks,
      fvgs,
      liquidityPools,
      supplyDemandZones,
      score: Math.max(-1.0, Math.min(1.0, score)),
      explanation: explanations,
    };
  }

  private static emptySignals(): PriceActionSignals {
    return {
      patterns: [],
      orderBlocks: [],
      fvgs: [],
      liquidityPools: [],
      supplyDemandZones: [],
      score: 0,
      explanation: ["Insufficient bars to compute Price Action models."],
    };
  }
}
