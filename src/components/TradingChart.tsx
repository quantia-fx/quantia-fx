"use client";

import React, { useEffect, useRef } from "react";
import { createChart, ColorType, IChartApi, ISeriesApi, PriceLineOptions, CandlestickSeries } from "lightweight-charts";
import { OhlcBarData } from "@/lib/quantia/types";

interface TradingChartProps {
  bars: OhlcBarData[];
  scenario: {
    entryPrice: number;
    stopLoss: number;
    takeProfit: number;
    direction: "BULL" | "BEAR" | "NEUTRAL";
  } | null;
}

export function TradingChart({ bars, scenario }: TradingChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<any>(null);

  // References to active price lines so we can clear them when scenario changes
  const entryLineRef = useRef<any>(null);
  const slLineRef = useRef<any>(null);
  const tpLineRef = useRef<any>(null);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    // Create chart
    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#10151d" },
        textColor: "#9eb0c4",
      },
      grid: {
        vertLines: { color: "#1b2432" },
        horzLines: { color: "#1b2432" },
      },
      width: chartContainerRef.current.clientWidth,
      height: 480,
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: "#1f2a3a",
      },
      rightPriceScale: {
        borderColor: "#1f2a3a",
      },
    });

    // Add candlestick series
    const candlestickSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#00e676",
      downColor: "#ff1744",
      borderVisible: false,
      wickUpColor: "#00e676",
      wickDownColor: "#ff1744",
    });

    chartRef.current = chart;
    seriesRef.current = candlestickSeries;

    // Handle resize
    const handleResize = () => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: chartContainerRef.current.clientWidth,
        });
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
    };
  }, []);

  // Update data when bars change
  useEffect(() => {
    if (!seriesRef.current || !bars || bars.length === 0) return;

    const formattedData = bars.map((b) => ({
      time: Math.floor(new Date(b.timestamp).getTime() / 1000) as any,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
    }));

    seriesRef.current.setData(formattedData);
    chartRef.current?.timeScale().fitContent();
  }, [bars]);

  // Update scenario price lines when selected scenario changes
  useEffect(() => {
    const series = seriesRef.current;
    if (!series || !bars || bars.length === 0) return;

    // Remove existing lines
    if (entryLineRef.current) {
      series.removePriceLine(entryLineRef.current);
      entryLineRef.current = null;
    }
    if (slLineRef.current) {
      series.removePriceLine(slLineRef.current);
      slLineRef.current = null;
    }
    if (tpLineRef.current) {
      series.removePriceLine(tpLineRef.current);
      tpLineRef.current = null;
    }

    if (!scenario) return;

    // Create Entry line (Cyan)
    entryLineRef.current = series.createPriceLine({
      price: scenario.entryPrice,
      color: "#00b0ff",
      lineWidth: 2,
      lineStyle: 2, // Dashed
      axisLabelVisible: true,
      title: `ENTRY (${scenario.direction})`,
    });

    // Create Stop Loss line (Red)
    slLineRef.current = series.createPriceLine({
      price: scenario.stopLoss,
      color: "#ff1744",
      lineWidth: 2,
      lineStyle: 2, // Dashed
      axisLabelVisible: true,
      title: "STOP LOSS",
    });

    // Create Take Profit line (Green)
    tpLineRef.current = series.createPriceLine({
      price: scenario.takeProfit,
      color: "#00e676",
      lineWidth: 2,
      lineStyle: 2, // Dashed
      axisLabelVisible: true,
      title: "TAKE PROFIT",
    });

  }, [scenario, bars]);

  return (
    <div className="w-full relative">
      <div ref={chartContainerRef} className="w-full h-[480px] rounded-lg overflow-hidden border border-border-gray" />
    </div>
  );
}
