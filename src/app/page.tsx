import React from "react";
import { getForexPairs, getPerformanceMetrics } from "@/app/actions/quantia";
import { QuantiaTerminal } from "@/components/QuantiaTerminal";

export const dynamic = "force-dynamic";

export default async function Home() {
  // Server-side initial data fetch
  const pairs = await getForexPairs();
  const metrics = await getPerformanceMetrics();

  return (
    <QuantiaTerminal
      initialPairs={pairs}
      initialMetrics={metrics}
    />
  );
}
