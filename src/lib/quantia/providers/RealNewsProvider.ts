import { NewsProvider, NewsArticleSummary } from "../types";

export class RealNewsProvider implements NewsProvider {
  /**
   * Fetches news summaries from Yahoo Finance RSS, Finnhub, and Alpha Vantage.
   * Degrades gracefully on failure.
   */
  public async fetchRecentNews(pair: string, limit: number): Promise<NewsArticleSummary[]> {
    const now = new Date();
    const articles: NewsArticleSummary[] = [];

    // Source 1: Yahoo Finance Forex RSS Feed (Always try)
    try {
      const rssUrl = "https://finance.yahoo.com/rss/forex";
      const res = await fetch(rssUrl, { next: { revalidate: 600 } }); // cache for 10 minutes
      if (res.ok) {
        const xmlText = await res.text();
        const rssArticles = this.parseRssXml(xmlText, pair);
        articles.push(...rssArticles);
      }
    } catch (err) {
      console.error("RealNewsProvider: Error fetching Yahoo RSS:", err);
      // Fail silently and try next sources
    }

    // Source 2: Finnhub API (Optional, if key exists)
    if (process.env.FINNHUB_API_KEY) {
      try {
        const apiKey = process.env.FINNHUB_API_KEY;
        const finnhubUrl = `https://finnhub.io/api/v1/news?category=forex&token=${apiKey}`;
        const res = await fetch(finnhubUrl, { next: { revalidate: 900 } }); // 15 mins cache
        if (res.ok) {
          const data = await res.json();
          const finnhubArticles = this.parseFinnhubJson(data, pair);
          articles.push(...finnhubArticles);
        }
      } catch (err) {
        console.error("RealNewsProvider: Error fetching Finnhub API:", err);
      }
    }

    // Source 3: Alpha Vantage News Sentiment API (Optional, if key exists)
    if (process.env.ALPHAVANTAGE_API_KEY) {
      try {
        const apiKey = process.env.ALPHAVANTAGE_API_KEY;
        const avUrl = `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=forex&apikey=${apiKey}`;
        const res = await fetch(avUrl, { next: { revalidate: 1800 } }); // 30 mins cache
        if (res.ok) {
          const data = await res.json();
          const avArticles = this.parseAlphaVantageJson(data, pair);
          articles.push(...avArticles);
        }
      } catch (err) {
        console.error("RealNewsProvider: Error fetching AlphaVantage API:", err);
      }
    }

    // Sort chronologically and apply limits
    const sorted = articles
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
      .slice(0, limit);

    // Re-evaluate decayScores against the exact fetch time (now)
    for (const art of sorted) {
      const ageHrs = (now.getTime() - art.publishedAt.getTime()) / (1000 * 60 * 60);
      art.fetchedAt = now;
      art.decayScore = Math.max(0.1, Number((1 - ageHrs / 24).toFixed(3)));
    }

    return sorted;
  }

  // Parses RSS XML string using robust regular expressions (prevents heavy dependency requirements)
  private parseRssXml(xml: string, pair: string): NewsArticleSummary[] {
    const articles: NewsArticleSummary[] = [];
    const items = xml.match(/<item>([\s\S]*?)<\/item>/g) || [];
    const now = new Date();

    const baseCur = pair.split("_")[0];
    const quoteCur = pair.split("_")[1];

    for (const item of items) {
      const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "";
      const pubDateStr = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || "";
      const description = item.match(/<description>([\s\S]*?)<\/description>/)?.[1] || "";
      
      const pubDate = pubDateStr ? new Date(pubDateStr) : now;
      const ageHrs = (now.getTime() - pubDate.getTime()) / (1000 * 60 * 60);

      // Only check recent news (less than 24 hours)
      if (ageHrs > 24) continue;

      // Extract sentiment heuristically based on keywords
      const titleLower = title.toLowerCase() + " " + description.toLowerCase();
      let sentiment = 0.0;
      
      if (titleLower.includes("rise") || titleLower.includes("hike") || titleLower.includes("hawkish") || titleLower.includes("rally") || titleLower.includes("strong")) {
        sentiment = 0.4;
      } else if (titleLower.includes("cut") || titleLower.includes("fall") || titleLower.includes("dovish") || titleLower.includes("drop") || titleLower.includes("weak")) {
        sentiment = -0.4;
      }

      // Filter relevance (must mention base/quote currencies or Forex)
      const mentionsBase = titleLower.includes(baseCur.toLowerCase());
      const mentionsQuote = titleLower.includes(quoteCur.toLowerCase());
      if (!mentionsBase && !mentionsQuote && !titleLower.includes("forex")) continue;

      const relevance = mentionsBase && mentionsQuote ? 0.95 : (mentionsBase || mentionsQuote ? 0.70 : 0.40);
      const confidence = 0.80; // Default RSS confidence rank

      articles.push({
        title: this.cleanHtml(title),
        source: "Yahoo Finance",
        sentiment,
        impact: relevance > 0.8 ? "HIGH" : "MEDIUM",
        timestamp: pubDate,
        publishedAt: pubDate,
        fetchedAt: now,
        relevance,
        confidence,
        decayScore: Math.max(0.1, Number((1 - ageHrs / 24).toFixed(3))),
        summary: this.cleanHtml(description).slice(0, 150) + "...",
        justification: "Clasificación heurística de palabras clave RSS para el feed.",
      });
    }

    return articles;
  }

  // Parses Finnhub JSON response format
  private parseFinnhubJson(data: any[], pair: string): NewsArticleSummary[] {
    const articles: NewsArticleSummary[] = [];
    if (!Array.isArray(data)) return [];
    
    const now = new Date();
    const baseCur = pair.split("_")[0].toLowerCase();
    const quoteCur = pair.split("_")[1].toLowerCase();

    for (const item of data) {
      const headline = item.headline || "";
      const summary = item.summary || "";
      const source = item.source || "Finnhub";
      const timestampSec = item.datetime || 0;
      
      const pubDate = new Date(timestampSec * 1000);
      const ageHrs = (now.getTime() - pubDate.getTime()) / (1000 * 60 * 60);
      if (ageHrs > 24) continue;

      const textLower = (headline + " " + summary).toLowerCase();
      if (!textLower.includes(baseCur) && !textLower.includes(quoteCur)) continue;

      let sentiment = 0.0;
      if (textLower.includes("bullish") || textLower.includes("strengthen") || textLower.includes("higher")) {
        sentiment = 0.5;
      } else if (textLower.includes("bearish") || textLower.includes("weaken") || textLower.includes("lower")) {
        sentiment = -0.5;
      }

      const relevance = textLower.includes(baseCur) && textLower.includes(quoteCur) ? 0.90 : 0.65;

      articles.push({
        title: headline,
        source,
        sentiment,
        impact: relevance > 0.8 ? "HIGH" : "MEDIUM",
        timestamp: pubDate,
        publishedAt: pubDate,
        fetchedAt: now,
        relevance,
        confidence: 0.85,
        decayScore: Math.max(0.1, Number((1 - ageHrs / 24).toFixed(3))),
        summary: summary.slice(0, 150) + "...",
        justification: "Clasificación heurística Finnhub basada en palabras de fuerza.",
      });
    }

    return articles;
  }

  // Parses Alpha Vantage JSON response format (already contains sentiment score!)
  private parseAlphaVantageJson(data: any, pair: string): NewsArticleSummary[] {
    const articles: NewsArticleSummary[] = [];
    const feed = data.feed || [];
    const now = new Date();
    
    const baseCur = pair.split("_")[0];
    const quoteCur = pair.split("_")[1];

    for (const item of feed) {
      const title = item.title || "";
      const summary = item.summary || "";
      const source = item.source || "AlphaVantage";
      const timeStr = item.time_published || ""; // e.g. "20260704T120000"
      
      // Parse AV custom date string
      let pubDate = now;
      if (timeStr.length >= 15) {
        const year = parseInt(timeStr.slice(0, 4));
        const month = parseInt(timeStr.slice(4, 6)) - 1;
        const day = parseInt(timeStr.slice(6, 8));
        const hour = parseInt(timeStr.slice(9, 11));
        const min = parseInt(timeStr.slice(11, 13));
        const sec = parseInt(timeStr.slice(13, 15));
        pubDate = new Date(Date.UTC(year, month, day, hour, min, sec));
      }

      const ageHrs = (now.getTime() - pubDate.getTime()) / (1000 * 60 * 60);
      if (ageHrs > 24) continue;

      // AlphaVantage provides raw sentiment: e.g. -0.35 to 0.35
      const avSentiment = parseFloat(item.overall_sentiment_score || "0.0");
      // Scale AV score [-0.35, 0.35] to our standard [-1.0, 1.0]
      const sentiment = Math.max(-1.0, Math.min(1.0, avSentiment / 0.35));

      // Check tickers for relevance
      const tickerList = item.ticker_sentiment || [];
      const mentionsBase = tickerList.some((t: any) => t.ticker === `FOREX:${baseCur}`);
      const mentionsQuote = tickerList.some((t: any) => t.ticker === `FOREX:${quoteCur}`);

      if (!mentionsBase && !mentionsQuote) continue;

      const relevance = mentionsBase && mentionsQuote ? 0.95 : 0.70;

      articles.push({
        title,
        source,
        sentiment,
        impact: relevance > 0.8 ? "HIGH" : "MEDIUM",
        timestamp: pubDate,
        publishedAt: pubDate,
        fetchedAt: now,
        relevance,
        confidence: 0.90, // High API confidence ranking
        decayScore: Math.max(0.1, Number((1 - ageHrs / 24).toFixed(3))),
        summary: summary.slice(0, 150) + "...",
        justification: `AlphaVantage API Sentiment Score: ${avSentiment}`,
      });
    }

    return articles;
  }

  private cleanHtml(str: string): string {
    return str.replace(/<[^>]*>?/gm, "").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim();
  }
}
