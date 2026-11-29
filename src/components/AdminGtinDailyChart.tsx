'use client';

import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingUp } from 'lucide-react';
import type { GtinDailyCreditPoint } from '@/lib/types';

interface AdminGtinDailyChartProps {
  data: GtinDailyCreditPoint[];
  daysWindow: number;
  loading?: boolean;
  onChangeDays: (days: number) => void;
}

type SeriesKey = 'oscbr' | 'si5_global' | 'kodebar' | 'cacheHits';

const SERIES_META: Array<{
  key: SeriesKey;
  label: string;
  color: string;
  dashed?: boolean;
}> = [
  { key: 'oscbr', label: 'OSCBR API GTIN', color: '#0f4c81' },
  { key: 'si5_global', label: 'SI5 Global', color: '#0d9488' },
  { key: 'kodebar', label: 'Kodebar', color: '#d97706' },
  { key: 'cacheHits', label: 'Cache Local (Economia)', color: '#64748b', dashed: true },
];

interface CustomTooltipPayloadItem {
  dataKey?: string;
  name?: string;
  value?: number;
  color?: string;
  payload?: GtinDailyCreditPoint;
}

function DailyCreditsTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const [y, m, d] = point.date.split('-');
  const fullDate = `${d}/${m}/${y}`;

  return (
    <div className="bg-white border border-outline-variant/40 rounded-xl shadow-lg p-3 text-xs space-y-1.5 min-w-[200px]">
      <div className="flex items-center justify-between gap-3 border-b border-surface-container pb-1.5">
        <span className="font-extrabold text-on-surface">{fullDate}</span>
        <span className="font-mono font-bold text-primary">
          {point.totalApis} crédito(s) API
        </span>
      </div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-on-surface-variant font-semibold">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                style={{ backgroundColor: entry.color || '#0f4c81' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-bold text-on-surface">
              {Number(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminGtinDailyChart({
  data,
  daysWindow,
  loading = false,
  onChangeDays,
}: AdminGtinDailyChartProps) {
  const [mounted, setMounted] = useState(false);
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    oscbr: true,
    si5_global: true,
    kodebar: true,
    cacheHits: false,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  const totalOscbr = data.reduce((sum, d) => sum + d.oscbr, 0);
  const totalSi5 = data.reduce((sum, d) => sum + d.si5_global, 0);
  const totalKodebar = data.reduce((sum, d) => sum + d.kodebar, 0);
  const totalCache = data.reduce((sum, d) => sum + d.cacheHits, 0);
  const totalExternals = totalOscbr + totalSi5 + totalKodebar;

  const toggleSeries = (key: SeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const hasAny = Object.values(next).some(Boolean);
      return hasAny ? next : prev;
    });
  };

  return (
    <div className="p-4 sm:p-5 rounded-xl bg-surface-container-low border border-outline-variant/30 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-primary shrink-0" />
            <h4 className="font-extrabold text-sm text-on-surface">
              Consumo Diário de Créditos das APIs GTIN (api_logs)
            </h4>
          </div>
          <p className="text-[11px] text-on-surface-variant">
            {totalExternals} crédito(s) consumido(s) nos últimos {daysWindow} dias
            <span aria-hidden="true"> · </span>
            OSCBR: {totalOscbr}
            <span aria-hidden="true"> · </span>
            SI5: {totalSi5}
            <span aria-hidden="true"> · </span>
            Kodebar: {totalKodebar}
            <span aria-hidden="true"> · </span>
            Cache poupado: {totalCache}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor de Período */}
          <div className="inline-flex items-center p-1 rounded-lg bg-white border border-outline-variant/30">
            {[7, 14, 30].map((days) => (
              <button
                key={days}
                type="button"
                disabled={loading}
                onClick={() => onChangeDays(days)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  daysWindow === days
                    ? 'bg-primary text-white'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Filtros interativos de séries */}
      <div className="flex flex-wrap items-center gap-2">
        {SERIES_META.map((series) => {
          const active = visibleSeries[series.key];
          return (
            <button
              key={series.key}
              type="button"
              onClick={() => toggleSeries(series.key)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                active
                  ? 'bg-white border-outline-variant/50 text-on-surface shadow-sm'
                  : 'bg-surface-container text-on-surface-variant border-transparent opacity-60 hover:opacity-90'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: series.color }}
              />
              <span>{series.label}</span>
            </button>
          );
        })}
      </div>

      {/* Área do Gráfico Recharts */}
      <div className="w-full h-[280px] bg-white rounded-xl border border-outline-variant/20 p-3">
        {!mounted ? (
          <div className="w-full h-full flex items-center justify-center text-xs text-on-surface-variant">
            Carregando gráfico de consumo...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<DailyCreditsTooltip />} />

              {visibleSeries.oscbr && (
                <Line
                  type="monotone"
                  dataKey="oscbr"
                  name="OSCBR API GTIN"
                  stroke="#0f4c81"
                  strokeWidth={2.5}
                  dot={{ r: 3, strokeWidth: 2, fill: '#ffffff' }}
                  activeDot={{ r: 5 }}
                />
              )}
              {visibleSeries.si5_global && (
                <Line
                  type="monotone"
                  dataKey="si5_global"
                  name="SI5 Global"
                  stroke="#0d9488"
                  strokeWidth={2.5}
                  dot={{ r: 3, strokeWidth: 2, fill: '#ffffff' }}
                  activeDot={{ r: 5 }}
                />
              )}
              {visibleSeries.kodebar && (
                <Line
                  type="monotone"
                  dataKey="kodebar"
                  name="Kodebar"
                  stroke="#d97706"
                  strokeWidth={2.5}
                  dot={{ r: 3, strokeWidth: 2, fill: '#ffffff' }}
                  activeDot={{ r: 5 }}
                />
              )}
              {visibleSeries.cacheHits && (
                <Line
                  type="monotone"
                  dataKey="cacheHits"
                  name="Cache Local"
                  stroke="#64748b"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 2.5, fill: '#64748b' }}
                  activeDot={{ r: 4.5 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
