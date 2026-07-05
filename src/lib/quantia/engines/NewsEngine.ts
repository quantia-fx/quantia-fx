import { NewsSignals, NewsProvider, NewsArticleSummary } from "../types";
import { SimulatedNewsProvider } from "../providers/SimulatedNewsProvider";

export class NewsEngine {
  /**
   * Analyzes news sentiment using a replaceable NewsProvider.
   * Handles temporal decay, source confidence, relevance, and contradictions.
   */
  public static async analyze(
    pair: string,
    provider: NewsProvider = new SimulatedNewsProvider()
  ): Promise<NewsSignals> {
    try {
      const articles = await provider.fetchRecentNews(pair, 8);

      if (articles.length === 0) {
        return {
          score: 0,
          articles: [],
          explanation: [`No relevant news articles fetched for ${pair.replace("_", "/")} in the active window.`],
        };
      }

      let scoreSum = 0;
      let weightSum = 0;
      const explanations: string[] = [];

      // Counters for contradiction detection
      let bullCount = 0;
      let bearCount = 0;

      for (const art of articles) {
        // Calculate the aggregate weight of this article
        const totalWeight = art.relevance * art.confidence * art.decayScore;

        scoreSum += art.sentiment * totalWeight;
        weightSum += totalWeight;

        // Categorize for contradiction check
        if (art.sentiment > 0.2) bullCount++;
        if (art.sentiment < -0.2) bearCount++;
      }

      let baseScore = weightSum > 0 ? scoreSum / weightSum : 0;
      let score = baseScore;

      // Handle contradictory news (Dampening factor)
      let contradictionFactor = 1.0;
      const totalOpposed = bullCount + bearCount;

      if (bullCount > 0 && bearCount > 0 && totalOpposed > 0) {
        // If they are exactly equal (e.g. 2 bullish, 2 bearish), contradictionFactor is 0 (fully neutralizes the score)
        // If 4 bullish and 1 bearish, factor is (4 - 1)/5 = 0.60
        contradictionFactor = Math.abs(bullCount - bearCount) / totalOpposed;
        score = baseScore * contradictionFactor;
        
        explanations.push(
          `WARNING: Fundamental divergence detected. News sentiment is highly conflicted (Bullish: ${bullCount}, Bearish: ${bearCount}). Sentiment score dampened by ${(
            (1 - contradictionFactor) *
            100
          ).toFixed(0)}%.`
        );
      }

      explanations.push(
        `Blended news score: ${score.toFixed(2)} based on ${articles.length} articles (Base: ${baseScore.toFixed(
          2
        )}, Contradiction factor: ${contradictionFactor.toFixed(2)}).`
      );

      // Log details of the primary news catalyst
      const primary = articles[0];
      explanations.push(
        `Primary Catalyst: "${primary.title}" (${primary.source}) - Sent: ${primary.sentiment.toFixed(
          2
        )}, Relevance: ${primary.relevance.toFixed(2)}, Decay: ${primary.decayScore.toFixed(2)}`
      );

      return {
        score: Math.max(-1.0, Math.min(1.0, score)),
        articles,
        explanation: explanations,
      };
    } catch (err: any) {
      console.error("Error in NewsEngine.analyze:", err);
      return {
        score: 0,
        articles: [],
        explanation: [`News engine encountered runtime error: ${err.message}`],
      };
    }
  }
}
