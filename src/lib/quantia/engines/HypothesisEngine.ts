import { MarketState, MarketHypothesis, EvidenceItem, InvalidationCondition } from "../types";

export class HypothesisEngine {
  /**
   * Evaluates all standard hypotheses based on the MarketState and returns them ordered by probability.
   * Ensures that multiple hypotheses are always returned.
   */
  public static generate(state: MarketState): MarketHypothesis[] {
    const list: MarketHypothesis[] = [];

    // Evaluate each candidate hypothesis
    list.push(this.evaluateAccumulation(state));
    list.push(this.evaluateDistribution(state));
    list.push(this.evaluateFalseBreakout(state));
    list.push(this.evaluateProfitTaking(state));
    list.push(this.evaluateMacroResponse(state));
    list.push(this.evaluateRangeConsolidation(state));

    // Normalize probabilities so they sum exactly to 1.0
    const rawSum = list.reduce((sum, h) => sum + h.probability, 0);
    if (rawSum > 0) {
      for (const h of list) {
        h.probability = Number((h.probability / rawSum).toFixed(2));
      }
    } else {
      // Fallback equal weight
      const len = list.length;
      for (const h of list) {
        h.probability = Number((1.0 / len).toFixed(2));
      }
    }

    // Re-adjust any rounding drift to sum exactly to 1.0 on the highest probability hypothesis
    const sorted = [...list].sort((a, b) => b.probability - a.probability);
    const sum = sorted.reduce((s, h) => s + h.probability, 0);
    if (sum !== 1.0 && sorted.length > 0) {
      sorted[0].probability = Number((sorted[0].probability + (1.0 - sum)).toFixed(2));
    }

    return sorted;
  }

  private static evaluateAccumulation(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.10; // Baseline probability score

    // Check Trend
    factorsUsed.push("TrendStructure", "TrendPhase");
    if (state.trend.structure === "BULLISH") {
      score += 0.20;
      evidenceFor.push({
        factor: "Estructura Alcista",
        sourceEngine: "TrendEngine",
        description: "El mercado se encuentra en una tendencia alcista primaria.",
        weight: 0.20
      });
    } else if (state.trend.structure === "BEARISH") {
      score -= 0.15;
      evidenceAgainst.push({
        factor: "Estructura Bajista",
        sourceEngine: "TrendEngine",
        description: "La estructura de mercado es contraria (Bajista).",
        weight: 0.15
      });
    }

    if (state.trend.phase === "ACCUMULATION") {
      score += 0.15;
      evidenceFor.push({
        factor: "Fase de Acumulación",
        sourceEngine: "TrendEngine",
        description: "El análisis de tendencia clasifica el estado actual en fase de acumulación.",
        weight: 0.15
      });
    }

    // Check COT Net Sentiment
    factorsUsed.push("COTNetSentiment");
    if (state.institutionalActivity.cotNetSentiment > 0.15) {
      const w = Math.min(0.30, state.institutionalActivity.cotNetSentiment * 0.5);
      score += w;
      evidenceFor.push({
        factor: "Informe COT Comprador",
        sourceEngine: "SentimentEngine",
        description: `Posicionamiento neto institucional comprador (+${(state.institutionalActivity.cotNetSentiment * 100).toFixed(0)}%).`,
        weight: w
      });
    } else if (state.institutionalActivity.cotNetSentiment < -0.15) {
      score -= 0.20;
      evidenceAgainst.push({
        factor: "Informe COT Vendedor",
        sourceEngine: "SentimentEngine",
        description: `Posicionamiento neto institucional vendedor (${(state.institutionalActivity.cotNetSentiment * 100).toFixed(0)}%).`,
        weight: 0.20
      });
    }

    // Check Order Blocks
    factorsUsed.push("ActiveOrderBlocks");
    const bullOBs = state.institutionalActivity.activeOrderBlocks.filter(ob => ob.type === "BULLISH");
    if (bullOBs.length > 0) {
      score += 0.15;
      evidenceFor.push({
        factor: "Bloques de Ordenes Alcistas",
        sourceEngine: "PriceActionEngine",
        description: `Se detectan ${bullOBs.length} bloques de órdenes alcistas activos.`,
        weight: 0.15
      });
    }

    // Check Volume / Footprint
    factorsUsed.push("InstitutionalFootprint");
    if (state.institutionalActivity.footprint === "ACCUMULATION") {
      score += 0.20;
      evidenceFor.push({
        factor: "Huella Institucional",
        sourceEngine: "MarketIntelligenceEngine",
        description: "Volumen alto y bloques alcistas sugieren acumulación institucional activa.",
        weight: 0.20
      });
    }

    // Check Retail sentiment
    factorsUsed.push("RetailLongRatio");
    if (state.sentiment.retailLongRatio < 0.40) {
      score += 0.15;
      evidenceFor.push({
        factor: "Minoristas Vendedores",
        sourceEngine: "SentimentEngine",
        description: "El público minorista está netamente vendido, actuando como contraparte ideal.",
        weight: 0.15
      });
    } else if (state.sentiment.retailLongRatio > 0.60) {
      score -= 0.15;
      evidenceAgainst.push({
        factor: "Minoristas Compradores",
        sourceEngine: "SentimentEngine",
        description: "El público minorista ya está comprado, limitando el combustible para el movimiento alcista.",
        weight: 0.15
      });
    }

    // Invalidation conditions
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "PRICE",
        condition: "BELOW",
        value: bullOBs.length > 0 ? bullOBs[0].priceLevel : "supportLevel",
        description: "Cierre de vela H1 por debajo de la zona de demanda de soporte clave."
      },
      {
        parameter: "MACRO_RELEASE",
        condition: "RELEASES",
        value: "USD_NFP_or_CPI",
        description: "Lanzamiento macroeconómico imprevisto con fuerte sorpresa negativa para la divisa base."
      }
    ];

    return {
      id: "INSTITUTIONAL_ACCUMULATION",
      title: "Acumulación Institucional",
      description: "El dinero institucional está acumulando posiciones largas discretamente aprovechando la liquidez minorista vendedora.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }

  private static evaluateDistribution(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.10;

    // Check Trend
    factorsUsed.push("TrendStructure", "TrendPhase");
    if (state.trend.structure === "BEARISH") {
      score += 0.20;
      evidenceFor.push({
        factor: "Estructura Bajista",
        sourceEngine: "TrendEngine",
        description: "El mercado se encuentra en una tendencia bajista primaria.",
        weight: 0.20
      });
    } else if (state.trend.structure === "BULLISH") {
      score -= 0.15;
      evidenceAgainst.push({
        factor: "Estructura Alcista",
        sourceEngine: "TrendEngine",
        description: "La estructura de mercado es contraria (Alcista).",
        weight: 0.15
      });
    }

    if (state.trend.phase === "DISTRIBUTION") {
      score += 0.15;
      evidenceFor.push({
        factor: "Fase de Distribución",
        sourceEngine: "TrendEngine",
        description: "El análisis de tendencia clasifica el estado actual en fase de distribución.",
        weight: 0.15
      });
    }

    // Check COT Net Sentiment
    factorsUsed.push("COTNetSentiment");
    if (state.institutionalActivity.cotNetSentiment < -0.15) {
      const w = Math.min(0.30, Math.abs(state.institutionalActivity.cotNetSentiment) * 0.5);
      score += w;
      evidenceFor.push({
        factor: "Informe COT Vendedor",
        sourceEngine: "SentimentEngine",
        description: `Posicionamiento neto institucional vendedor (${(state.institutionalActivity.cotNetSentiment * 100).toFixed(0)}%).`,
        weight: w
      });
    } else if (state.institutionalActivity.cotNetSentiment > 0.15) {
      score -= 0.20;
      evidenceAgainst.push({
        factor: "Informe COT Comprador",
        sourceEngine: "SentimentEngine",
        description: `Posicionamiento neto institucional comprador (+${(state.institutionalActivity.cotNetSentiment * 100).toFixed(0)}%).`,
        weight: 0.20
      });
    }

    // Check Order Blocks
    factorsUsed.push("ActiveOrderBlocks");
    const bearOBs = state.institutionalActivity.activeOrderBlocks.filter(ob => ob.type === "BEARISH");
    if (bearOBs.length > 0) {
      score += 0.15;
      evidenceFor.push({
        factor: "Bloques de Ordenes Bajistas",
        sourceEngine: "PriceActionEngine",
        description: `Se detectan ${bearOBs.length} bloques de órdenes bajistas activos.`,
        weight: 0.15
      });
    }

    // Check Volume / Footprint
    factorsUsed.push("InstitutionalFootprint");
    if (state.institutionalActivity.footprint === "DISTRIBUTION") {
      score += 0.20;
      evidenceFor.push({
        factor: "Huella Institucional",
        sourceEngine: "MarketIntelligenceEngine",
        description: "Volumen alto y bloques bajistas sugieren distribución institucional activa.",
        weight: 0.20
      });
    }

    // Check Retail sentiment
    factorsUsed.push("RetailLongRatio");
    if (state.sentiment.retailLongRatio > 0.60) {
      score += 0.15;
      evidenceFor.push({
        factor: "Minoristas Compradores",
        sourceEngine: "SentimentEngine",
        description: "El público minorista está netamente comprado, facilitando la liquidez para que las instituciones vendan.",
        weight: 0.15
      });
    } else if (state.sentiment.retailLongRatio < 0.40) {
      score -= 0.15;
      evidenceAgainst.push({
        factor: "Minoristas Vendedores",
        sourceEngine: "SentimentEngine",
        description: "El público minorista está vendiendo, limitando la contraparte para ventas institucionales.",
        weight: 0.15
      });
    }

    // Invalidation conditions
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "PRICE",
        condition: "ABOVE",
        value: bearOBs.length > 0 ? bearOBs[0].priceLevel : "resistanceLevel",
        description: "Cierre de vela H1 por encima del bloque de órdenes bajista clave."
      },
      {
        parameter: "MACRO_RELEASE",
        condition: "RELEASES",
        value: "FED_Rate_Decision",
        description: "Decisión de tasas con sorpresas marcadamente hawkish de la divisa base."
      }
    ];

    return {
      id: "INSTITUTIONAL_DISTRIBUTION",
      title: "Distribución Institucional",
      description: "El dinero inteligente está distribuyendo y vendiendo posiciones discretamente usando a los minoristas compradores como contraparte.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }

  private static evaluateFalseBreakout(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.10;

    // Check Trend breakouts
    factorsUsed.push("TrendBreakout", "TrendR2");
    // Volatility regime
    factorsUsed.push("VolatilityRegime", "VolatilityCycle");

    // We can query if there's any contradiction indicating divergence on breakout
    const trendContradiction = state.contradictions.some(c => c.enginesInvolved.includes("TrendEngine") && c.enginesInvolved.includes("TechnicalEngine"));

    if (state.trend.phase === "CONSOLIDATION" && state.volatility.cycle === "CONTRACTING") {
      score -= 0.10;
      evidenceAgainst.push({
        factor: "Consolidación de Rango",
        sourceEngine: "TrendEngine",
        description: "El mercado está comprimiéndose en rango; no hay ruptura activa para falsificar.",
        weight: 0.10
      });
    }

    if (state.trend.structure !== "SIDEWAYS" && state.trend.strength > 0.70) {
      score -= 0.20;
      evidenceAgainst.push({
        factor: "Tendencia Lineal Fuerte",
        sourceEngine: "TrendEngine",
        description: `Tendencia direccional muy fuerte (R2/Fuerza: ${state.trend.strength}), lo que baja la probabilidad de ruptura falsa.`,
        weight: 0.20
      });
    } else {
      score += 0.15;
      evidenceFor.push({
        factor: "Tendencia Débil o Lateral",
        sourceEngine: "TrendEngine",
        description: "Falta de linealidad direccional fuerte facilita el agotamiento de rupturas.",
        weight: 0.15
      });
    }

    if (trendContradiction) {
      score += 0.25;
      evidenceFor.push({
        factor: "Divergencia Técnica de Ruptura",
        sourceEngine: "MarketIntelligenceEngine",
        description: "Existe una contradicción explícita entre la estructura de la tendencia y los osciladores de impulso técnico.",
        weight: 0.25
      });
    }

    // If correlation is misaligned during trend movement
    factorsUsed.push("CorrelationAlignment");
    if (state.sentiment.correlationAlignment < -0.3) {
      score += 0.20;
      evidenceFor.push({
        factor: "Desalineación de Correlación",
        sourceEngine: "CorrelationEngine",
        description: `El movimiento del precio no está respaldado por sus activos correlacionados tradicionales (Coef: ${state.sentiment.correlationAlignment}).`,
        weight: 0.20
      });
    }

    // Invalidation condition
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "PRICE",
        condition: "ABOVE", // or BELOW depending on direction
        value: "breakoutBound",
        description: "Expansión del precio con volumen institucional que confirma la continuidad de la ruptura."
      }
    ];

    return {
      id: "FALSE_BREAKOUT",
      title: "Falsa Ruptura / Trampa",
      description: "El movimiento fuera de los niveles de soporte/resistencia carece de volumen de confirmación y está impulsado por captación de stops minoristas.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }

  private static evaluateProfitTaking(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.15;

    factorsUsed.push("TrendPhase", "PriceRelative", "RetailLongRatio");

    if (state.trend.phase === "DISTRIBUTION" && state.trend.structure === "BULLISH") {
      score += 0.30;
      evidenceFor.push({
        factor: "Fase de Distribución Alcista",
        sourceEngine: "TrendEngine",
        description: "Tendencia alcista extendida en fase de distribución, propensa a tomas de ganancias.",
        weight: 0.30
      });
    } else if (state.trend.phase === "ACCUMULATION" && state.trend.structure === "BEARISH") {
      score += 0.30;
      evidenceFor.push({
        factor: "Fase de Acumulación Bajista",
        sourceEngine: "TrendEngine",
        description: "Tendencia bajista extendida en fase de acumulación técnica, propensa a cobertura de cortos.",
        weight: 0.30
      });
    }

    if (state.trend.priceRelative === "MEAN_REVERTING") {
      score += 0.15;
      evidenceFor.push({
        factor: "Retorno a la Media",
        sourceEngine: "TrendEngine",
        description: "El precio ya está convergiendo hacia su EMA50 en el gráfico.",
        weight: 0.15
      });
    }

    // Invalidation condition
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "PRICE",
        condition: "ABOVE",
        value: "recentSwingHigh",
        description: "El precio sobrepasa los máximos recientes, confirmando la extensión y fortaleza de la tendencia."
      }
    ];

    return {
      id: "PROFIT_TAKING",
      title: "Toma de Utilidades / Retroceso",
      description: "Movimiento de consolidación y reversión a la media provocado por el cierre de posiciones ganadoras tras una tendencia extendida.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }

  private static evaluateMacroResponse(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.05;

    factorsUsed.push("MacroRegime", "MacroImpactLevel", "ActiveDeviations");

    if (state.macroContext.regime === "NEWS_DRIVEN" || state.macroContext.regime === "MACRO_EVENT_IMMINENT") {
      score += 0.35;
      evidenceFor.push({
        factor: "Régimen Fundamental Activo",
        sourceEngine: "CalendarEngine",
        description: "El mercado se encuentra bajo la influencia directa de eventos macroeconómicos o noticias recientes.",
        weight: 0.35
      });
    }

    if (state.macroContext.impactLevel === "HIGH") {
      score += 0.20;
      evidenceFor.push({
        factor: "Impacto Alto de Calendario",
        sourceEngine: "CalendarEngine",
        description: "Existen múltiples indicadores macroeconómicos de alto impacto reportando desviaciones.",
        weight: 0.20
      });
    }

    if (state.macroContext.activeDeviations.length > 0) {
      const maxDev = Math.max(...state.macroContext.activeDeviations.map(d => Math.abs(d.deviationScore)));
      if (maxDev > 1.5) {
        score += 0.20;
        evidenceFor.push({
          factor: "Fuerte Desviación Económica",
          sourceEngine: "CalendarEngine",
          description: `Desviación severa detectada en indicadores económicos (Máx Dev: ${maxDev.toFixed(2)}σ).`,
          weight: 0.20
        });
      }
    }

    if (state.volatility.regime === "HIGH" || state.volatility.regime === "EXTREME") {
      score += 0.15;
      evidenceFor.push({
        factor: "Volatilidad Elevada",
        sourceEngine: "RiskEngine",
        description: "El incremento de la volatilidad corrobora una reacción emocional y algorítmica fundamental.",
        weight: 0.15
      });
    }

    // Invalidation condition
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "TIME",
        condition: "ELAPSED",
        value: "12_hours",
        description: "Expiración del impacto inicial de la noticia (decaecimiento de volatilidad e impacto)."
      }
    ];

    return {
      id: "MACRO_SHOCK_RESPONSE",
      title: "Reacción Fundamental Macro",
      description: "El mercado está digiriendo y valorando una sorpresa macroeconómica o evento noticioso de alto impacto.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }

  private static evaluateRangeConsolidation(state: MarketState): MarketHypothesis {
    const evidenceFor: EvidenceItem[] = [];
    const evidenceAgainst: EvidenceItem[] = [];
    const factorsUsed: string[] = [];

    let score = 0.20;

    factorsUsed.push("TrendStructure", "VolatilityRegime", "VolatilityCycle", "MacroRegime");

    if (state.trend.structure === "SIDEWAYS") {
      score += 0.35;
      evidenceFor.push({
        factor: "Estructura Lateralizada",
        sourceEngine: "TrendEngine",
        description: "La estructura estructural de mercado está definida como lateral sin tendencia clara.",
        weight: 0.35
      });
    } else {
      score -= 0.20;
      evidenceAgainst.push({
        factor: "Estructura Direccional Activa",
        sourceEngine: "TrendEngine",
        description: `Tendencia direccional activa (${state.trend.structure}).`,
        weight: 0.20
      });
    }

    if (state.volatility.regime === "LOW") {
      score += 0.20;
      evidenceFor.push({
        factor: "Baja Volatilidad",
        sourceEngine: "RiskEngine",
        description: "El rango estrecho y volatilidad deprimida soporta una tesis de acumulación de órdenes pasivas.",
        weight: 0.20
      });
    }

    if (state.volatility.cycle === "CONTRACTING") {
      score += 0.15;
      evidenceFor.push({
        factor: "Ciclo de Volatilidad Contraído",
        sourceEngine: "MarketIntelligenceEngine",
        description: "Los rangos están achicándose (compresión de bandas), denotando consolidación.",
        weight: 0.15
      });
    }

    if (state.macroContext.regime === "CALM") {
      score += 0.10;
      evidenceFor.push({
        factor: "Ausencia de Catalizadores Macro",
        sourceEngine: "CalendarEngine",
        description: "No se registran eventos fundamentales inmediatos que rompan la consolidación.",
        weight: 0.10
      });
    }

    // Invalidation condition
    const invalidationConditions: InvalidationCondition[] = [
      {
        parameter: "PRICE",
        condition: "ABOVE",
        value: "rangeResistance",
        description: "Cierre por encima de los límites superiores de la consolidación lateral con expansión de volumen."
      },
      {
        parameter: "PRICE",
        condition: "BELOW",
        value: "rangeSupport",
        description: "Cierre por debajo de los límites inferiores de la consolidación lateral con expansión de volumen."
      }
    ];

    return {
      id: "RANGE_CONSOLIDATION",
      title: "Consolidación de Rango Lateral",
      description: "El par fluctúa de manera ordenada entre soporte y resistencia sin dirección dominante por falta de volumen institucional.",
      probability: Math.max(0.01, score),
      evidenceFor,
      evidenceAgainst,
      factorsUsed,
      invalidationConditions
    };
  }
}
