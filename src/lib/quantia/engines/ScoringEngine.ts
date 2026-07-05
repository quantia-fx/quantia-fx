import { db } from "@/lib/db";
import { OhlcBarData, BlendedAnalysis } from "../types";
import { TechnicalEngine } from "./TechnicalEngine";
import { TrendEngine } from "./TrendEngine";
import { PriceActionEngine } from "./PriceActionEngine";
import { NewsEngine } from "./NewsEngine";
import { CalendarEngine } from "./CalendarEngine";
import { CorrelationEngine } from "./CorrelationEngine";
import { SentimentEngine } from "./SentimentEngine";
import { RiskEngine } from "./RiskEngine";
import { MarketIntelligenceEngine } from "./MarketIntelligenceEngine";
import { HypothesisEngine } from "./HypothesisEngine";
import { SimulatedMarketDataProvider } from "../providers/SimulatedMarketDataProvider";
import { SimulatedNewsProvider } from "../providers/SimulatedNewsProvider";
import { RealNewsProvider } from "../providers/RealNewsProvider";

export class ScoringEngine {
  // Blends all quantitative inputs into a single auditable score, coordinated by MIE & HE
  public static async analyze(
    pair: string,
    timeframe: string,
    bars: OhlcBarData[],
    latestSpread: number
  ): Promise<BlendedAnalysis> {
    const now = new Date();
    
    // 1. Fetch active model weights configuration from database
    let weights = {
      tech: 0.15,
      trend: 0.15,
      priceAction: 0.20,
      news: 0.10,
      macro: 0.15,
      sentiment: 0.15,
      correlation: 0.10,
    };
    let configVersion = "v1.0.0";

    if (db) {
      const config = await db.modelConfiguration.findFirst({
        where: { isActive: true },
      });
      if (config) {
        weights = {
          tech: config.techWeight,
          trend: config.trendWeight,
          priceAction: config.priceActionWeight,
          news: config.newsWeight,
          macro: config.macroWeight,
          sentiment: config.sentimentWeight,
          correlation: config.correlationWeight,
        };
        configVersion = config.version;
      }
    }

    const latestBar = bars[bars.length - 1];

    // 2. Execute sensory sub-engines
    const techSignals = TechnicalEngine.analyze(bars);
    const trendSignals = TrendEngine.analyze(bars);
    const priceActionSignals = PriceActionEngine.analyze(bars);
    
    // Asynchronous engines (rely on database news/calendar)
    const useRealNews = process.env.REAL_NEWS === "true";
    const newsProvider = useRealNews ? new RealNewsProvider() : new SimulatedNewsProvider();
    const newsSignals = await NewsEngine.analyze(pair, newsProvider);
    const calendarSignals = await CalendarEngine.analyze(pair);
    
    const provider = new SimulatedMarketDataProvider();
    const correlationSignals = await CorrelationEngine.analyze(pair, timeframe, bars, provider);
    const sentimentSignals = SentimentEngine.analyze(pair, newsSignals.score);

    // 3. Compute raw sensory score
    const subScores = {
      tech: techSignals.score,
      trend: trendSignals.score,
      priceAction: priceActionSignals.score,
      news: newsSignals.score,
      macro: calendarSignals.score,
      sentiment: sentimentSignals.score,
      correlation: correlationSignals.score,
    };

    const weightSum = 
      weights.tech + 
      weights.trend + 
      weights.priceAction + 
      weights.news + 
      weights.macro + 
      weights.sentiment + 
      weights.correlation;

    const weightedScoreSum = 
      (weights.tech * subScores.tech) +
      (weights.trend * subScores.trend) +
      (weights.priceAction * subScores.priceAction) +
      (weights.news * subScores.news) +
      (weights.macro * subScores.macro) +
      (weights.sentiment * subScores.sentiment) +
      (weights.correlation * subScores.correlation);

    const rawScore = weightSum > 0 ? weightedScoreSum / weightSum : 0;

    // Check if a macro event is imminent (within 6 hours)
    const isMacroImminent = calendarSignals.events.some(
      e => e.actual === null && (e.timestamp.getTime() - now.getTime()) / (1000 * 60 * 60) < 6
    );

    // 4. Run Risk Assessment
    const riskSignals = RiskEngine.analyze(
      bars,
      subScores,
      latestSpread,
      isMacroImminent
    );

    // 5. Run Market Intelligence Engine (MIE) to synthesize MarketState
    const marketState = MarketIntelligenceEngine.analyze(pair, timeframe, bars, {
      technical: techSignals,
      trend: trendSignals,
      priceAction: priceActionSignals,
      news: newsSignals,
      calendar: calendarSignals,
      correlation: correlationSignals,
      sentiment: sentimentSignals,
      risk: riskSignals
    });

    // 6. Run Hypothesis Engine (HE) to generate probabilistic alternative hypotheses
    const hypotheses = HypothesisEngine.generate(marketState);
    const dominantHypothesis = hypotheses[0];

    // 7. Calculate hypothesis directional bias score
    let hypoDirection = 0;
    if (dominantHypothesis.id === "INSTITUTIONAL_ACCUMULATION") {
      hypoDirection = 1.0;
    } else if (dominantHypothesis.id === "INSTITUTIONAL_DISTRIBUTION") {
      hypoDirection = -1.0;
    } else if (dominantHypothesis.id === "FALSE_BREAKOUT") {
      hypoDirection = trendSignals.structure === "BULLISH" ? -0.8 : 0.8;
    } else if (dominantHypothesis.id === "PROFIT_TAKING") {
      hypoDirection = trendSignals.structure === "BULLISH" ? -0.5 : 0.5;
    } else if (dominantHypothesis.id === "MACRO_SHOCK_RESPONSE") {
      hypoDirection = (calendarSignals.score + newsSignals.score) / 2;
    } // RANGE_CONSOLIDATION maps to 0

    const hypoScore = hypoDirection * dominantHypothesis.probability;

    // 7b. Dynamic Blend Weights calculation
    const blend = this.getDynamicBlendWeights(marketState, dominantHypothesis);
    const rawFinalScore = (rawScore * blend.rawSensorWeight) + (hypoScore * blend.hypothesisWeight);
    const finalScore = Math.max(-1.0, Math.min(1.0, rawFinalScore));

    // 8. Calculate Confidence Rating
    // Degraded by signal contradictions, overall risk, and reñidas/competing hypotheses
    const p1 = hypotheses[0]?.probability ?? 0;
    const p2 = hypotheses[1]?.probability ?? 0;
    const delta = p1 - p2;
    let confidencePenalty = 0;
    if (delta < 0.05) {
      confidencePenalty = 0.40; // extreme uncertainty / tight competition
    } else if (delta < 0.15) {
      confidencePenalty = 0.20;
    } else if (delta < 0.25) {
      confidencePenalty = 0.10;
    }

    let confidence = marketState.confidence - confidencePenalty;
    
    // Rule 5: Contradicciones altas o confianza de estado baja -> además reducir confianza final en un 20%
    const hasHighContradiction = marketState.contradictions.some(c => c.severity === "HIGH");
    if (hasHighContradiction || marketState.confidence < 0.45) {
      confidence = confidence * 0.8;
    }
    
    confidence = Math.max(0.05, Math.min(1.0, confidence));

    // 9. Generate Mathematical Formula breakdown string (Auditable log)
    const formulaString = `SensoryScore = [ (${weights.tech.toFixed(2)} * ${subScores.tech.toFixed(2)} Tech) + (${weights.trend.toFixed(2)} * ${subScores.trend.toFixed(2)} Trend) + (${weights.priceAction.toFixed(2)} * ${subScores.priceAction.toFixed(2)} PA) + (${weights.news.toFixed(2)} * ${subScores.news.toFixed(2)} News) + (${weights.macro.toFixed(2)} * ${subScores.macro.toFixed(2)} Macro) + (${weights.sentiment.toFixed(2)} * ${subScores.sentiment.toFixed(2)} Sent) + (${weights.correlation.toFixed(2)} * ${subScores.correlation.toFixed(2)} Corr) ] / ${weightSum.toFixed(2)} = ${rawScore.toFixed(4)}. HypoScore = ${hypoDirection.toFixed(2)} * ${dominantHypothesis.probability.toFixed(2)} (${dominantHypothesis.id}) = ${hypoScore.toFixed(4)}. RegimeWeighting = (${(blend.rawSensorWeight * 100).toFixed(0)}% Sensor / ${(blend.hypothesisWeight * 100).toFixed(0)}% Hypo) [Reason: ${blend.reason}]. BlendedScore = (${blend.rawSensorWeight.toFixed(2)} * SensoryScore) + (${blend.hypothesisWeight.toFixed(2)} * HypoScore) = ${finalScore.toFixed(4)}`;

    const explanationObj = {
      technical: techSignals.explanation,
      trend: trendSignals.explanation,
      priceAction: priceActionSignals.explanation,
      news: newsSignals.explanation,
      calendar: calendarSignals.explanation,
      correlation: correlationSignals.explanation,
      sentiment: sentimentSignals.explanation,
      risk: riskSignals.explanation,
      warnings: riskSignals.warnings,
      mathematicalBreakdown: formulaString,
      marketState,
      hypotheses
    };

    return {
      pair,
      timeframe,
      timestamp: now,
      score: Number(finalScore.toFixed(4)),
      confidence: Number(confidence.toFixed(2)),
      riskScore: Number(riskSignals.overallRisk.toFixed(2)),
      modelVersion: configVersion,
      explanation: JSON.stringify(explanationObj),
      
      techScore: subScores.tech,
      trendScore: subScores.trend,
      priceActionScore: subScores.priceAction,
      newsScore: subScores.news,
      macroScore: subScores.macro,
      sentimentScore: subScores.sentiment,
      correlationScore: subScores.correlation,
      
      weights,
      
      technicalSignals: techSignals,
      trendSignals,
      priceActionSignals,
      newsSignals,
      calendarSignals,
      correlationSignals,
      sentimentSignals,
      riskSignals,
      
      mathematicalBreakdown: formulaString,
      marketState,
      hypotheses
    };
  }

  public static getDynamicBlendWeights(
    marketState: any,
    dominantHypothesis: any
  ): {
    rawSensorWeight: number;
    hypothesisWeight: number;
    reason: string;
  } {
    // 5. Contradicciones altas o confianza crítica
    const hasHighContradiction = marketState?.contradictions?.some((c: any) => c.severity === "HIGH");
    if (hasHighContradiction || (marketState?.confidence !== undefined && marketState.confidence < 0.45)) {
      return {
        rawSensorWeight: 0.50,
        hypothesisWeight: 0.50,
        reason: "Contradicciones de alta severidad o baja confianza del estado detectadas. Ponderación neutralizada (50/50)."
      };
    }

    // 4. Macro shock
    if (dominantHypothesis?.id === "MACRO_SHOCK_RESPONSE" || marketState?.macroContext?.regime === "NEWS_DRIVEN") {
      return {
        rawSensorWeight: 0.20,
        hypothesisWeight: 0.80,
        reason: "Shock macroeconómico o régimen guiado por noticias fundamentales. Predomina el contexto fundamental (20/80)."
      };
    }

    // 3. Mercado lateral / RANGE_CONSOLIDATION
    if (
      dominantHypothesis?.id === "RANGE_CONSOLIDATION" ||
      marketState?.trend?.structure === "SIDEWAYS" ||
      marketState?.trend?.phase === "CONSOLIDATION"
    ) {
      return {
        rawSensorWeight: 0.80,
        hypothesisWeight: 0.20,
        reason: "Mercado lateral o fase de consolidación de rango. Los sensores cuantitativos de reversión dominan (80/20)."
      };
    }

    // 1. Mercado direccional fuerte
    if (
      marketState?.trend?.strength >= 0.70 &&
      (marketState?.trend?.structure === "BULLISH" || marketState?.trend?.structure === "BEARISH") &&
      marketState?.volatility?.regime !== "EXTREME"
    ) {
      return {
        rawSensorWeight: 0.30,
        hypothesisWeight: 0.70,
        reason: "Tendencia direccional lineal fuerte sin volatilidad extrema. Predomina la hipótesis direccional (30/70)."
      };
    }

    // 2. Mercado direccional moderado
    if (
      marketState?.trend?.strength >= 0.45 &&
      marketState?.trend?.strength < 0.70 &&
      (marketState?.trend?.structure === "BULLISH" || marketState?.trend?.structure === "BEARISH")
    ) {
      return {
        rawSensorWeight: 0.40,
        hypothesisWeight: 0.60,
        reason: "Tendencia direccional moderada. Ponderación estándar balanceada de tendencia (40/60)."
      };
    }

    // Fallback standard
    return {
      rawSensorWeight: 0.40,
      hypothesisWeight: 0.60,
      reason: "Régimen de mercado estándar. Mezcla balanceada por defecto (40/60)."
    };
  }
}
