"use client";

import React, { useState, useEffect, useTransition } from "react";
import {
  TrendingUp,
  TrendingDown,
  Info,
  ShieldAlert,
  Globe,
  Percent,
  Activity,
  FileText,
  BarChart3,
  RefreshCw,
  Play,
  Layers,
  Sparkles,
} from "lucide-react";
import { TradingChart } from "./TradingChart";
import {
  analyzePairAction,
  getPerformanceMetrics,
  runSimulatedBacktestAction,
  openPaperTradeAction,
  closePaperTradeAction,
  getPaperTradesAction,
} from "@/app/actions/quantia";
import { ForexPairDef, BlendedAnalysis } from "@/lib/quantia/types";

interface QuantiaTerminalProps {
  initialPairs: ForexPairDef[];
  initialMetrics: any;
}

export function QuantiaTerminal({
  initialPairs,
  initialMetrics,
}: QuantiaTerminalProps) {
  const [pairs] = useState<ForexPairDef[]>(initialPairs);
  const [selectedPair, setSelectedPair] = useState<string>("EUR_USD");
  const [selectedTimeframe, setSelectedTimeframe] = useState<string>("H1");
  const [activeTab, setActiveTab] = useState<"calendar" | "news" | "correlation" | "learning">("calendar");
  const [rightPanelTab, setRightPanelTab] = useState<"intelligence" | "sensors">("intelligence");

  const [analysisData, setAnalysisData] = useState<any>(null);
  const [metricsData, setMetricsData] = useState<any>(initialMetrics);
  const [selectedScenario, setSelectedScenario] = useState<"bull" | "bear" | "neutral">("bull");

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isBacktesting, setIsBacktesting] = useState<boolean>(false);
  const [backtestStatus, setBacktestStatus] = useState<string>("");
  const [isPending, startTransition] = useTransition();

  const [paperTrades, setPaperTrades] = useState<any[]>([]);
  const [tradeMessage, setTradeMessage] = useState<string>("");

  const loadPaperTrades = async () => {
    const res = await getPaperTradesAction();
    setPaperTrades(res);
  };

  useEffect(() => {
    loadPaperTrades();
  }, [analysisData]);

  // Run analysis when pair or timeframe changes
  const runAnalysis = async (pair: string, tf: string) => {
    setIsLoading(true);
    const result = await analyzePairAction(pair, tf);
    if (result.success && result.analysis) {
      setAnalysisData(result);
      // Auto-select best scenario depending on score
      if (result.analysis.score > 0.15) {
        setSelectedScenario("bull");
      } else if (result.analysis.score < -0.15) {
        setSelectedScenario("bear");
      } else {
        setSelectedScenario("neutral");
      }
    } else {
      console.error(result.error);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    runAnalysis(selectedPair, selectedTimeframe);
  }, [selectedPair, selectedTimeframe]);

  // Refresh performance metrics
  const refreshMetrics = async () => {
    const fresh = await getPerformanceMetrics();
    if (fresh) {
      setMetricsData(fresh);
    }
  };

  // Run simulated backtest
  const handleRunBacktest = async () => {
    setIsBacktesting(true);
    setBacktestStatus("Generando 30 operaciones históricas...");
    const res = await runSimulatedBacktestAction(selectedPair, selectedTimeframe);
    if (res.success) {
      setBacktestStatus(
        `Backtest exitoso: Se añadieron ${res.simulationsAdded} simulaciones. ${
          res.outcomeResult?.recalibrated
            ? "Pesos del Scoring recalibrados por el Learning Engine."
            : "No hubo cambios en los pesos."
        }`
      );
      await refreshMetrics();
      await runAnalysis(selectedPair, selectedTimeframe);
    } else {
      setBacktestStatus(`Error en backtest: ${res.error}`);
    }
    setIsBacktesting(false);
    setTimeout(() => setBacktestStatus(""), 8000);
  };

  const currentAnalysis: BlendedAnalysis | null = analysisData?.analysis || null;
  const currentPrice = analysisData?.currentPrice || 0;
  const spread = analysisData?.spread || 0;
  const bars = analysisData?.bars || [];

  // Active scenario logic
  const activeScenarioDetails = () => {
    if (!analysisData || !analysisData.scenarios) return null;
    const scen = analysisData.scenarios[selectedScenario];
    return {
      entryPrice: scen.entryPrice,
      stopLoss: scen.stopLoss,
      takeProfit: scen.takeProfit,
      direction: selectedScenario.toUpperCase() as "BULL" | "BEAR" | "NEUTRAL",
    };
  };

  // Math logs parser
  const parsedExplanation = () => {
    if (!currentAnalysis) return { technical: [], trend: [], priceAction: [], news: [], calendar: [], correlation: [], sentiment: [], risk: [], warnings: [] };
    try {
      return JSON.parse(currentAnalysis.explanation);
    } catch {
      return { technical: [], trend: [], priceAction: [], news: [], calendar: [], correlation: [], sentiment: [], risk: [], warnings: [] };
    }
  };

  const details = parsedExplanation();

  const getScoreColorClass = (score: number) => {
    if (score > 0.15) return "text-bullish border-bullish";
    if (score < -0.15) return "text-bearish border-bearish";
    return "text-secondary border-outline";
  };

  const getScoreBgClass = (score: number) => {
    if (score > 0.15) return "bg-bullish/10 text-bullish";
    if (score < -0.15) return "bg-bearish/10 text-bearish";
    return "bg-secondary-container/20 text-secondary";
  };

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground font-sans">
      {/* 1. Header Row */}
      <header className="flex flex-col md:flex-row items-center justify-between px-6 py-4 border-b border-border-gray bg-surface-container/30">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center font-mono font-bold text-background glow-cyan">
            Q
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              QUANTIA <span className="text-primary font-mono text-sm tracking-widest bg-primary-container px-2 py-0.5 rounded border border-primary/20">FX</span>
            </h1>
            <p className="text-xs text-secondary">Bloomberg-grade Explainable AI Trading Assistant</p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-4 mt-3 md:mt-0">
          {/* Pair Select */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-secondary font-mono">PAR:</span>
            <select
              value={selectedPair}
              onChange={(e) => setSelectedPair(e.target.value)}
              className="bg-surface border border-border-gray rounded px-3 py-1.5 text-sm text-white font-mono focus:outline-none focus:border-primary"
            >
              {pairs.map((p) => (
                <option key={p.symbol} value={p.symbol}>
                  {p.symbol.replace("_", "/")} - {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Timeframe Select */}
          <div className="flex items-center gap-1 bg-surface border border-border-gray rounded p-0.5">
            {["M5", "M15", "H1", "H4", "D1"].map((tf) => (
              <button
                key={tf}
                onClick={() => setSelectedTimeframe(tf)}
                className={`px-3 py-1 text-xs font-mono font-semibold rounded transition-all ${
                  selectedTimeframe === tf
                    ? "bg-primary text-background font-bold shadow"
                    : "text-secondary hover:text-white"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Version Widget */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-surface-container border border-border-gray font-mono text-xs">
            <span className="text-secondary">MODELO:</span>
            <span className="text-primary font-bold">{metricsData?.weights?.version || "v1.0.0"}</span>
          </div>
        </div>
      </header>

      {/* Main Terminal Grid */}
      <main className="flex-grow p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
        
        {/* Left Side: Chart and Scenarios (8 cols) */}
        <div className="xl:col-span-8 flex flex-col gap-6">
          
          {/* Chart Wrapper */}
          <div className="terminal-panel p-4 flex flex-col gap-3 relative min-h-[540px]">
            <div className="flex items-center justify-between border-b border-border-gray pb-3">
              <div className="flex items-center gap-4">
                <span className="text-lg font-bold text-white font-mono">{selectedPair.replace("_", "/")}</span>
                <span className="text-sm font-mono bg-secondary-container/30 px-2 py-0.5 rounded text-primary">{selectedTimeframe}</span>
                {isLoading ? (
                  <span className="text-xs text-secondary flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" /> Analizando...
                  </span>
                ) : (
                  <span className="text-xs text-bullish flex items-center gap-1.5 font-mono">
                    <Activity className="w-3.5 h-3.5" /> FEED SIMULADO
                  </span>
                )}
              </div>
              <div className="flex items-center gap-6 font-mono text-sm">
                <div>
                  <span className="text-secondary text-xs block">PRECIO</span>
                  <span className="text-white font-bold">{currentPrice.toFixed(selectedPair.includes("JPY") ? 2 : 5)}</span>
                </div>
                <div>
                  <span className="text-secondary text-xs block">SPREAD</span>
                  <span className="text-primary font-bold">{spread.toFixed(1)} pips</span>
                </div>
                <div>
                  <span className="text-secondary text-xs block">ATR (14)</span>
                  <span className="text-white">{currentAnalysis?.technicalSignals.atr.toFixed(1)} pips</span>
                </div>
              </div>
            </div>

            {/* The Chart */}
            <div className="flex-grow relative bg-background/50 rounded flex items-center justify-center">
              {isLoading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface/80 z-10 rounded">
                  <RefreshCw className="w-8 h-8 animate-spin text-primary" />
                  <p className="text-sm text-secondary font-mono">Ejecutando motores cuantitativos...</p>
                </div>
              ) : null}
              {bars.length > 0 && (
                <TradingChart bars={bars} scenario={activeScenarioDetails()} />
              )}
            </div>
          </div>

          {/* Scenario Generator Module */}
          <div className="terminal-panel p-4 flex flex-col gap-4">
            <h3 className="text-sm font-bold tracking-wider text-white border-b border-border-gray pb-2 uppercase font-mono flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" /> Generador de Escenarios Probabilísticos
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Bull Card */}
              {analysisData?.scenarios && (
                <button
                  onClick={() => setSelectedScenario("bull")}
                  className={`p-4 rounded-lg text-left transition-all border ${
                    selectedScenario === "bull"
                      ? "bg-bullish/5 border-bullish glow-green"
                      : "bg-surface border-border-gray hover:border-outline"
                  }`}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-sm font-bold text-bullish flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4" /> COMPRA (BULL)
                    </span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-bullish/10 text-bullish">
                      {(analysisData.scenarios.bull.probability * 100).toFixed(0)}% Prob
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs mb-3 text-secondary">
                    <div>
                      <span>ENTRY</span>
                      <strong className="block text-white text-sm">{analysisData.scenarios.bull.entryPrice}</strong>
                    </div>
                    <div>
                      <span>STOP</span>
                      <strong className="block text-bearish text-sm">{analysisData.scenarios.bull.stopLoss}</strong>
                    </div>
                    <div>
                      <span>TARGET</span>
                      <strong className="block text-bullish text-sm">{analysisData.scenarios.bull.takeProfit}</strong>
                    </div>
                  </div>
                  <div className="text-xs text-secondary line-clamp-2">
                    <span className="font-semibold text-white">Invalidación:</span> {analysisData.scenarios.bull.invalidationTrigger}
                  </div>
                </button>
              )}

              {/* Bear Card */}
              {analysisData?.scenarios && (
                <button
                  onClick={() => setSelectedScenario("bear")}
                  className={`p-4 rounded-lg text-left transition-all border ${
                    selectedScenario === "bear"
                      ? "bg-bearish/5 border-bearish glow-red"
                      : "bg-surface border-border-gray hover:border-outline"
                  }`}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-sm font-bold text-bearish flex items-center gap-1.5">
                      <TrendingDown className="w-4 h-4" /> VENTA (BEAR)
                    </span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-bearish/10 text-bearish">
                      {(analysisData.scenarios.bear.probability * 100).toFixed(0)}% Prob
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs mb-3 text-secondary">
                    <div>
                      <span>ENTRY</span>
                      <strong className="block text-white text-sm">{analysisData.scenarios.bear.entryPrice}</strong>
                    </div>
                    <div>
                      <span>STOP</span>
                      <strong className="block text-bearish text-sm">{analysisData.scenarios.bear.stopLoss}</strong>
                    </div>
                    <div>
                      <span>TARGET</span>
                      <strong className="block text-bullish text-sm">{analysisData.scenarios.bear.takeProfit}</strong>
                    </div>
                  </div>
                  <div className="text-xs text-secondary line-clamp-2">
                    <span className="font-semibold text-white">Invalidación:</span> {analysisData.scenarios.bear.invalidationTrigger}
                  </div>
                </button>
              )}

              {/* Neutral Card */}
              {analysisData?.scenarios && (
                <button
                  onClick={() => setSelectedScenario("neutral")}
                  className={`p-4 rounded-lg text-left transition-all border ${
                    selectedScenario === "neutral"
                      ? "bg-secondary-container/10 border-outline glow-cyan"
                      : "bg-surface border-border-gray hover:border-outline"
                  }`}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-sm font-bold text-secondary flex items-center gap-1.5">
                      <Percent className="w-4 h-4" /> RANGO (NEUTRAL)
                    </span>
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-outline-variant/30 text-secondary">
                      {(analysisData.scenarios.neutral.probability * 100).toFixed(0)}% Prob
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs mb-3 text-secondary">
                    <div>
                      <span>ENTRY</span>
                      <strong className="block text-white text-sm">{analysisData.scenarios.neutral.entryPrice}</strong>
                    </div>
                    <div>
                      <span>STOP</span>
                      <strong className="block text-bearish text-sm">{analysisData.scenarios.neutral.stopLoss}</strong>
                    </div>
                    <div>
                      <span>TARGET</span>
                      <strong className="block text-bullish text-sm">{analysisData.scenarios.neutral.takeProfit}</strong>
                    </div>
                  </div>
                  <div className="text-xs text-secondary line-clamp-2">
                    <span className="font-semibold text-white">Invalidación:</span> {analysisData.scenarios.neutral.invalidationTrigger}
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Score Card & Explainability Tree (4 cols) */}
        <div className="xl:col-span-4 flex flex-col gap-6">
          
          {/* Circular Score Panel */}
          <div className="terminal-panel p-6 flex flex-col items-center justify-center text-center gap-4">
            <h3 className="text-sm font-bold tracking-wider text-secondary uppercase font-mono w-full border-b border-border-gray pb-2 flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" /> BLENDED QUANT SCORE
            </h3>

            {currentAnalysis && (
              <div className="relative w-44 h-44 flex items-center justify-center">
                {/* SVG Dial border */}
                <svg className="w-full h-full transform -rotate-90">
                  <circle
                    cx="88"
                    cy="88"
                    r="76"
                    className="stroke-outline-variant/30 fill-none"
                    strokeWidth="8"
                  />
                  <circle
                    cx="88"
                    cy="88"
                    r="76"
                    className={`fill-none transition-all duration-1000 ${
                      currentAnalysis.score > 0.15
                        ? "stroke-bullish"
                        : currentAnalysis.score < -0.15
                        ? "stroke-bearish"
                        : "stroke-outline"
                    }`}
                    strokeWidth="8"
                    strokeDasharray={2 * Math.PI * 76}
                    strokeDashoffset={
                      2 * Math.PI * 76 * (1 - (Math.abs(currentAnalysis.score) + 1) / 2)
                    }
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className={`text-4xl font-extrabold font-mono ${getScoreColorClass(currentAnalysis.score)}`}>
                    {(currentAnalysis.score * 100).toFixed(0)}%
                  </span>
                  <span className="text-xs font-semibold text-secondary uppercase tracking-widest mt-1">
                    {currentAnalysis.score > 0.15
                      ? "BULLISH BIAS"
                      : currentAnalysis.score < -0.15
                      ? "BEARISH BIAS"
                      : "CONSOLIDACIÓN"}
                  </span>
                </div>
              </div>
            )}

            {currentAnalysis && (
              <div className="flex flex-col gap-3 w-full border-t border-border-gray pt-4 font-mono text-xs text-left">
                <div className="grid grid-cols-2 gap-4 text-center text-sm mb-1">
                  <div className="border-r border-border-gray pr-2">
                    <span className="text-xs text-secondary block">CONFIANZA</span>
                    <span className="text-white font-extrabold text-lg">{(currentAnalysis.confidence * 100).toFixed(0)}%</span>
                  </div>
                  <div className="pl-2">
                    <span className="text-xs text-secondary block">RIESGO</span>
                    <span className={`font-extrabold text-lg ${
                      currentAnalysis.riskScore > 0.6 ? "text-bearish" : "text-white"
                    }`}>
                      {(currentAnalysis.riskScore * 100).toFixed(0)}%
                    </span>
                  </div>
                </div>
                
                {currentAnalysis.marketState && (
                  <div className="bg-background/40 p-2.5 rounded border border-border-gray space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-secondary text-[10px]">FASE:</span>
                      <span className="text-white font-bold">{currentAnalysis.marketState.trend.phase}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-secondary text-[10px]">ESTRUCTURA:</span>
                      <span className="text-white font-bold">{currentAnalysis.marketState.trend.structure}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-secondary text-[10px]">HIPÓTESIS:</span>
                      <span className="text-primary font-bold">{currentAnalysis.hypotheses?.[0]?.title || "Ninguna"}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Audit Explainability tree */}
          <div className="terminal-panel p-4 flex-grow flex flex-col gap-3 max-h-[580px] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-border-gray pb-2">
              <h3 className="text-sm font-bold tracking-wider text-white uppercase font-mono flex items-center gap-2">
                <Info className="w-4 h-4 text-primary" /> Explicabilidad del Motor
              </h3>
              <div className="flex gap-1 bg-surface border border-border-gray p-0.5 rounded text-[10px]">
                <button
                  type="button"
                  onClick={() => setRightPanelTab("intelligence")}
                  className={`px-2 py-0.5 rounded font-mono font-bold transition-all ${
                    rightPanelTab === "intelligence"
                      ? "bg-primary text-background"
                      : "text-secondary hover:text-white"
                  }`}
                >
                  HIPÓTESIS
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab("sensors")}
                  className={`px-2 py-0.5 rounded font-mono font-bold transition-all ${
                    rightPanelTab === "sensors"
                      ? "bg-primary text-background"
                      : "text-secondary hover:text-white"
                  }`}
                >
                  SENSORES
                </button>
              </div>
            </div>

            {/* warnings alert */}
            {details.warnings && details.warnings.length > 0 && (
              <div className="bg-bearish/10 border border-bearish/30 rounded p-3 text-xs text-bearish flex gap-2">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <div>
                  <span className="font-bold">ALERTAS DE RIESGO:</span>
                  <ul className="list-disc list-inside mt-1 space-y-0.5">
                    {details.warnings.map((w: string, idx: number) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* Tree nodes */}
            {currentAnalysis && rightPanelTab === "sensors" && (
              <div className="space-y-4 text-xs">
                
                {/* Math Equation Log */}
                <div className="bg-background/80 p-3 rounded border border-border-gray font-mono">
                  <span className="text-secondary text-[10px] block uppercase tracking-wider mb-1">Ecuación Matemática de Fusión</span>
                  <p className="text-white text-xs break-all leading-relaxed bg-surface/50 p-2 rounded">{currentAnalysis.mathematicalBreakdown}</p>
                </div>

                <div className="border-l border-border-gray pl-4 space-y-4 mt-2">
                  {/* Technical Engine */}
                  <div>
                    <div className="flex justify-between items-center font-mono font-bold mb-1">
                      <span className="text-white">1. Technical Engine</span>
                      <span className={getScoreBgClass(currentAnalysis.techScore) + " text-[10px] px-1.5 rounded"}>
                        Score: {currentAnalysis.techScore.toFixed(2)} (W: {(currentAnalysis.weights.tech * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <ul className="text-secondary list-disc list-inside pl-2 space-y-0.5">
                      {details.technical?.slice(0, 3).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Trend Engine */}
                  <div>
                    <div className="flex justify-between items-center font-mono font-bold mb-1">
                      <span className="text-white">2. Trend Engine</span>
                      <span className={getScoreBgClass(currentAnalysis.trendScore) + " text-[10px] px-1.5 rounded"}>
                        Score: {currentAnalysis.trendScore.toFixed(2)} (W: {(currentAnalysis.weights.trend * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <ul className="text-secondary list-disc list-inside pl-2 space-y-0.5">
                      {details.trend?.slice(0, 3).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Price Action Engine */}
                  <div>
                    <div className="flex justify-between items-center font-mono font-bold mb-1">
                      <span className="text-white">3. Price Action Engine</span>
                      <span className={getScoreBgClass(currentAnalysis.priceActionScore) + " text-[10px] px-1.5 rounded"}>
                        Score: {currentAnalysis.priceActionScore.toFixed(2)} (W: {(currentAnalysis.weights.priceAction * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <ul className="text-secondary list-disc list-inside pl-2 space-y-0.5">
                      {details.priceAction?.slice(0, 3).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Calendar Engine */}
                  <div>
                    <div className="flex justify-between items-center font-mono font-bold mb-1">
                      <span className="text-white">4. Calendar Engine</span>
                      <span className={getScoreBgClass(currentAnalysis.macroScore) + " text-[10px] px-1.5 rounded"}>
                        Score: {currentAnalysis.macroScore.toFixed(2)} (W: {(currentAnalysis.weights.macro * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <ul className="text-secondary list-disc list-inside pl-2 space-y-0.5">
                      {details.calendar?.slice(0, 3).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Sentiment Engine */}
                  <div>
                    <div className="flex justify-between items-center font-mono font-bold mb-1">
                      <span className="text-white">5. Sentiment Engine</span>
                      <span className={getScoreBgClass(currentAnalysis.sentimentScore) + " text-[10px] px-1.5 rounded"}>
                        Score: {currentAnalysis.sentimentScore.toFixed(2)} (W: {(currentAnalysis.weights.sentiment * 100).toFixed(0)}%)
                      </span>
                    </div>
                    <ul className="text-secondary list-disc list-inside pl-2 space-y-0.5">
                      {details.sentiment?.slice(0, 3).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>
                </div>

              </div>
            )}

            {currentAnalysis && rightPanelTab === "intelligence" && (
              <div className="space-y-4 text-xs font-mono">
                {/* Logical Contradictions Alert */}
                {currentAnalysis.marketState?.contradictions && currentAnalysis.marketState.contradictions.length > 0 && (
                  <div className="bg-primary/5 border border-primary/20 rounded p-3 text-secondary">
                    <span className="font-bold text-primary block uppercase tracking-wider mb-1">Divergencias en el Mercado:</span>
                    <ul className="list-disc list-inside space-y-1">
                      {currentAnalysis.marketState.contradictions.map((c: any, i: number) => (
                        <li key={i} className="text-white">
                          <strong className="text-primary">[{c.severity}]</strong> {c.description}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Dominant Hypothesis */}
                {currentAnalysis.hypotheses && currentAnalysis.hypotheses.length > 0 && (
                  <div className="space-y-4">
                    <div className="bg-background/80 p-4 rounded border border-primary/30">
                      <div className="flex justify-between items-center mb-1.5">
                        <span className="text-[10px] text-primary uppercase tracking-widest font-bold">Hipótesis Dominante</span>
                        <span className="text-xs bg-primary/20 text-primary font-bold px-2 py-0.5 rounded border border-primary/30">
                          {(currentAnalysis.hypotheses[0].probability * 100).toFixed(0)}% Probabilidad
                        </span>
                      </div>
                      <h4 className="text-white font-bold text-sm mb-1">{currentAnalysis.hypotheses[0].title}</h4>
                      <p className="text-secondary text-xs leading-relaxed mb-3">{currentAnalysis.hypotheses[0].description}</p>

                      {/* Evidence For */}
                      <div className="space-y-2 mt-3 border-t border-border-gray pt-3">
                        <span className="text-bullish font-bold text-[10px] uppercase block tracking-wider">Evidencia A Favor:</span>
                        <ul className="space-y-1.5">
                          {currentAnalysis.hypotheses[0].evidenceFor.map((ev: any, idx: number) => (
                            <li key={idx} className="text-secondary flex items-start gap-1">
                              <span className="text-bullish">✓</span>
                              <div>
                                <strong className="text-white">[{ev.factor}]</strong>: {ev.description}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Evidence Against */}
                      {currentAnalysis.hypotheses[0].evidenceAgainst.length > 0 && (
                        <div className="space-y-2 mt-3 border-t border-border-gray pt-3">
                          <span className="text-bearish font-bold text-[10px] uppercase block tracking-wider">Evidencia En Contra:</span>
                          <ul className="space-y-1.5">
                            {currentAnalysis.hypotheses[0].evidenceAgainst.map((ev: any, idx: number) => (
                              <li key={idx} className="text-secondary flex items-start gap-1">
                                <span className="text-bearish">✗</span>
                                <div>
                                  <strong className="text-white">[{ev.factor}]</strong>: {ev.description}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Invalidation Conditions */}
                      <div className="space-y-2 mt-3 border-t border-border-gray pt-3">
                        <span className="text-white font-bold text-[10px] uppercase block tracking-wider">Condiciones de Invalidación:</span>
                        <ul className="space-y-1">
                          {currentAnalysis.hypotheses[0].invalidationConditions.map((cond: any, idx: number) => (
                            <li key={idx} className="text-secondary flex items-start gap-1">
                              <span className="text-secondary">•</span>
                              <div>
                                {cond.description} {cond.value !== "supportLevel" && cond.value !== "resistanceLevel" && cond.value !== "breakoutBound" && cond.value !== "recentSwingHigh" && `(Umbral: ${cond.value})`}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* Alternative Hypotheses */}
                    {currentAnalysis.hypotheses.length > 1 && (
                      <div className="bg-background/30 p-3 rounded border border-border-gray space-y-3">
                        <span className="text-[10px] text-secondary uppercase tracking-widest font-bold block">Hipótesis Alternativas Evaluadas</span>
                        <div className="space-y-2">
                          {currentAnalysis.hypotheses.slice(1).map((h: any, idx: number) => (
                            <div key={idx} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-white font-semibold">{h.title}</span>
                                <span className="text-secondary">{(h.probability * 100).toFixed(0)}%</span>
                              </div>
                              <div className="w-full bg-surface-container h-1.5 rounded overflow-hidden">
                                <div className="bg-primary/50 h-full" style={{ width: `${h.probability * 100}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

      </main>

      {/* Tabs and learning engine (12 cols) */}
      <footer className="p-6 border-t border-border-gray bg-surface-container/10">
        <div className="terminal-panel p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-border-gray pb-2">
            <div className="flex gap-2">
              <button
                onClick={() => setActiveTab("calendar")}
                className={`px-4 py-2 text-sm font-mono font-bold rounded-t ${
                  activeTab === "calendar"
                    ? "border-b-2 border-primary text-primary"
                    : "text-secondary hover:text-white"
                }`}
              >
                ECONOMIC CALENDAR
              </button>
              <button
                onClick={() => setActiveTab("news")}
                className={`px-4 py-2 text-sm font-mono font-bold rounded-t ${
                  activeTab === "news"
                    ? "border-b-2 border-primary text-primary"
                    : "text-secondary hover:text-white"
                }`}
              >
                NEWS STREAM
              </button>
              <button
                onClick={() => setActiveTab("correlation")}
                className={`px-4 py-2 text-sm font-mono font-bold rounded-t ${
                  activeTab === "correlation"
                    ? "border-b-2 border-primary text-primary"
                    : "text-secondary hover:text-white"
                }`}
              >
                CORRELATION MATRIX
              </button>
              <button
                onClick={() => setActiveTab("learning")}
                className={`px-4 py-2 text-sm font-mono font-bold rounded-t ${
                  activeTab === "learning"
                    ? "border-b-2 border-primary text-primary"
                    : "text-secondary hover:text-white"
                }`}
              >
                LEARNING ENGINE & BACKTESTING
              </button>
            </div>

            {/* Backtest Action button */}
            <div className="flex items-center gap-3">
              {backtestStatus && <span className="text-xs text-primary font-mono">{backtestStatus}</span>}
              <button
                onClick={handleRunBacktest}
                disabled={isBacktesting}
                className="bg-primary text-background hover:bg-cyan-400 disabled:opacity-50 text-xs font-mono font-bold px-4 py-2 rounded flex items-center gap-2 cursor-pointer transition shadow glow-cyan"
              >
                <Play className="w-3.5 h-3.5 fill-background" /> SIMULAR OPERACIONES & APRENDER
              </button>
            </div>
          </div>

          {/* Tab content panel */}
          <div className="min-h-[220px] max-h-[300px] overflow-y-auto">
            {/* Calendar Tab */}
            {activeTab === "calendar" && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {currentAnalysis?.calendarSignals.events.map((ev, i) => (
                  <div key={i} className="p-3 bg-surface rounded border border-border-gray flex flex-col justify-between h-[90px]">
                    <div className="flex justify-between items-start">
                      <span className="text-[10px] font-mono text-secondary">{ev.country} - Economic Event</span>
                      <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                        ev.impact === "HIGH" ? "bg-bearish/10 text-bearish" : "bg-outline-variant/30 text-secondary"
                      }`}>{ev.impact}</span>
                    </div>
                    <span className="text-xs font-bold text-white line-clamp-1">{ev.indicator}</span>
                    <div className="flex justify-between items-center text-xs font-mono">
                      <span className="text-secondary">ACT: <strong className="text-white">{ev.actual ?? "PENDING"}</strong></span>
                      <span className="text-secondary">FOR: <strong className="text-white">{ev.forecast ?? "N/A"}</strong></span>
                      <span className="text-secondary">PREV: <strong className="text-white">{ev.previous ?? "N/A"}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* News Tab */}
            {activeTab === "news" && (
              <div className="space-y-3">
                {currentAnalysis?.newsSignals.articles.map((art, i) => (
                  <div key={i} className="p-3 bg-surface rounded border border-border-gray flex justify-between items-center gap-4">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono bg-primary-container px-1.5 py-0.5 rounded text-primary">{art.source}</span>
                        <span className="text-[10px] text-secondary font-mono">{new Date(art.timestamp).toLocaleTimeString()}</span>
                      </div>
                      <span className="text-sm font-semibold text-white">{art.title}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                        art.sentiment > 0.1 ? "bg-bullish/10 text-bullish" : art.sentiment < -0.1 ? "bg-bearish/10 text-bearish" : "bg-outline-variant/30 text-secondary"
                      }`}>
                        Sent: {art.sentiment > 0 ? "+" : ""}{art.sentiment.toFixed(1)}
                      </span>
                      <span className="text-xs text-secondary font-mono">Impact: <strong className="text-white">{art.impact}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Correlation Tab */}
            {activeTab === "correlation" && (
              <div className="flex flex-col md:flex-row gap-6 items-center">
                <div className="w-full md:w-2/3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {currentAnalysis && Object.entries(currentAnalysis.correlationSignals.matrix).map(([asset, coeff], i) => (
                    <div key={i} className="p-3 bg-surface rounded border border-border-gray flex flex-col items-center justify-center gap-1">
                      <span className="text-xs font-mono text-secondary">{asset}</span>
                      <span className={`text-lg font-bold font-mono ${
                        coeff > 0.5 ? "text-bullish" : coeff < -0.5 ? "text-bearish" : "text-white"
                      }`}>
                        {coeff > 0 ? "+" : ""}{coeff.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="w-full md:w-1/3 text-xs text-secondary space-y-2 font-mono border-l border-border-gray pl-4">
                  <span className="text-white font-bold block mb-1">INTERPRETACIÓN DE CORRELACIONES:</span>
                  <p>• Los coeficientes superiores a +0.50 implican alineación direccional positiva típica.</p>
                  <p>• Los coeficientes inferiores a -0.50 implican fuerzas de cobertura o contrarias (ej. DXY).</p>
                  <p className="text-primary font-bold">El scoring evalúa si las cotizaciones reales respetan o rompen estas correlaciones estructurales.</p>
                </div>
              </div>
            )}

            {/* Learning Engine & Backtesting Tab */}
            {activeTab === "learning" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                
                {/* Performance stats (4 cols) */}
                <div className="lg:col-span-4 grid grid-cols-2 gap-3 font-mono">
                  <div className="p-3 bg-surface rounded border border-border-gray">
                    <span className="text-[10px] text-secondary block">SHARPE RATIO</span>
                    <strong className="text-lg text-white">{(metricsData?.metrics?.sharpeRatio ?? 1.82).toFixed(2)}</strong>
                  </div>
                  <div className="p-3 bg-surface rounded border border-border-gray">
                    <span className="text-[10px] text-secondary block">WIN RATE</span>
                    <strong className="text-lg text-bullish">{((metricsData?.metrics?.winRate ?? 0.585) * 100).toFixed(1)}%</strong>
                  </div>
                  <div className="p-3 bg-surface rounded border border-border-gray">
                    <span className="text-[10px] text-secondary block">MAX DRAWDOWN</span>
                    <strong className="text-lg text-bearish">-{((metricsData?.metrics?.maxDrawdown ?? 0.084) * 100).toFixed(1)}%</strong>
                  </div>
                  <div className="p-3 bg-surface rounded border border-border-gray">
                    <span className="text-[10px] text-secondary block">PROFIT FACTOR</span>
                    <strong className="text-lg text-white">{(metricsData?.metrics?.profitFactor ?? 1.68).toFixed(2)}</strong>
                  </div>
                </div>

                {/* Model Weights distribution bars (8 cols) */}
                {currentAnalysis && (
                  <div className="lg:col-span-8 flex flex-col gap-2">
                    <span className="text-xs text-secondary font-mono uppercase tracking-wider">Ponderaciones Actuales del Scoring (Ajuste Dinámico):</span>
                    <div className="grid grid-cols-2 md:grid-cols-7 gap-3 font-mono text-[10px] mt-1">
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">Technical</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.tech * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.tech * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">Trend</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.trend * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.trend * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">PriceAction</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.priceAction * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.priceAction * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">News</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.news * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.news * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">Macro</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.macro * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.macro * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">Sentiment</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.sentiment * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.sentiment * 100).toFixed(0)}%</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-secondary text-center">Correlation</span>
                        <div className="w-full bg-background/50 h-2 rounded overflow-hidden">
                          <div className="bg-primary h-full" style={{ width: `${currentAnalysis.weights.correlation * 100}%` }} />
                        </div>
                        <span className="text-white text-center">{(currentAnalysis.weights.correlation * 100).toFixed(0)}%</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Paper Trading Panel */}
                <div className="lg:col-span-12 border-t border-border-gray pt-4 mt-2">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
                    <div>
                      <h4 className="text-white font-bold text-sm flex items-center gap-2">
                        <Activity className="w-4 h-4 text-primary" /> Panel de Control de Paper Trading (Simulado)
                      </h4>
                      <p className="text-xs text-secondary">Registra operaciones basadas en la hipótesis cuantitativa dominante y evalúa su aprendizaje en modo observe_only.</p>
                    </div>

                    {/* Quick registration buttons for selected scenario */}
                    {analysisData?.scenarios && (
                      <div className="flex gap-2">
                        <button
                          onClick={async () => {
                            const scen = analysisData.scenarios[selectedScenario];
                            setTradeMessage("Registrando operación...");
                            const res = await openPaperTradeAction(
                              analysisData.analysis.id,
                              scen.direction,
                              scen.entryPrice,
                              scen.stopLoss,
                              scen.takeProfit
                            );
                            if (res.success) {
                              setTradeMessage("Operación abierta exitosamente.");
                              await loadPaperTrades();
                            } else {
                              setTradeMessage(`Error: ${res.error}`);
                            }
                            setTimeout(() => setTradeMessage(""), 5000);
                          }}
                          className="bg-primary/20 text-primary border border-primary/30 hover:bg-primary hover:text-background text-xs font-mono font-bold px-3 py-1.5 rounded transition cursor-pointer"
                        >
                          Abrir Paper Trade ({selectedScenario.toUpperCase()})
                        </button>
                      </div>
                    )}
                  </div>

                  {tradeMessage && (
                    <div className="text-xs text-primary font-mono mb-3 bg-primary/5 border border-primary/20 p-2 rounded">
                      {tradeMessage}
                    </div>
                  )}

                  {/* Trades table */}
                  <div className="overflow-x-auto bg-background/30 rounded border border-border-gray">
                    <table className="w-full text-left font-mono text-[11px]">
                      <thead>
                        <tr className="bg-surface border-b border-border-gray text-secondary uppercase text-[10px]">
                          <th className="p-2.5">Par</th>
                          <th className="p-2.5">Timeframe</th>
                          <th className="p-2.5">Dir</th>
                          <th className="p-2.5">Entrada</th>
                          <th className="p-2.5">SL / TP</th>
                          <th className="p-2.5">Cierre</th>
                          <th className="p-2.5">Resultado</th>
                          <th className="p-2.5">PnL (Pips)</th>
                          <th className="p-2.5">Motivo Fallo</th>
                          <th className="p-2.5">Acciones / Sugerencias de Aprendizaje</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-gray text-white">
                        {paperTrades.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="p-4 text-center text-secondary">
                              No hay operaciones simuladas registradas todavía. Usa el botón de arriba para abrir una.
                            </td>
                          </tr>
                        ) : (
                          paperTrades.map((trade) => (
                            <tr key={trade.id} className="hover:bg-surface/30">
                              <td className="p-2.5 font-bold">{trade.pair.replace("_", "/")}</td>
                              <td className="p-2.5 text-secondary">{trade.timeframe}</td>
                              <td className="p-2.5">
                                <span className={`font-bold ${trade.direction === "BULL" ? "text-bullish" : trade.direction === "BEAR" ? "text-bearish" : "text-secondary"}`}>
                                  {trade.direction}
                                </span>
                              </td>
                              <td className="p-2.5">{trade.entryPrice.toFixed(trade.pair.includes("JPY") ? 2 : 5)}</td>
                              <td className="p-2.5 text-secondary">
                                SL: {trade.stopLoss.toFixed(trade.pair.includes("JPY") ? 2 : 5)}<br/>
                                TP: {trade.takeProfit1.toFixed(trade.pair.includes("JPY") ? 2 : 5)}
                              </td>
                              <td className="p-2.5">
                                {trade.closePrice ? trade.closePrice.toFixed(trade.pair.includes("JPY") ? 2 : 5) : "-"}
                              </td>
                              <td className="p-2.5">
                                <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                                  trade.result === "WIN" ? "bg-bullish/15 text-bullish" :
                                  trade.result === "LOSS" ? "bg-bearish/15 text-bearish" :
                                  "bg-surface text-secondary"
                                }`}>
                                  {trade.result}
                                </span>
                              </td>
                              <td className={`p-2.5 font-bold ${trade.pnlPips > 0 ? "text-bullish" : trade.pnlPips < 0 ? "text-bearish" : "text-secondary"}`}>
                                {trade.pnlPips > 0 ? "+" : ""}{trade.pnlPips.toFixed(1)}
                              </td>
                              <td className="p-2.5 text-secondary max-w-[120px] truncate" title={trade.failureReason ?? ""}>
                                {trade.failureReason || "-"}
                              </td>
                              <td className="p-2.5 max-w-[280px]">
                                {trade.status === "OPEN" ? (
                                  <div className="flex gap-1.5">
                                    <button
                                      onClick={async () => {
                                        setTradeMessage("Cerrando operación con precio actual...");
                                        const res = await closePaperTradeAction(trade.id, currentPrice);
                                        if (res.success) {
                                          setTradeMessage("Operación cerrada.");
                                          await loadPaperTrades();
                                        } else {
                                          setTradeMessage(`Error: ${res.error}`);
                                        }
                                        setTimeout(() => setTradeMessage(""), 5000);
                                      }}
                                      className="bg-bearish/20 hover:bg-bearish hover:text-white border border-bearish/30 text-[10px] px-2 py-0.5 rounded text-bearish transition cursor-pointer"
                                    >
                                      Cerrar Manual
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-primary italic leading-tight block text-[10px]" title={trade.learningNotes ?? ""}>
                                    💡 {trade.learningNotes || "Sin sugerencias de ajuste."}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
