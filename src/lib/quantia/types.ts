// Centralized Types for QUANTIA FX

export interface OhlcBarData {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  spread: number; // spread in pips
  atr: number;    // pre-computed ATR
}

export interface TickData {
  timestamp: Date;
  price: number;
  volume: number;
  spread: number;
}

export interface ForexPairDef {
  symbol: string;
  name: string;
  baseAsset: string;
  quoteAsset: string;
  pipDecimal: number;
  isActive: boolean;
}

// 1. Market Data Engine Interface
export interface MarketDataProvider {
  getHistoricalBars(pair: string, timeframe: string, limit: number): Promise<OhlcBarData[]>;
  getLatestTick(pair: string): Promise<TickData>;
}

export interface MacroAssetProvider {
  getHistoricalAssetBars(asset: string, timeframe: string, limit: number): Promise<OhlcBarData[]>;
}

// 2. Technical Engine Outputs
export interface TechnicalSignals {
  rsi: number;
  macd: {
    line: number;
    signal: number;
    histogram: number;
  };
  ema20: number;
  ema50: number;
  sma200: number;
  vwap: number;
  adx: number;
  atr: number;
  bollinger: {
    upper: number;
    middle: number;
    lower: number;
  };
  ichimoku: {
    tenkan: number;
    kijun: number;
    senkouA: number;
    senkouB: number;
  };
  cci: number;
  momentum: number;
  obv: number;
  supertrend: {
    trend: "up" | "down";
    value: number;
  };
  stochastic: {
    k: number;
    d: number;
  };
  score: number; // -1.0 to +1.0
  explanation: string[];
}

// 3. Trend Engine Outputs
export interface TrendSignals {
  structure: "BULLISH" | "BEARISH" | "SIDEWAYS";
  swings: {
    type: "HH" | "HL" | "LH" | "LL";
    price: number;
    timestamp: Date;
  }[];
  breakout: "UP" | "DOWN" | "NONE";
  channel: {
    upperLine: number;
    lowerLine: number;
    slope: number; // pips per bar
    r2: number;
    stdDev: number;
    channelStrength: number;
    isBreakout: boolean;
  } | null;
  isConsolidating: boolean;
  score: number; // -1.0 to +1.0
  explanation: string[];
}

// 4. Price Action Engine Outputs
export interface OrderBlock {
  type: "BULLISH" | "BEARISH";
  topPrice: number;
  bottomPrice: number;
  timestamp: Date;
  status: "valid" | "mitigated" | "invalidated" | "weak";
}

export interface FvgZone {
  type: "BULLISH" | "BEARISH";
  topPrice: number;
  bottomPrice: number;
  timestamp: Date;
  isFilled: boolean;
  gapSizePips: number;
  distancePips: number;
}

export interface PriceActionSignals {
  patterns: string[]; // e.g., ["Pin Bar", "Bullish Engulfing"]
  orderBlocks: OrderBlock[];
  fvgs: FvgZone[];
  liquidityPools: {
    type: "BUY_SIDE" | "SELL_SIDE";
    price: number;
    description: string;
  }[];
  supplyDemandZones: {
    type: "SUPPLY" | "DEMAND";
    topPrice: number;
    bottomPrice: number;
  }[];
  score: number; // -1.0 to +1.0
  explanation: string[];
}

// 5. News Engine Outputs
export interface NewsArticleSummary {
  title: string;
  source: string;
  sentiment: number; // -1.0 to +1.0
  impact: "HIGH" | "MEDIUM" | "LOW";
  timestamp: Date;
  publishedAt: Date;
  fetchedAt: Date;
  relevance: number; // 0.0 to 1.0
  confidence: number; // 0.0 to 1.0
  decayScore: number; // 0.0 to 1.0
  summary?: string;
  justification?: string;
}

export interface NewsProvider {
  fetchRecentNews(pair: string, limit: number): Promise<NewsArticleSummary[]>;
}

export interface NewsSignals {
  score: number; // -1.0 to +1.0
  articles: NewsArticleSummary[];
  explanation: string[];
}

// 6. Calendar Engine Outputs
export interface MacroEventSummary {
  indicator: string;
  country: string;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  impact: "HIGH" | "MEDIUM" | "LOW";
  deviationScore: number; // divergence between actual and forecast
  timestamp: Date;
}

export interface CalendarSignals {
  score: number; // -1.0 to +1.0
  events: MacroEventSummary[];
  explanation: string[];
}

// 7. Correlation Engine Outputs
export interface CorrelationSignals {
  score: number; // -1.0 to +1.0 (contrarian or alignment factor)
  matrix: Record<string, number>; // asset -> correlation coefficient
  explanation: string[];
}

// 8. Sentiment Engine Outputs
export interface SentimentSignals {
  score: number; // -1.0 to +1.0
  retailLongRatio: number; // e.g. 0.65 means 65% retail longs
  cotInstitutionalNet: number; // net positions
  explanation: string[];
}

// 9. Risk Engine Outputs
export interface RiskSignals {
  overallRisk: number; // 0.0 to 1.0
  volatilityRank: "LOW" | "NORMAL" | "HIGH" | "EXTREME";
  spreadRank: "LOW" | "NORMAL" | "HIGH";
  contradictionScore: number; // 0.0 to 1.0
  warnings: string[];
  explanation: string[];
}

// 10. Scoring Engine Blended Result
export interface BlendedAnalysis {
  pair: string;
  timeframe: string;
  timestamp: Date;
  score: number; // -1.0 to +1.0
  confidence: number; // 0.0 to 1.0
  riskScore: number; // 0.0 to 1.0
  modelVersion: string;
  
  techScore: number;
  trendScore: number;
  priceActionScore: number;
  newsScore: number;
  macroScore: number;
  sentimentScore: number;
  correlationScore: number;
  
  weights: {
    tech: number;
    trend: number;
    priceAction: number;
    news: number;
    macro: number;
    sentiment: number;
    correlation: number;
  };
  
  technicalSignals: TechnicalSignals;
  trendSignals: TrendSignals;
  priceActionSignals: PriceActionSignals;
  newsSignals: NewsSignals;
  calendarSignals: CalendarSignals;
  correlationSignals: CorrelationSignals;
  sentimentSignals: SentimentSignals;
  riskSignals: RiskSignals;
  explanation: string;
  mathematicalBreakdown: string; // JSON string or text explaining math
  marketState?: MarketState;
  hypotheses?: MarketHypothesis[];
}

// 11. Scenario Engine Outputs
export interface ScenarioDetails {
  direction: "BULL" | "BEAR" | "NEUTRAL";
  probability: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  invalidationTrigger: string;
  catalysts: string[];
  risks: string[];
}

export interface ScenarioSet {
  analysisId: string;
  bull: ScenarioDetails;
  bear: ScenarioDetails;
  neutral: ScenarioDetails;
}

// 12. Learning Engine Outcomes & Weights Calibrator
export interface TradePerformance {
  scenarioId: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  direction: "BULL" | "BEAR" | "NEUTRAL";
  outcome: "HIT_TP" | "HIT_SL" | "EXPIRED" | "MANUAL_CLOSE";
  pipsProfit: number;
  timestamp: Date;
}

// 13. Market Intelligence Engine & Hypothesis Engine Types
export interface TrendState {
  structure: "BULLISH" | "BEARISH" | "SIDEWAYS";
  strength: number; // 0.0 to 1.0 (based on ADX, regression slope, and R2)
  phase: "ACCUMULATION" | "MARK_UP" | "DISTRIBUTION" | "MARK_DOWN" | "CONSOLIDATION";
  priceRelative: "ABOVE_EMA" | "BELOW_EMA" | "MEAN_REVERTING";
}

export interface VolatilityState {
  regime: "LOW" | "NORMAL" | "HIGH" | "EXTREME";
  cycle: "EXPANDING" | "CONTRACTING";
  atrRatio: number; // current ATR / historical average ATR
  bollingerWidth: number;
}

export interface LiquidityState {
  depth: "THIN" | "NORMAL" | "DEEP";
  imbalance: number; // -1.0 (sell-heavy) to +1.0 (buy-heavy)
  nearestLiquidityPools: {
    type: "BUY_SIDE" | "SELL_SIDE";
    price: number;
    distancePips: number;
  }[];
  activeGaps: {
    type: "BULLISH" | "BEARISH";
    topPrice: number;
    bottomPrice: number;
    gapSizePips: number;
  }[];
}

export interface MacroContextState {
  regime: "NEWS_DRIVEN" | "CALM" | "MACRO_EVENT_IMMINENT";
  impactLevel: "HIGH" | "MEDIUM" | "LOW";
  activeDeviations: {
    indicator: string;
    deviationScore: number;
    sentimentImpact: number;
  }[];
}

export interface InstitutionalActivityState {
  footprint: "HIGH" | "LOW" | "ACCUMULATION" | "DISTRIBUTION";
  cotNetSentiment: number; // -1.0 to +1.0
  activeOrderBlocks: {
    type: "BULLISH" | "BEARISH";
    priceLevel: number;
    isMitigated: boolean;
  }[];
}

export interface SentimentState {
  retailLongRatio: number; // 0.0 to 1.0
  newsSentimentScore: number; // -1.0 to +1.0
  correlationAlignment: number; // -1.0 to +1.0
}

export interface RiskState {
  overallRisk: number; // 0.0 to 1.0
  spreadRank: "LOW" | "NORMAL" | "HIGH";
  warnings: string[];
}

export interface ContradictionSummary {
  enginesInvolved: [string, string];
  description: string;
  severity: "LOW" | "MEDIUM" | "HIGH";
}

export interface MarketState {
  timestamp: Date;
  pair: string;
  timeframe: string;
  
  trend: TrendState;
  volatility: VolatilityState;
  liquidity: LiquidityState;
  macroContext: MacroContextState;
  institutionalActivity: InstitutionalActivityState;
  sentiment: SentimentState;
  
  risk: RiskState;
  contradictions: ContradictionSummary[];
  confidence: number; // 0.0 to 1.0 (quality and coherence of inputs)
}

export interface EvidenceItem {
  factor: string;
  sourceEngine: string;
  description: string;
  weight: number; // weight of evidence (0.0 to 1.0)
}

export interface InvalidationCondition {
  parameter: "PRICE" | "TIME" | "MACRO_RELEASE";
  condition: "ABOVE" | "BELOW" | "RELEASES" | "ELAPSED";
  value: number | string;
  description: string;
}

export interface MarketHypothesis {
  id: string; // e.g. "FED_PRICED_IN", "INSTITUTIONAL_ACCUMULATION"
  title: string;
  description: string;
  probability: number; // 0.0 to 1.0
  evidenceFor: EvidenceItem[];
  evidenceAgainst: EvidenceItem[];
  factorsUsed: string[];
  invalidationConditions: InvalidationCondition[];
}

export interface MarketIntelligenceOutput {
  pair: string;
  timeframe: string;
  timestamp: Date;
  state: MarketState;
  hypotheses: MarketHypothesis[];
}

