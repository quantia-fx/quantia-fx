import { SentimentSignals } from "../types";

export class SentimentEngine {
  // Calculates retail and institutional sentiment signals
  public static analyze(
    pair: string,
    newsScore: number
  ): SentimentSignals {
    const explanations: string[] = [];
    
    // Simulate retail SSI (Speculative Sentiment Index) and COT institutional net positions
    // In a real system, these would be retrieved from broker APIs (SSI) and CFTC scrape reports (COT)
    // We use time-based functions so that sentiment swings slowly over days/weeks
    const timeDays = Date.now() / (1000 * 60 * 60 * 24);
    
    // Retail Long Ratio (percentage of retail traders who are long on this pair)
    // EUR_USD oscillates between 35% and 65%
    const seedMap: Record<string, number> = {
      EUR_USD: 0,
      GBP_USD: 1,
      USD_JPY: 2,
      AUD_USD: 3,
      USD_CAD: 4,
      USD_CHF: 5,
    };
    const seed = seedMap[pair] || 0;
    
    const retailLongRatio = 0.5 + 0.15 * Math.sin(timeDays * 0.3 + seed);
    const retailShortRatio = 1 - retailLongRatio;

    // Speculative Sentiment Index (SSI) is a contrarian indicator:
    // If retail is heavily LONG, we expect institutions to drive price DOWN to take liquidity.
    // Contrarian Retail Score = (Shorts - Longs) -> positive when net short (bullish), negative when net long (bearish)
    const retailContrarianScore = retailShortRatio - retailLongRatio; // [-0.3, 0.3] typically, scaled here to [-1, 1]
    const scaledRetailScore = retailContrarianScore / 0.3; // scale up to [-1.0, 1.0]

    // Commitment of Traders (COT) net positions (Institutional positioning)
    // Bullish when institutions are net long, bearish when net short
    const cotNetContracts = Math.round(15000 + 25000 * Math.sin(timeDays * 0.08 - seed * 2));
    const maxCotContracts = 50000;
    const cotScore = Math.max(-1.0, Math.min(1.0, cotNetContracts / maxCotContracts));

    // Blended Sentiment calculation:
    // 40% Retail Contrarian + 40% Institutional COT + 20% News Sentiment
    const blendedScore = 
      0.4 * scaledRetailScore + 
      0.4 * cotScore + 
      0.2 * newsScore;

    explanations.push(
      `Blended sentiment score: ${blendedScore.toFixed(2)} (Blending retail, COT, and news).`
    );

    // Explanations for Retail contrarian positioning
    const retailLongPct = (retailLongRatio * 100).toFixed(1);
    const retailShortPct = (retailShortRatio * 100).toFixed(1);
    if (retailLongRatio > 0.58) {
      explanations.push(
        `Speculative Retail Sentiment is heavily LONG at ${retailLongPct}% (Contrarian BEARISH bias).`
      );
    } else if (retailLongRatio < 0.42) {
      explanations.push(
        `Speculative Retail Sentiment is heavily SHORT at ${retailShortPct}% (Contrarian BULLISH bias).`
      );
    } else {
      explanations.push(
        `Retail Sentiment is balanced (Longs: ${retailLongPct}%, Shorts: ${retailShortPct}%).`
      );
    }

    // Explanations for COT positioning
    const positionType = cotNetContracts >= 0 ? "NET LONG" : "NET SHORT";
    explanations.push(
      `CFTC COT Report: Large Speculators are ${positionType} by ${Math.abs(cotNetContracts).toLocaleString()} contracts.`
    );

    return {
      score: Math.max(-1.0, Math.min(1.0, blendedScore)),
      retailLongRatio,
      cotInstitutionalNet: cotNetContracts,
      explanation: explanations,
    };
  }
}
