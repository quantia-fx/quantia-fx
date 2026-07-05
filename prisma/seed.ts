import { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const adapter = new PrismaBetterSqlite3({
  url: process.env.DATABASE_URL || "file:dev.db",
});

const prisma = new PrismaClient({ adapter });

async function main() {
  console.log("Cleaning QUANTIA FX database...");
  await prisma.tradeScenario.deleteMany({});
  await prisma.analysisLog.deleteMany({});
  await prisma.ohlcBar.deleteMany({});
  await prisma.macroEvent.deleteMany({});
  await prisma.newsArticle.deleteMany({});
  await prisma.performanceMetric.deleteMany({});
  await prisma.modelConfiguration.deleteMany({});
  await prisma.forexPair.deleteMany({});

  console.log("Seeding Forex Pairs...");
  await prisma.forexPair.createMany({
    data: [
      {
        symbol: "EUR_USD",
        name: "Euro / US Dollar",
        baseAsset: "EUR",
        quoteAsset: "USD",
        pipDecimal: 4,
        isActive: true,
      },
      {
        symbol: "GBP_USD",
        name: "British Pound / US Dollar",
        baseAsset: "GBP",
        quoteAsset: "USD",
        pipDecimal: 4,
        isActive: true,
      },
      {
        symbol: "USD_JPY",
        name: "US Dollar / Japanese Yen",
        baseAsset: "USD",
        quoteAsset: "JPY",
        pipDecimal: 2,
        isActive: true,
      },
      {
        symbol: "AUD_USD",
        name: "Australian Dollar / US Dollar",
        baseAsset: "AUD",
        quoteAsset: "USD",
        pipDecimal: 4,
        isActive: true,
      },
      {
        symbol: "USD_CAD",
        name: "US Dollar / Canadian Dollar",
        baseAsset: "USD",
        quoteAsset: "CAD",
        pipDecimal: 4,
        isActive: true,
      },
      {
        symbol: "USD_CHF",
        name: "US Dollar / Swiss Franc",
        baseAsset: "USD",
        quoteAsset: "CHF",
        pipDecimal: 4,
        isActive: true,
      },
    ],
  });

  console.log("Seeding Model Configuration...");
  await prisma.modelConfiguration.create({
    data: {
      version: "v1.0.0",
      isActive: true,
      techWeight: 0.15,
      trendWeight: 0.15,
      priceActionWeight: 0.20,
      newsWeight: 0.10,
      macroWeight: 0.15,
      sentimentWeight: 0.15,
      correlationWeight: 0.10,
      description: "QUANTIA FX White-box Scoring Engine v1.0.0 - Baseline Weights",
    },
  });

  console.log("Seeding Performance Metrics...");
  await prisma.performanceMetric.create({
    data: {
      modelVersion: "v1.0.0",
      winRate: 0.585,
      sharpeRatio: 1.82,
      maxDrawdown: 0.084,
      profitFactor: 1.68,
      expectancy: 4.8, // pips
      totalTrades: 350,
    },
  });

  console.log("Seeding Macro Events...");
  const baseDate = new Date();
  await prisma.macroEvent.createMany({
    data: [
      {
        timestamp: new Date(baseDate.getTime() - 2 * 24 * 60 * 60 * 1000), // 2 days ago
        country: "USD",
        indicator: "Non-Farm Employment Change (NFP)",
        actual: 215000,
        forecast: 180000,
        previous: 165000,
        impact: "HIGH",
        sentiment: 0.8, // Positive deviation for USD
      },
      {
        timestamp: new Date(baseDate.getTime() - 1 * 24 * 60 * 60 * 1000), // 1 day ago
        country: "EUR",
        indicator: "CPI Flash Estimate y/y",
        actual: 2.4,
        forecast: 2.2,
        previous: 2.1,
        impact: "HIGH",
        sentiment: 0.6, // Higher inflation -> hawkish ECB -> EUR strength
      },
      {
        timestamp: new Date(baseDate.getTime() + 12 * 60 * 60 * 1000), // 12 hours from now
        country: "USD",
        indicator: "FED Interest Rate Decision",
        actual: null,
        forecast: 5.25,
        previous: 5.25,
        impact: "HIGH",
        sentiment: 0.0, // Pending
      },
      {
        timestamp: new Date(baseDate.getTime() + 36 * 60 * 60 * 1000), // 36 hours from now
        country: "GBP",
        indicator: "BOE Monetary Policy Summary",
        actual: null,
        forecast: 5.0,
        previous: 5.0,
        impact: "HIGH",
        sentiment: 0.0, // Pending
      },
    ],
  });

  console.log("Seeding News Articles...");
  await prisma.newsArticle.createMany({
    data: [
      {
        timestamp: new Date(baseDate.getTime() - 4 * 60 * 60 * 1000), // 4 hours ago
        title: "US Dollar Index steady above 105.00 following positive labor prints",
        content: "DXY consolidates gains as market pricing for the upcoming FOMC remains hawkish. Stronger NFP figures are still acting as a buffer for bond yields.",
        source: "Reuters",
        sentiment: 0.4,
        impact: "HIGH",
        pairs: "EUR_USD,GBP_USD,USD_JPY",
      },
      {
        timestamp: new Date(baseDate.getTime() - 8 * 60 * 60 * 1000), // 8 hours ago
        title: "ECB officials hint at potential rate cuts if inflation drops to target",
        content: "Several ECB members suggested that economic growth slowdown might prompt an early rate cut in Autumn, putting negative pressure on the Euro.",
        source: "Bloomberg",
        sentiment: -0.6,
        impact: "HIGH",
        pairs: "EUR_USD,EUR_GBP",
      },
    ],
  });

  console.log("QUANTIA FX database seeded successfully!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
