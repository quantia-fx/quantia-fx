import { db } from "@/lib/db";
import { CalendarSignals, MacroEventSummary } from "../types";

export class CalendarEngine {
  // Analyzes macro events relevant to a specific Forex pair
  public static async analyze(pair: string): Promise<CalendarSignals> {
    if (!db) {
      return this.emptySignals();
    }

    try {
      const now = new Date();
      const baseCur = pair.split("_")[0];
      const quoteCur = pair.split("_")[1];

      // Query database for events from 3 days ago to 2 days ahead
      const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
      const twoDaysAhead = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);

      const events = await db.macroEvent.findMany({
        where: {
          timestamp: {
            gte: threeDaysAgo,
            lte: twoDaysAhead,
          },
          country: {
            in: [baseCur, quoteCur],
          },
        },
        orderBy: {
          timestamp: "desc",
        },
      });

      if (events.length === 0) {
        return {
          score: 0,
          events: [],
          explanation: [`No relevant economic calendar events found for ${baseCur} or ${quoteCur} in the window.`],
        };
      }

      let scoreSum = 0;
      let weightSum = 0;
      const summaries: MacroEventSummary[] = [];
      const explanations: string[] = [];

      for (const ev of events) {
        const isBaseEvent = ev.country === baseCur;
        
        // Impact weighting
        let impactWeight = 0.1;
        if (ev.impact === "HIGH") impactWeight = 1.0;
        if (ev.impact === "MEDIUM") impactWeight = 0.4;

        // Decays past events weights
        const ageHrs = (now.getTime() - ev.timestamp.getTime()) / (1000 * 60 * 60);
        let timeWeight = 1.0;

        if (ageHrs > 0) {
          // Past event: decays over 3 days
          timeWeight = Math.max(0.1, 1 - ageHrs / 72);
        } else {
          // Future pending event: high relevance if it's within 6 hours
          const hrsToEvent = -ageHrs;
          if (hrsToEvent < 6) {
            timeWeight = 1.5; // Imminent event boost!
          } else {
            timeWeight = 0.5;
          }
        }

        const totalWeight = impactWeight * timeWeight;

        // Surprise factor calculation
        let surpriseScore = 0;
        if (ev.actual !== null && ev.forecast !== null) {
          // Positive surprise = actual > forecast
          // Some indicators have inverted logic (unemployment rate down is positive, etc.)
          const indLower = ev.indicator.toLowerCase();
          const isInverted = indLower.includes("unemployment") || indLower.includes("jobless") || indLower.includes("claim");
          
          const deviation = ev.actual - ev.forecast;
          const baseline = ev.forecast !== 0 ? Math.abs(ev.forecast) : 1;
          const pctDeviation = deviation / baseline;

          surpriseScore = pctDeviation > 0 ? 1 : pctDeviation < 0 ? -1 : 0;
          if (isInverted) {
            surpriseScore = -surpriseScore;
          }
        } else if (ev.actual !== null && ev.previous !== null) {
          // Fallback comparison with previous
          surpriseScore = ev.actual > ev.previous ? 0.5 : ev.actual < ev.previous ? -0.5 : 0;
        }

        // Adjust score direction:
        // Strong base economic event (surprise > 0) -> bullish for pair (+1)
        // Strong quote economic event (surprise > 0) -> bearish for pair (-1)
        let directionScore = 0;
        if (ev.actual !== null) {
          directionScore = isBaseEvent ? surpriseScore : -surpriseScore;
          scoreSum += directionScore * totalWeight;
          weightSum += totalWeight;
        } else {
          // Future pending event
          const hrsToEvent = (ev.timestamp.getTime() - now.getTime()) / (1000 * 60 * 60);
          if (ev.impact === "HIGH" && hrsToEvent < 12) {
            explanations.push(
              `WARNING: High-impact event "${ev.indicator}" (${ev.country}) is pending in ${hrsToEvent.toFixed(1)} hours. Widen stops.`
            );
          }
        }

        summaries.push({
          indicator: ev.indicator,
          country: ev.country,
          actual: ev.actual,
          forecast: ev.forecast,
          previous: ev.previous,
          impact: ev.impact as "HIGH" | "MEDIUM" | "LOW",
          deviationScore: directionScore,
          timestamp: ev.timestamp,
        });
      }

      const score = weightSum > 0 ? scoreSum / weightSum : 0;

      explanations.push(
        `Macro economic score: ${score.toFixed(2)} based on ${events.filter(e => e.actual !== null).length} releases.`
      );

      // Summarize the most recent release
      const recentRelease = events.find(e => e.actual !== null);
      if (recentRelease) {
        explanations.push(
          `Last release surprise: ${recentRelease.indicator} (${recentRelease.country}) printed ${recentRelease.actual} vs forecast ${recentRelease.forecast}.`
        );
      }

      return {
        score: Math.max(-1.0, Math.min(1.0, score)),
        events: summaries,
        explanation: explanations,
      };
    } catch (error: any) {
      console.error("Error in CalendarEngine:", error);
      return {
        score: 0,
        events: [],
        explanation: [`Error parsing macro events: ${error.message}`],
      };
    }
  }

  private static emptySignals(): CalendarSignals {
    return {
      score: 0,
      events: [],
      explanation: ["Economic calendar engine database offline."],
    };
  }
}
