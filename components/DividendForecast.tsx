'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
  Legend,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import { yen } from '@/components/StatCard';
import { DividendRecord } from '@/types/database';
import { ForecastParams, StockHolding, buildDividendForecast } from '@/lib/dividendForecast';

const PARAMS_STORAGE_KEY = 'dividendForecast.params';
const GROWTH_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const YEAR_OPTIONS = [5, 10, 15, 20, 25, 30];
const DEFAULT_PARAMS: ForecastParams = { growth: 0.03, years: 10, afterTax: true };

const JP_COLOR = '#4a68c4';
const US_COLOR = '#e0654f';

/** 12.3万円 の形 */
function man(n: number): string {
  return `${(n / 10_000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万円`;
}

function pct(n: number | null): string {
  return n === null ? '-' : `${(n * 100).toFixed(1)}%`;
}

function loadParams(): ForecastParams {
  try {
    const p = { ...DEFAULT_PARAMS, ...JSON.parse(window.localStorage.getItem(PARAMS_STORAGE_KEY) ?? '{}') };
    return {
      growth: GROWTH_OPTIONS.includes(Math.round(p.growth * 100)) ? p.growth : DEFAULT_PARAMS.growth,
      years: YEAR_OPTIONS.includes(p.years) ? p.years : DEFAULT_PARAMS.years,
      afterTax: p.afterTax !== false,
    };
  } catch {
    return DEFAULT_PARAMS;
  }
}

function BigStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-slate-50 px-3 sm:px-4 py-3.5 rounded-xl border border-slate-200 min-w-0">
      <div className="text-xs font-bold text-slate-500 mb-1">{label}</div>
      <div className="text-xl sm:text-2xl font-extrabold leading-tight text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

export default function DividendForecast({ dividends }: { dividends: DividendRecord[] }) {
  const [params, setParams] = useState<ForecastParams>(DEFAULT_PARAMS);
  const [paramsLoaded, setParamsLoaded] = useState(false);
  const [holdings, setHoldings] = useState<StockHolding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setParams(loadParams());
    setParamsLoaded(true);
  }, []);

  useEffect(() => {
    // 保存した条件を読み込む前に初期値で上書きしない
    if (paramsLoaded) window.localStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(params));
  }, [params, paramsLoaded]);

  useEffect(() => {
    async function loadHoldings() {
      // 最新の保存日の行だけを使う
      const latest = await supabase.from('stock_holdings').select('as_of').order('as_of', { ascending: false }).limit(1);
      const date = latest.data?.[0]?.as_of as string | undefined;
      if (latest.error || !date) {
        setError(latest.error?.message ?? null);
        setLoading(false);
        return;
      }
      const { data, error: rowsError } = await supabase
        .from('stock_holdings')
        .select('ticker_code,ticker_name,account,currency,shares,acquisition_value,usd_jpy,dividends')
        .eq('as_of', date);
      if (rowsError) setError(rowsError.message);
      else {
        setHoldings(
          (data ?? []).map((h) => ({
            ...h,
            shares: Number(h.shares),
            acquisition_value: Number(h.acquisition_value),
            usd_jpy: h.usd_jpy === null ? null : Number(h.usd_jpy),
          })) as StockHolding[]
        );
      }
      setLoading(false);
    }
    loadHoldings();
  }, []);

  const currentYear = new Date().getFullYear();
  const forecast = useMemo(
    () =>
      buildDividendForecast(
        holdings,
        dividends.map((d) => ({ ...d, currency: d.currency ?? 'JPY' })),
        currentYear,
        params
      ),
    [holdings, dividends, currentYear, params]
  );

  if (loading) {
    return (
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm text-sm text-slate-500">
        保有銘柄を読み込み中…
      </div>
    );
  }
  if (holdings.length === 0) {
    return (
      <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">
        {error
          ? `保有銘柄を読み込めませんでした: ${error}`
          : '保有銘柄がまだ保存されていません。毎月1日の取り込みで入ります。'}
      </div>
    );
  }

  const { firstForecastYear } = forecast;
  const lastYear = firstForecastYear + params.years - 1;
  const taxLabel = params.afterTax ? '税引き後' : '税引き前';
  const kindOf = (y: { actual: number; forecast: number; year: number }) =>
    y.year < firstForecastYear ? '実績' : y.actual > 0 ? '実績+予測' : '予測';

  return (
    <div className="space-y-6">
      {/* 条件 */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800 mb-4">予測の条件</h2>
        <div className="flex flex-wrap gap-4">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-500 mb-1">増配率(年)</span>
            <select
              value={Math.round(params.growth * 100)}
              onChange={(e) => setParams((p) => ({ ...p, growth: Number(e.target.value) / 100 }))}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {GROWTH_OPTIONS.map((g) => (
                <option key={g} value={g}>
                  {g === 0 ? '0%(増配なし)' : `${g}%`}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-slate-500 mb-1">予測する期間</span>
            <select
              value={params.years}
              onChange={(e) => setParams((p) => ({ ...p, years: Number(e.target.value) }))}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={y}>
                  {y}年({firstForecastYear + y - 1}年まで)
                </option>
              ))}
            </select>
          </label>
          <div>
            <span className="block text-xs font-semibold text-slate-500 mb-1">税金</span>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              {[true, false].map((afterTax) => (
                <button
                  key={String(afterTax)}
                  type="button"
                  aria-pressed={params.afterTax === afterTax}
                  onClick={() => setParams((p) => ({ ...p, afterTax }))}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
                    params.afterTax === afterTax ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {afterTax ? '税引き後' : '税引き前'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* まとめ */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <BigStat label="今の保有での年間配当" value={man(forecast.firstYearTotal)} sub={taxLabel} />
        <BigStat label={`${lastYear}年の配当`} value={man(forecast.lastYearTotal)} sub={taxLabel} />
        <BigStat
          label={`${params.years}年間の累計`}
          value={man(forecast.cumulative)}
          sub={`${firstForecastYear}〜${lastYear}年`}
        />
        <BigStat label="取得額利回り" value={pct(forecast.yieldOnCost)} sub={`${taxLabel}・今の年間配当`} />
      </div>

      {/* グラフ */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800 mb-4">年ごとの配当({taxLabel})</h2>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={forecast.years} margin={{ top: 22, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="year" tick={{ fontSize: 10, fill: '#94a3b8' }} minTickGap={12} />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} width={48} tickFormatter={(v: number) => `${v / 10_000}万`} />
              <Tooltip
                formatter={(val: number, name: string) => [yen(Math.round(val)), name]}
                labelFormatter={(year: number) => {
                  const y = forecast.years.find((v) => v.year === year);
                  return y ? `${year}年(${kindOf(y)}) 合計 ${yen(Math.round(y.total))}` : `${year}年`;
                }}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <ReferenceArea x1={currentYear} x2={lastYear} fill="#f1f5f9" fillOpacity={0.8} />
              <ReferenceLine
                x={currentYear}
                stroke="#94a3b8"
                label={{ value: '今年', position: 'top', fontSize: 10, fill: '#64748b' }}
              />
              <Area type="monotone" dataKey="jp" name="日本株" stackId="1" stroke={JP_COLOR} fill={JP_COLOR} fillOpacity={0.35} />
              <Area type="monotone" dataKey="us" name="米国株" stackId="1" stroke={US_COLOR} fill={US_COLOR} fillOpacity={0.35} />
              {params.growth > 0 && (
                <Line
                  type="monotone"
                  dataKey="flat"
                  name="増配なしの場合(合計)"
                  stroke="#0f172a"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                  dot={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
