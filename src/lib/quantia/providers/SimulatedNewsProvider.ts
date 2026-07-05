import { NewsProvider, NewsArticleSummary } from "../types";

export class SimulatedNewsProvider implements NewsProvider {
  public async fetchRecentNews(pair: string, limit: number): Promise<NewsArticleSummary[]> {
    const baseCur = pair.split("_")[0];
    const quoteCur = pair.split("_")[1];
    const now = new Date();
    
    const mockFeed = [
      {
        title: `El índice del dólar ${baseCur === "USD" ? "se dispara" : "presiona a la baja"} tras comentarios restrictivos de la Reserva Federal.`,
        source: "Bloomberg",
        sentiment: baseCur === "USD" ? 0.65 : -0.65,
        impact: "HIGH" as const,
        ageMinutes: 25,
        summary: "Varios miembros votantes de la Reserva Federal señalaron la necesidad de mantener tasas elevadas si la inflación subyacente no retrocede al objetivo del 2.0%.",
        justification: "El tono hawkish de la Fed fortalece la rentabilidad de los bonos americanos y atrae flujos hacia el USD.",
      },
      {
        title: `El Banco Central Europeo evalúa recortar tasas de interés por debajo del 3.5% ante la desaceleración del crecimiento en la Eurozona.`,
        source: "Reuters",
        sentiment: baseCur === "EUR" ? -0.55 : 0.40,
        impact: "HIGH" as const,
        ageMinutes: 90,
        summary: "Datos preliminares de manufactura sugieren contracción económica en Alemania y Francia, impulsando al comité del BCE a considerar flexibilización monetaria.",
        justification: "El recorte anticipado de tasas debilita el rendimiento del Euro frente a otras divisas de mayor rendimiento.",
      },
      {
        title: `Divergencia macro: ${pair.replace("_", "/")} registra flujos defensivos por tensiones geopolíticas globales.`,
        source: "Financial Times",
        sentiment: 0.15,
        impact: "MEDIUM" as const,
        ageMinutes: 240,
        summary: "Los flujos hacia activos de refugio seguro dominan las primeras horas de la sesión londinense en medio de incertidumbre arancelaria.",
        justification: "Los flujos de refugio tienden a beneficiar al USD o al CHF dependiendo del epicentro geopolítico.",
      },
    ];

    const results: NewsArticleSummary[] = [];

    for (const item of mockFeed.slice(0, limit)) {
      const pubDate = new Date(now.getTime() - item.ageMinutes * 60 * 1000);
      const ageHrs = item.ageMinutes / 60;
      
      // Calculate decay: decays from 1.0 down to 0.1 over 24 hours
      const decayScore = Math.max(0.1, Number((1 - ageHrs / 24).toFixed(3)));
      
      results.push({
        title: item.title,
        source: item.source,
        sentiment: item.sentiment,
        impact: item.impact,
        timestamp: pubDate,
        publishedAt: pubDate,
        fetchedAt: now,
        relevance: 0.85,
        confidence: 0.90,
        decayScore,
        summary: item.summary,
        justification: item.justification,
      });
    }

    return Promise.resolve(results);
  }
}
