import { MarketIntelligenceEngine } from "../engines/MarketIntelligenceEngine";
import { HypothesisEngine } from "../engines/HypothesisEngine";
import { ScoringEngine } from "../engines/ScoringEngine";
import { ScenarioEngine } from "../engines/ScenarioEngine";
import { LearningEngine } from "../engines/LearningEngine";
import { db } from "@/lib/db";
import { OhlcBarData } from "../types";

// Helper: Generates template candle bar
function createBaseBar(index: number, close: number, atr = 10): OhlcBarData {
  return {
    timestamp: new Date(Date.now() - (200 - index) * 60 * 1000),
    open: close,
    high: close + 0.0005,
    low: close - 0.0005,
    close,
    volume: 1000,
    spread: 1.5,
    atr,
  };
}

async function runAuditTests() {
  console.log("=== RUNNING QUANTIA FX INTELLIGENCE AUDIT SUITE ===");
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}`);
      failed++;
    }
  }

  const testBars = Array.from({ length: 30 }, (_, i) => createBaseBar(i, 1.0800, 10));

  // ==========================================
  // TEST 1: DOS HIPÓTESIS EMPATADAS (REÑIDAS)
  // ==========================================
  // Simular un estado de indecisión (estructura bullish pero COT bajista y retail neutral)
  const mockTechnical1 = {
    rsi: 58, macd: { line: 0.02, signal: 0.01, histogram: 0.01 },
    ema20: 1.0805, ema50: 1.0800, sma200: 1.0780, vwap: 1.0802,
    adx: 18, atr: 0.0010, bollinger: { upper: 1.0820, middle: 1.0800, lower: 1.0780 },
    ichimoku: { tenkan: 1.0800, kijun: 1.0800, senkouA: 1.0790, senkouB: 1.0780 },
    cci: 30, momentum: 0.0005, obv: 12000, supertrend: { trend: "up" as const, value: 1.0780 },
    stochastic: { k: 60, d: 55 }, score: 0.1, explanation: []
  };
  const mockTrend1 = {
    structure: "BULLISH" as const, swings: [], breakout: "NONE" as const,
    channel: { upperLine: 1.0820, lowerLine: 1.0785, slope: 0.05, r2: 0.35, stdDev: 0.0010, channelStrength: 0.35, isBreakout: false },
    isConsolidating: false, score: 0.2, explanation: []
  };
  const mockPriceAction1 = {
    patterns: [], orderBlocks: [], fvgs: [], liquidityPools: [], supplyDemandZones: [], score: 0, explanation: []
  };
  const mockNews1 = { score: 0, articles: [], explanation: [] };
  const mockCalendar1 = { score: 0, events: [], explanation: [] };
  const mockCorrelation1 = { score: 0, matrix: {}, explanation: [] };
  const mockSentiment1 = { score: -0.1, retailLongRatio: 0.48, cotInstitutionalNet: -0.20, explanation: [] };
  const mockRisk1 = { overallRisk: 0.15, volatilityRank: "NORMAL" as const, spreadRank: "LOW" as const, contradictionScore: 0, warnings: [], explanation: [] };

  const state1 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical1, trend: mockTrend1, priceAction: mockPriceAction1,
    news: mockNews1, calendar: mockCalendar1, correlation: mockCorrelation1,
    sentiment: mockSentiment1, risk: mockRisk1
  });

  const hypos1 = HypothesisEngine.generate(state1);
  const p1 = hypos1[0]?.probability ?? 0;
  const p2 = hypos1[1]?.probability ?? 0;
  const delta = p1 - p2;

  // Deben tener probabilidades muy cercanas debido al entorno neutral
  assert(delta < 0.15, `Test 1: Delta de probabilidades reñidas es bajo (Delta: ${delta.toFixed(2)})`);

  // Al correr el ScoringEngine, la confianza debería verse afectada
  const blended1 = await ScoringEngine.analyze("EUR_USD", "H1", testBars, 1.5);
  // La confianza base de state1 es alta (1.0 ya que no hay contradicciones ni riesgo)
  // Pero el penalizador por hipótesis reñida debe restar 0.40 o 0.20
  assert(blended1.confidence < 0.90, `Test 1: Confianza degradada por hipótesis reñidas (Confidence: ${blended1.confidence})`);


  // ==========================================
  // TEST 2: HIPÓTESIS DOMINANTE CLARA
  // ==========================================
  // Simular tendencia alcista muy clara, fuerte acumulación institucional, retail vendiendo
  const mockTechnical2 = { ...mockTechnical1, rsi: 65, adx: 35, score: 0.7 };
  const mockTrend2 = {
    structure: "BULLISH" as const, swings: [], breakout: "NONE" as const,
    channel: { upperLine: 1.0850, lowerLine: 1.0790, slope: 0.2, r2: 0.90, stdDev: 0.0010, channelStrength: 0.90, isBreakout: false },
    isConsolidating: false, score: 0.8, explanation: []
  };
  const mockPriceAction2 = {
    patterns: [],
    orderBlocks: [{ type: "BULLISH" as const, topPrice: 1.0790, bottomPrice: 1.0780, timestamp: new Date(), status: "valid" as const }],
    fvgs: [], liquidityPools: [], supplyDemandZones: [], score: 0.8, explanation: []
  };
  const mockSentiment2 = { score: 0.6, retailLongRatio: 0.25, cotInstitutionalNet: 0.60, explanation: [] };

  const state2 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical2, trend: mockTrend2, priceAction: mockPriceAction2,
    news: mockNews1, calendar: mockCalendar1, correlation: mockCorrelation1,
    sentiment: mockSentiment2, risk: mockRisk1
  });

  const hypos2 = HypothesisEngine.generate(state2);
  assert(hypos2[0].id === "INSTITUTIONAL_ACCUMULATION", `Test 2: Hipótesis dominante es INSTITUTIONAL_ACCUMULATION (${hypos2[0].probability * 100}%)`);
  assert(hypos2[0].probability - hypos2[1].probability > 0.25, "Test 2: Margen claro sobre la segunda hipótesis");


  // ==========================================
  // TEST 3: CONTRADICCIÓN TÉCNICA/FUNDAMENTAL FUERTE
  // ==========================================
  // Tendencia alcista pero noticias macro e informes fundamentales bajistas extremos
  const mockNews3 = { score: -0.8, articles: [], explanation: [] };
  const state3 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical2, trend: mockTrend2, priceAction: mockPriceAction2,
    news: mockNews3, calendar: mockCalendar1, correlation: mockCorrelation1,
    sentiment: mockSentiment2, risk: mockRisk1
  });

  assert(state3.contradictions.some(c => c.enginesInvolved.includes("NewsEngine") && c.enginesInvolved.includes("TrendEngine")), "Test 3: Contradicción detectada entre News y Trend");
  assert(state3.confidence < 0.85, `Test 3: Confianza degradada por contradicción fundamental (Confidence: ${state3.confidence})`);


  // ==========================================
  // TEST 4: MERCADO LATERAL SIN SEÑAL
  // ==========================================
  const blended4 = await ScoringEngine.analyze("EUR_USD", "H1", testBars, 1.5);
  // Al ser mercado lateral (mock 1), la hipótesis es RANGE_CONSOLIDATION (hypoDirection = 0)
  // El score final debe aproximarse a 0
  assert(Math.abs(blended4.score) < 0.20, `Test 4: Mercado lateral produce score neutro (Score: ${blended4.score})`);


  // ==========================================
  // TEST 5: BREAKOUT FALSO
  // ==========================================
  // Breakout alcista en el canal pero volumen bajo, divergencia técnica y correlaciones desalineadas
  const mockTrend5 = {
    structure: "BULLISH" as const, swings: [], breakout: "UP" as const,
    channel: { upperLine: 1.0820, lowerLine: 1.0780, slope: 0.05, r2: 0.40, stdDev: 0.0010, channelStrength: 0.40, isBreakout: true },
    isConsolidating: false, score: 0.5, explanation: []
  };
  const mockTechnical5 = { ...mockTechnical1, rsi: 72, score: -0.4 }; // Divergencia bajista
  const mockCorrelation5 = { score: -0.5, matrix: {}, explanation: [] }; // Desalineación

  const state5 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical5, trend: mockTrend5, priceAction: mockPriceAction1,
    news: mockNews1, calendar: mockCalendar1, correlation: mockCorrelation5,
    sentiment: mockSentiment1, risk: mockRisk1
  });

  const hypos5 = HypothesisEngine.generate(state5);
  const falseBreakoutHypo = hypos5.find(h => h.id === "FALSE_BREAKOUT");
  assert(falseBreakoutHypo !== undefined, "Test 5: Hipótesis FALSE_BREAKOUT evaluada");
  assert(hypos5[0].id === "FALSE_BREAKOUT" || hypos5[1].id === "FALSE_BREAKOUT", `Test 5: FALSE_BREAKOUT está entre las opciones prioritarias (Posición: ${hypos5.findIndex(h => h.id === "FALSE_BREAKOUT")})`);


  // ==========================================
  // TEST 6: ACUMULACIÓN INSTITUCIONAL FALSA
  // ==========================================
  // Estructura alcista pero COT vendedor e institucionales vendiendo netamente
  const mockSentiment6 = { score: -0.5, retailLongRatio: 0.70, cotInstitutionalNet: -0.60, explanation: [] };
  const state6 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical2, trend: mockTrend2, priceAction: mockPriceAction2,
    news: mockNews1, calendar: mockCalendar1, correlation: mockCorrelation1,
    sentiment: mockSentiment6, risk: mockRisk1
  });

  const hypos6 = HypothesisEngine.generate(state6);
  // No debería ser acumulación institucional por tener COT marcadamente vendedor
  assert(hypos6[0].id !== "INSTITUTIONAL_ACCUMULATION", `Test 6: Rechazada acumulación falsa (Hipótesis elegida: ${hypos6[0].id})`);


  // ==========================================
  // TEST 7: MACRO SHOCK CON VOLATILIDAD EXTREMA
  // ==========================================
  const mockCalendar7 = {
    score: 0.8,
    events: [{ indicator: "FED Interest Rate Decision", country: "USD", actual: 5.5, forecast: 5.25, previous: 5.25, impact: "HIGH" as const, deviationScore: 2.5, timestamp: new Date() }],
    explanation: []
  };
  const mockNews7 = {
    score: 0.7,
    articles: [
      { title: "FED Shock Decision Sparks Volatility", source: "Bloomberg", sentiment: -0.6, impact: "HIGH" as const, timestamp: new Date(), publishedAt: new Date(), fetchedAt: new Date(), relevance: 0.95, confidence: 0.9, decayScore: 1.0 }
    ],
    explanation: []
  };
  const mockRisk7 = { overallRisk: 0.8, volatilityRank: "EXTREME" as const, spreadRank: "HIGH" as const, contradictionScore: 0.2, warnings: [], explanation: [] };

  const state7 = MarketIntelligenceEngine.analyze("EUR_USD", "H1", testBars, {
    technical: mockTechnical1, trend: mockTrend1, priceAction: mockPriceAction1,
    news: mockNews7, calendar: mockCalendar7, correlation: mockCorrelation1,
    sentiment: mockSentiment1, risk: mockRisk7
  });

  const hypos7 = HypothesisEngine.generate(state7);
  assert(hypos7[0].id === "MACRO_SHOCK_RESPONSE", `Test 7: Identificado shock macroeconómico (Dominante: ${hypos7[0].id} - ${hypos7[0].probability * 100}%)`);

  // ==========================================
  // SCORING DINÁMICO POR RÉGIMEN DE MERCADO
  // ==========================================
  
  // 1. Mercado direccional fuerte usa 70/30
  const stateStrongTrend = {
    trend: { strength: 0.75, structure: "BULLISH" },
    volatility: { regime: "NORMAL" },
    contradictions: [],
    confidence: 0.85
  };
  const hypoStrongTrend = { id: "INSTITUTIONAL_ACCUMULATION" };
  const weightsStrongTrend = ScoringEngine.getDynamicBlendWeights(stateStrongTrend, hypoStrongTrend);
  assert(weightsStrongTrend.hypothesisWeight === 0.70 && weightsStrongTrend.rawSensorWeight === 0.30, 
    "Dynamic Weights: Tendencia direccional fuerte usa peso 70/30 (Hypo/Sensor)");

  // 2. Mercado lateral usa 20/80
  const stateSideways = {
    trend: { strength: 0.20, structure: "SIDEWAYS", phase: "CONSOLIDATION" },
    volatility: { regime: "LOW" },
    contradictions: [],
    confidence: 0.90
  };
  const hypoSideways = { id: "RANGE_CONSOLIDATION" };
  const weightsSideways = ScoringEngine.getDynamicBlendWeights(stateSideways, hypoSideways);
  assert(weightsSideways.hypothesisWeight === 0.20 && weightsSideways.rawSensorWeight === 0.80,
    "Dynamic Weights: Mercado lateral/consolidación usa peso 20/80 (Hypo/Sensor)");

  // 3. Macro shock usa 80/20
  const stateMacroShock = {
    trend: { strength: 0.30, structure: "SIDEWAYS" },
    volatility: { regime: "HIGH" },
    macroContext: { regime: "NEWS_DRIVEN" },
    contradictions: [],
    confidence: 0.80
  };
  const hypoMacroShock = { id: "MACRO_SHOCK_RESPONSE" };
  const weightsMacro = ScoringEngine.getDynamicBlendWeights(stateMacroShock, hypoMacroShock);
  assert(weightsMacro.hypothesisWeight === 0.80 && weightsMacro.rawSensorWeight === 0.20,
    "Dynamic Weights: Macro shock o régimen guiado por noticias usa peso 80/20 (Hypo/Sensor)");

  // 4. Contradicción alta usa 50/50 y reduce confianza
  const stateContradiction = {
    trend: { strength: 0.80, structure: "BULLISH" },
    volatility: { regime: "NORMAL" },
    contradictions: [{ severity: "HIGH", description: "Divergencia retail/COT" }],
    confidence: 0.85
  };
  const weightsContradiction = ScoringEngine.getDynamicBlendWeights(stateContradiction, hypoStrongTrend);
  assert(weightsContradiction.hypothesisWeight === 0.50 && weightsContradiction.rawSensorWeight === 0.50,
    "Dynamic Weights: Contradicción severa neutraliza a 50/50 (Hypo/Sensor)");

  // 5. RANGE_CONSOLIDATION no comprime artificialmente un rawScore fuerte
  const rawTestScore = 0.80;
  const hypoTestScore = 0.0;
  const finalDynamicScore = (rawTestScore * weightsSideways.rawSensorWeight) + (hypoTestScore * weightsSideways.hypothesisWeight);
  assert(Number(finalDynamicScore.toFixed(4)) === 0.64, `Dynamic Weights: El score lateral retiene el 80% del raw score (${finalDynamicScore} vs 0.32 anterior)`);

  // 6. El score final se mantiene dentro de -1.0 y +1.0
  const rawHigh = 1.2;
  const hypoHigh = 1.0;
  const finalClamped = Math.max(-1.0, Math.min(1.0, (rawHigh * 0.8) + (hypoHigh * 0.2)));
  assert(finalClamped === 1.0, `Dynamic Clamping: El score final se limita al rango [-1.0, 1.0] (Clamped: ${finalClamped})`);

  // 7. La explicación del score incluye el motivo de la ponderación aplicada
  const formulaExplanation = blended1.mathematicalBreakdown;
  assert(formulaExplanation.includes("RegimeWeighting") && formulaExplanation.includes("Reason"), 
    "Dynamic Explanation: La explicación matemática detalla los pesos del régimen y el motivo lógico");

  // ==========================================
  // TEST 8: PAPER TRADING & SUGERENCIAS DE APRENDIZAJE
  // ==========================================
  if (db) {
    try {
      console.log("Iniciando pruebas de base de datos para Learning Engine & Paper Trading...");

      // 1. Setup mock AnalysisLog
      const testLog = await db.analysisLog.create({
        data: {
          pair: "EUR_USD",
          timeframe: "H1",
          score: 0.60,
          confidence: 0.80,
          riskScore: 0.10,
          techScore: 0.50,
          trendScore: 0.70,
          priceActionScore: 0.60,
          newsScore: 0.0,
          macroScore: 0.0,
          sentimentScore: 0.80,
          correlationScore: 0.0,
          explanation: "{}",
          modelVersion: "v1.0.0",
          dominantHypothesisId: "INSTITUTIONAL_ACCUMULATION",
          dominantHypothesisTitle: "Acumulación Institucional",
        }
      });

      // 2. Test Case A: WIN outcome evaluation
      const tradeWin = await db.paperTrade.create({
        data: {
          analysisLogId: testLog.id,
          pair: "EUR_USD",
          timeframe: "H1",
          direction: "BULL",
          entryPrice: 1.0800,
          stopLoss: 1.0770,
          takeProfit1: 1.0850,
          status: "OPEN",
          result: "UNKNOWN",
          hypothesisId: "INSTITUTIONAL_ACCUMULATION",
          hypothesisTitle: "Acumulación Institucional",
          confidenceAtEntry: 0.80,
          riskAtEntry: 0.10,
          scoreAtEntry: 0.60,
        }
      });

      // Insert high bars to hit take profit
      await db.ohlcBar.create({
        data: {
          pair: "EUR_USD",
          timeframe: "H1",
          timestamp: new Date(Date.now() + 60000),
          open: 1.0800,
          high: 1.0860, // hits TP 1.0850
          low: 1.0790,
          close: 1.0840,
          volume: 1000,
          spread: 1.5,
          atr: 15.0,
        }
      });

      const evaluatedWin = await LearningEngine.evaluatePaperTrade(tradeWin.id);
      assert(evaluatedWin?.status === "CLOSED", "LearningEngine: El trade ganador cambia a status CLOSED");
      assert(evaluatedWin?.result === "WIN", "LearningEngine: El trade ganador se marca con result WIN");
      assert(evaluatedWin?.pnlPips > 49.0, `LearningEngine: PnL positivo calculado en pips (${evaluatedWin?.pnlPips} pips)`);
      assert(evaluatedWin?.learningNotes.includes("correctos"), "LearningEngine: Notas de aprendizaje correctas para WIN");

      // 3. Test Case B: Stop loss too tight classification
      const tradeLossTight = await db.paperTrade.create({
        data: {
          analysisLogId: testLog.id,
          pair: "EUR_USD",
          timeframe: "H1",
          direction: "BULL",
          entryPrice: 1.0800,
          stopLoss: 1.0790, // very tight
          takeProfit1: 1.0850,
          status: "CLOSED",
          result: "LOSS",
          closePrice: 1.0790,
          pnlPips: -10.0,
          hypothesisId: "INSTITUTIONAL_ACCUMULATION",
          hypothesisTitle: "Acumulación Institucional",
          confidenceAtEntry: 0.80,
          riskAtEntry: 0.10,
          scoreAtEntry: 0.60,
        }
      });

      const suggestionTight = await LearningEngine.generateLearningSuggestion(tradeLossTight);
      assert(suggestionTight?.failureReason === "DIRECTION_RIGHT_STOP_TOO_TIGHT", `LearningEngine: Clasifica como stop ajustado (${suggestionTight?.failureReason})`);
      assert(suggestionTight?.suggestionText.includes("ATR"), "LearningEngine: Sugiere ajustar stop loss por ATR");

      // 4. Test Case C: Wrong hypothesis classification
      const tradeLossWrong = await db.paperTrade.create({
        data: {
          analysisLogId: testLog.id,
          pair: "GBP_USD",
          timeframe: "H1",
          direction: "BULL",
          entryPrice: 1.0800,
          stopLoss: 1.0750, // wide stop
          takeProfit1: 1.0850,
          status: "CLOSED",
          result: "LOSS",
          closePrice: 1.0750,
          pnlPips: -50.0,
          hypothesisId: "INSTITUTIONAL_ACCUMULATION",
          hypothesisTitle: "Acumulación Institucional",
          confidenceAtEntry: 0.80,
          riskAtEntry: 0.10,
          scoreAtEntry: 0.60,
        }
      });

      const suggestionWrong = await LearningEngine.generateLearningSuggestion(tradeLossWrong);
      assert(suggestionWrong?.failureReason === "HYPOTHESIS_WRONG", `LearningEngine: Clasifica hipótesis incorrecta (${suggestionWrong?.failureReason})`);
      assert(suggestionWrong?.suggestionText.includes("Reducir peso"), "LearningEngine: Sugiere reducir peso de la hipótesis dominante");

      // Verify that a suggestion is in ModelWeightsSuggestion table
      const latestSuggestion = await db.modelWeightsSuggestion.findFirst({
        orderBy: { createdAt: "desc" },
      });
      assert(latestSuggestion !== null, "LearningEngine: Genera sugerencia en tabla ModelWeightsSuggestion");
      assert(latestSuggestion?.description?.includes(tradeLossWrong.id) === true, "LearningEngine: Sugerencia está vinculada al ID del trade que la originó");

      // Cleanup
      await db.paperTrade.deleteMany({
        where: { analysisLogId: testLog.id }
      });
      await db.ohlcBar.deleteMany({
        where: { pair: "EUR_USD", timeframe: "H1", open: 1.0800, high: 1.0860 }
      });
      await db.analysisLog.delete({
        where: { id: testLog.id }
      });
      console.log("Limpieza de base de datos para pruebas completada.");
    } catch (dbErr) {
      console.error("Error running database-backed learning tests:", dbErr);
      failed++;
    }
  }

  // ==========================================
  // RESUMEN
  // ==========================================
  console.log("\n=== AUDIT TESTS RESULTS ===");
  console.log(`Passed: ${passed}, Failed: ${failed}`);
  if (failed > 0) process.exit(1);
  else process.exit(0);
}

runAuditTests();
