import { 
  OhlcBarData, 
  TechnicalSignals, 
  TrendSignals, 
  PriceActionSignals, 
  NewsSignals, 
  CalendarSignals, 
  CorrelationSignals, 
  SentimentSignals, 
  RiskSignals, 
  MarketState,
  TrendState,
  VolatilityState,
  LiquidityState,
  MacroContextState,
  InstitutionalActivityState,
  SentimentState,
  RiskState,
  ContradictionSummary
} from "../types";

export class MarketIntelligenceEngine {
  /**
   * Synthesizes outputs from all specialized sensor engines into a cohesive MarketState object.
   */
  public static analyze(
    pair: string,
    timeframe: string,
    bars: OhlcBarData[],
    inputs: {
      technical: TechnicalSignals;
      trend: TrendSignals;
      priceAction: PriceActionSignals;
      news: NewsSignals;
      calendar: CalendarSignals;
      correlation: CorrelationSignals;
      sentiment: SentimentSignals;
      risk: RiskSignals;
    }
  ): MarketState {
    const timestamp = new Date();
    const latestBar = bars[bars.length - 1];
    const close = latestBar ? latestBar.close : 0;

    // 1. Synthesize Trend State
    const trendState = this.synthesizeTrend(bars, inputs.trend, inputs.technical);

    // 2. Synthesize Volatility State
    const volatilityState = this.synthesizeVolatility(bars, inputs.risk, inputs.technical);

    // 3. Synthesize Liquidity State
    const liquidityState = this.synthesizeLiquidity(inputs.priceAction, latestBar);

    // 4. Synthesize Macro Context State
    const macroContextState = this.synthesizeMacroContext(inputs.calendar, inputs.news);

    // 5. Synthesize Institutional Activity State
    const institutionalState = this.synthesizeInstitutionalActivity(inputs.priceAction, inputs.sentiment, bars);

    // 6. Synthesize Sentiment State
    const sentimentState = this.synthesizeSentiment(inputs.sentiment, inputs.news, inputs.correlation);

    // 7. Map Risk State
    const riskState: RiskState = {
      overallRisk: inputs.risk.overallRisk,
      spreadRank: inputs.risk.spreadRank,
      warnings: inputs.risk.warnings
    };

    // 8. Identify Inconsistencies / Contradictions
    const contradictions = this.detectContradictions(
      trendState,
      volatilityState,
      liquidityState,
      macroContextState,
      institutionalState,
      sentimentState,
      inputs
    );

    // 9. Compute Intelligence-level Confidence
    const confidence = this.calculateConfidence(inputs.risk.contradictionScore, contradictions, sentimentState, institutionalState);

    return {
      timestamp,
      pair,
      timeframe,
      trend: trendState,
      volatility: volatilityState,
      liquidity: liquidityState,
      macroContext: macroContextState,
      institutionalActivity: institutionalState,
      sentiment: sentimentState,
      risk: riskState,
      contradictions,
      confidence
    };
  }

  private static synthesizeTrend(
    bars: OhlcBarData[],
    trend: TrendSignals,
    tech: TechnicalSignals
  ): TrendState {
    const latestBar = bars[bars.length - 1];
    if (!latestBar) {
      return {
        structure: "SIDEWAYS",
        strength: 0,
        phase: "CONSOLIDATION",
        priceRelative: "MEAN_REVERTING"
      };
    }

    const close = latestBar.close;
    const ema50 = tech.ema50 || close;
    const atr = tech.atr || 0.0010;

    // Trend structure
    const structure = trend.structure;

    // Trend strength based on ADX (normalized) and Regression R2
    const adxNorm = Math.min(1.0, tech.adx / 50.0);
    const r2 = trend.channel?.r2 ?? 0;
    const strength = Number(((adxNorm * 0.4) + (r2 * 0.6)).toFixed(2));

    // Price position relative to EMA
    let priceRelative: "ABOVE_EMA" | "BELOW_EMA" | "MEAN_REVERTING" = "MEAN_REVERTING";
    const diff = Math.abs(close - ema50);
    if (diff <= 0.5 * atr) {
      priceRelative = "MEAN_REVERTING";
    } else if (close > ema50) {
      priceRelative = "ABOVE_EMA";
    } else {
      priceRelative = "BELOW_EMA";
    }

    // Trend Phase
    let phase: "ACCUMULATION" | "MARK_UP" | "DISTRIBUTION" | "MARK_DOWN" | "CONSOLIDATION" = "CONSOLIDATION";

    if (trend.isConsolidating) {
      phase = "CONSOLIDATION";
    } else if (structure === "BULLISH") {
      if (tech.adx > 25 && tech.rsi > 50 && tech.rsi < 70) {
        phase = "MARK_UP";
      } else if (tech.rsi >= 70) {
        phase = "DISTRIBUTION"; // potential exhaustion
      } else {
        phase = "ACCUMULATION";
      }
    } else if (structure === "BEARISH") {
      if (tech.adx > 25 && tech.rsi < 50 && tech.rsi > 30) {
        phase = "MARK_DOWN";
      } else if (tech.rsi <= 30) {
        phase = "ACCUMULATION"; // potential oversold accumulation
      } else {
        phase = "DISTRIBUTION";
      }
    }

    return {
      structure,
      strength,
      phase,
      priceRelative
    };
  }

  private static synthesizeVolatility(
    bars: OhlcBarData[],
    risk: RiskSignals,
    tech: TechnicalSignals
  ): VolatilityState {
    const regime = risk.volatilityRank;

    // Calculate ATR ratio comparing latest ATR with average of past 20 bars
    let atrRatio = 1.0;
    if (bars.length >= 25) {
      const pastAtrs = bars.slice(bars.length - 21, bars.length - 1).map(b => b.atr);
      const avgAtr = pastAtrs.reduce((sum, val) => sum + val, 0) / 20;
      if (avgAtr > 0) {
        atrRatio = Number((bars[bars.length - 1].atr / avgAtr).toFixed(2));
      }
    }

    // Volatility Cycle: expanding if ATR ratio > 1.15, contracting if < 0.85
    let cycle: "EXPANDING" | "CONTRACTING" = "EXPANDING";
    if (atrRatio < 0.90) {
      cycle = "CONTRACTING";
    }

    // Bollinger Band width
    const upperBB = tech.bollinger?.upper || 0;
    const lowerBB = tech.bollinger?.lower || 0;
    const middleBB = tech.bollinger?.middle || 1;
    const bollingerWidth = middleBB > 0 ? Number(((upperBB - lowerBB) / middleBB).toFixed(4)) : 0;

    return {
      regime,
      cycle,
      atrRatio,
      bollingerWidth
    };
  }

  private static synthesizeLiquidity(
    priceAction: PriceActionSignals,
    latestBar: OhlcBarData | undefined
  ): LiquidityState {
    const activeGaps = priceAction.fvgs
      .filter(f => !f.isFilled)
      .map(f => ({
        type: f.type,
        topPrice: f.topPrice,
        bottomPrice: f.bottomPrice,
        gapSizePips: f.gapSizePips
      }));

    const close = latestBar ? latestBar.close : 0;
    const pipDecimal = close > 50 ? 2 : 4;
    const pipMultiplier = Math.pow(10, pipDecimal);

    const nearestPools = priceAction.liquidityPools.map(p => ({
      type: p.type,
      price: p.price,
      distancePips: Number((Math.abs(close - p.price) * pipMultiplier).toFixed(1))
    })).sort((a, b) => a.distancePips - b.distancePips);

    // Depth: THIN if spread is abnormal, DEEP if multiple pools are near
    const depth = nearestPools.length > 5 ? "DEEP" : nearestPools.length < 2 ? "THIN" : "NORMAL";

    // Imbalance: ratio of nearest buy pools vs sell pools
    let imbalance = 0.0;
    const nearestLimit = nearestPools.slice(0, 4);
    if (nearestLimit.length > 0) {
      const buySideCount = nearestLimit.filter(p => p.type === "BUY_SIDE").length;
      imbalance = Number(((buySideCount / nearestLimit.length) * 2 - 1).toFixed(2));
    }

    return {
      depth,
      imbalance,
      nearestLiquidityPools: nearestPools,
      activeGaps
    };
  }

  private static synthesizeMacroContext(
    calendar: CalendarSignals,
    news: NewsSignals
  ): MacroContextState {
    const now = new Date();
    
    // Check if macro event is imminent (within 6 hours)
    const isImminent = calendar.events.some(
      e => e.actual === null && (e.timestamp.getTime() - now.getTime()) / (1000 * 60 * 60) < 6
    );

    const highImpactCount = calendar.events.filter(e => e.impact === "HIGH").length + news.articles.filter(a => a.impact === "HIGH").length;

    let regime: "NEWS_DRIVEN" | "CALM" | "MACRO_EVENT_IMMINENT" = "CALM";
    if (isImminent) {
      regime = "MACRO_EVENT_IMMINENT";
    } else if (news.articles.length > 3 || Math.abs(news.score) > 0.4) {
      regime = "NEWS_DRIVEN";
    }

    const impactLevel = highImpactCount > 3 ? "HIGH" : highImpactCount > 0 ? "MEDIUM" : "LOW";

    const activeDeviations = calendar.events
      .filter(e => e.actual !== null)
      .map(e => ({
        indicator: e.indicator,
        deviationScore: e.deviationScore,
        sentimentImpact: e.deviationScore * (e.impact === "HIGH" ? 1.0 : e.impact === "MEDIUM" ? 0.5 : 0.2)
      }));

    return {
      regime,
      impactLevel,
      activeDeviations
    };
  }

  private static synthesizeInstitutionalActivity(
    priceAction: PriceActionSignals,
    sentiment: SentimentSignals,
    bars: OhlcBarData[]
  ): InstitutionalActivityState {
    const cotNetSentiment = sentiment.cotInstitutionalNet;
    
    const activeOrderBlocks = priceAction.orderBlocks.map(ob => ({
      type: ob.type,
      priceLevel: ob.type === "BULLISH" ? ob.topPrice : ob.bottomPrice,
      isMitigated: ob.status === "mitigated"
    }));

    // Volume expansion check
    let isVolumeExpanding = false;
    if (bars.length >= 10) {
      const lastVol = bars[bars.length - 1].volume;
      const avgVol = bars.slice(bars.length - 10, bars.length - 1).reduce((sum, b) => sum + b.volume, 0) / 9;
      isVolumeExpanding = lastVol > 1.3 * avgVol;
    }

    let footprint: "HIGH" | "LOW" | "ACCUMULATION" | "DISTRIBUTION" = "LOW";
    if (activeOrderBlocks.length > 3 && isVolumeExpanding) {
      footprint = cotNetSentiment > 0.1 ? "ACCUMULATION" : cotNetSentiment < -0.1 ? "DISTRIBUTION" : "HIGH";
    } else if (isVolumeExpanding || Math.abs(cotNetSentiment) > 0.3) {
      footprint = "HIGH";
    }

    return {
      footprint,
      cotNetSentiment,
      activeOrderBlocks
    };
  }

  private static synthesizeSentiment(
    sentiment: SentimentSignals,
    news: NewsSignals,
    correlation: CorrelationSignals
  ): SentimentState {
    return {
      retailLongRatio: sentiment.retailLongRatio,
      newsSentimentScore: news.score,
      correlationAlignment: correlation.score
    };
  }

  private static detectContradictions(
    trend: TrendState,
    volatility: VolatilityState,
    liquidity: LiquidityState,
    macro: MacroContextState,
    inst: InstitutionalActivityState,
    sentiment: SentimentState,
    inputs: {
      technical: TechnicalSignals;
      trend: TrendSignals;
      priceAction: PriceActionSignals;
      news: NewsSignals;
      calendar: CalendarSignals;
      correlation: CorrelationSignals;
      sentiment: SentimentSignals;
      risk: RiskSignals;
    }
  ): ContradictionSummary[] {
    const contradictions: ContradictionSummary[] = [];

    // Contradiction 1: Trend vs Technicals
    if (trend.structure === "BULLISH" && inputs.technical.score < -0.3) {
      contradictions.push({
        enginesInvolved: ["TrendEngine", "TechnicalEngine"],
        description: `Divergencia estructural: Tendencia alcista pero indicadores técnicos debilitados (Score: ${inputs.technical.score}).`,
        severity: "MEDIUM"
      });
    } else if (trend.structure === "BEARISH" && inputs.technical.score > 0.3) {
      contradictions.push({
        enginesInvolved: ["TrendEngine", "TechnicalEngine"],
        description: `Divergencia estructural: Tendencia bajista pero indicadores técnicos fortalecidos (Score: ${inputs.technical.score}).`,
        severity: "MEDIUM"
      });
    }

    // Contradiction 2: Price Action vs Sentiment
    if (trend.structure === "BEARISH" && sentiment.retailLongRatio > 0.70) {
      contradictions.push({
        enginesInvolved: ["TrendEngine", "SentimentEngine"],
        description: `Público minorista acumulando compras (Long Ratio: ${(sentiment.retailLongRatio * 100).toFixed(0)}%) en contra de la tendencia bajista del mercado.`,
        severity: "HIGH"
      });
    } else if (trend.structure === "BULLISH" && sentiment.retailLongRatio < 0.30) {
      contradictions.push({
        enginesInvolved: ["TrendEngine", "SentimentEngine"],
        description: `Público minorista sobrevendido (Long Ratio: ${(sentiment.retailLongRatio * 100).toFixed(0)}%) en contra de la tendencia alcista del mercado.`,
        severity: "HIGH"
      });
    }

    // Contradiction 3: Fundamental News vs Trend
    if (trend.structure === "BULLISH" && sentiment.newsSentimentScore < -0.5) {
      contradictions.push({
        enginesInvolved: ["NewsEngine", "TrendEngine"],
        description: "Sentimiento de noticias marcadamente bajista mientras la tendencia técnica permanece alcista.",
        severity: "MEDIUM"
      });
    } else if (trend.structure === "BEARISH" && sentiment.newsSentimentScore > 0.5) {
      contradictions.push({
        enginesInvolved: ["NewsEngine", "TrendEngine"],
        description: "Sentimiento de noticias marcadamente alcista mientras la tendencia técnica permanece bajista.",
        severity: "MEDIUM"
      });
    }

    // Contradiction 4: Institutional Net Position vs Price Action Footprint
    if (inst.cotNetSentiment > 0.3 && trend.structure === "BEARISH") {
      contradictions.push({
        enginesInvolved: ["SentimentEngine (COT)", "TrendEngine"],
        description: "Institucionales netamente compradores en informes COT, pero el mercado mantiene estructura bajista (Acumulación pasiva).",
        severity: "HIGH"
      });
    } else if (inst.cotNetSentiment < -0.3 && trend.structure === "BULLISH") {
      contradictions.push({
        enginesInvolved: ["SentimentEngine (COT)", "TrendEngine"],
        description: "Institucionales netamente vendedores en informes COT, pero el mercado mantiene estructura alcista (Distribución pasiva).",
        severity: "HIGH"
      });
    }

    // Contradiction 5: High correlation asset misalignment
    if (sentiment.correlationAlignment < -0.4) {
      contradictions.push({
        enginesInvolved: ["CorrelationEngine", "TrendEngine"],
        description: "El par actual diverge de sus correlaciones macro tradicionales (Falta de confirmación intermercado).",
        severity: "LOW"
      });
    }

    return contradictions;
  }

  private static calculateConfidence(
    contradictionScore: number,
    contradictions: ContradictionSummary[],
    sentiment: SentimentState,
    inst: InstitutionalActivityState
  ): number {
    // Confidence baseline
    let confidence = 1.0;

    // Degrade based on contradiction score from Risk Engine
    confidence -= contradictionScore * 0.3;

    // Degrade based on number and severity of explicit contradictions detected
    for (const c of contradictions) {
      if (c.severity === "HIGH") {
        confidence -= 0.15;
      } else if (c.severity === "MEDIUM") {
        confidence -= 0.08;
      } else {
        confidence -= 0.03;
      }
    }

    // Degrade if retail sentiment is strongly fighting institutional COT sentiment
    const retailBias = sentiment.retailLongRatio > 0.5 ? 1.0 : -1.0;
    const instBias = inst.cotNetSentiment > 0 ? 1.0 : -1.0;
    if (retailBias !== instBias && Math.abs(inst.cotNetSentiment) > 0.2) {
      confidence -= 0.10;
    }

    return Math.max(0.10, Math.min(1.0, Number(confidence.toFixed(2))));
  }
}
