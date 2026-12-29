'use client';

import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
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
const FORECAST_OPACITY = 0.45;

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

function LegendItem({ color, opacity, label }: { color: string; opacity?: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-3 h-3 rounded-sm" style={{ background: color, opacity }} />
      {label}
    </span>
  );
}

export default function DividendForecast({ dividends }: { dividends: DividendRecord[] }) {
  const [params, setParams] = useState<ForecastParams>(DEFAULT_PARAMS);
  const [paramsLoaded, setParamsLoaded] = useState(false);
  const [holdings, setHoldings] = useState<StockHolding[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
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
        setAsOf(date);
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

  // 銘柄名は、アプリに登録済みの銘柄ならそちらに合わせる(Moneytree の名前は省略形のため)
  const namedHoldings = useMemo(() => {
    const names = new Map(dividends.map((d) => [d.ticker_code, d.ticker_name]));
    return holdings.map((h) => ({ ...h, ticker_name: names.get(h.ticker_code) || h.ticker_name }));
  }, [holdings, dividends]);

  const forecast = useMemo(
    () =>
      buildDividendForecast(
        namedHoldings,
        dividends.map((d) => ({ ...d, currency: d.currency ?? 'JPY' })),
        new Date().getFullYear(),
        params
      ),
    [namedHoldings, dividends, params]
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
  const usdJpy = holdings.find((h) => h.usd_jpy !== null)?.usd_jpy;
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
        <h2 className="text-base font-bold text-slate-800 mb-2">年ごとの配当({taxLabel})</h2>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mb-3">
          <LegendItem color={JP_COLOR} label="日本株" />
          <LegendItem color={US_COLOR} label="米国株" />
          <LegendItem color="#64748b" label="濃い色: 実績" />
          <LegendItem color="#64748b" opacity={FORECAST_OPACITY} label="薄い色: 予測" />
          {params.growth > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 border-t-2 border-dashed border-slate-700" />
              増配なしの場合
            </span>
          )}
        </div>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={forecast.years} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} minTickGap={12} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(v: number) => `${v / 10_000}万`}
              />
              <Tooltip
                cursor={{ fill: '#f1f5f9' }}
                content={({ active, payload }) => {
                  const y = active ? (payload?.[0]?.payload as (typeof forecast.years)[number] | undefined) : undefined;
                  if (!y) return null;
                  return (
                    <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-3 py-2 text-xs text-slate-600 space-y-0.5">
                      <div className="font-bold text-slate-900">
                        {y.year}年({kindOf(y)}) {yen(Math.round(y.total))}
                      </div>
                      <div>日本株 {yen(Math.round(y.jp))}</div>
                      <div>米国株 {yen(Math.round(y.us))}</div>
                      {y.actual > 0 && y.forecast > 0 && <div>うち受取済み {yen(Math.round(y.actual))}</div>}
                      {params.growth > 0 && y.flat !== undefined && <div>増配なしの場合 {yen(Math.round(y.flat))}</div>}
                    </div>
                  );
                }}
              />
              <Bar dataKey="jpActual" stackId="d" fill={JP_COLOR} maxBarSize={24} stroke="#fff" isAnimationActive={false} />
              <Bar dataKey="usActual" stackId="d" fill={US_COLOR} maxBarSize={24} stroke="#fff" isAnimationActive={false} />
              <Bar
                dataKey="jpForecast"
                stackId="d"
                fill={JP_COLOR}
                fillOpacity={FORECAST_OPACITY}
                maxBarSize={24}
                stroke="#fff"
                isAnimationActive={false}
              />
              <Bar
                dataKey="usForecast"
                stackId="d"
                fill={US_COLOR}
                fillOpacity={FORECAST_OPACITY}
                maxBarSize={24}
                stroke="#fff"
                isAnimationActive={false}
              />
              {params.growth > 0 && (
                <Line
                  dataKey="flat"
                  stroke="#334155"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-3 text-xs text-slate-500 space-y-1 list-disc pl-4">
          <li>
            {asOf?.replaceAll('-', '/')} 時点の保有銘柄と、直近1年の1株配当で計算しています
            {usdJpy ? `(1ドル = ${usdJpy.toFixed(2)}円で固定)` : ''}。買い増し・売却・配当の再投資は入れていません。
          </li>
          <li>実績は受け取った時の株数での金額なので、買い増しで増えた分も含みます。</li>
          {forecast.foreignTax > 0 && (
            <li>
              特定口座の米国株から引かれる米国の税金は年 約{yen(Math.round(forecast.foreignTax))}
              。確定申告の外国税額控除の対象になりますが、戻る額には限度があるため、手取りには入れていません。
            </li>
          )}
        </ul>
      </div>

      {/* 銘柄別 */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800">銘柄別の年間配当</h2>
        <p className="text-xs text-slate-500 mt-1 mb-3">
          年間配当と取得額利回りは{taxLabel}、1株配当は税引き前です。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[600px] tabular-nums">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-200 whitespace-nowrap">
                <th className="text-left font-semibold pb-2">銘柄</th>
                <th className="text-right font-semibold pb-2 pl-3">年間配当</th>
                <th className="text-right font-semibold pb-2 pl-3">取得額利回り</th>
                <th className="text-right font-semibold pb-2 pl-3">1株配当(年)</th>
                <th className="text-right font-semibold pb-2 pl-3">株数</th>
                <th className="text-right font-semibold pb-2 pl-3">取得額</th>
              </tr>
            </thead>
            <tbody>
              {forecast.stocks.map((s) => (
                <tr key={s.ticker_code} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 font-semibold text-slate-700">
                    <div className="w-28 sm:w-auto">
                      {s.ticker_name} <span className="text-xs font-normal text-slate-400">{s.ticker_code}</span>
                    </div>
                  </td>
                  <td className="py-2 pl-3 text-right font-bold">{yen(Math.round(s.annual))}</td>
                  <td className="py-2 pl-3 text-right">{pct(s.yieldOnCost)}</td>
                  <td className="py-2 pl-3 text-right">
                    {s.currency === 'USD'
                      ? `$${s.dividendPerShare.toFixed(3)}`
                      : `¥${Number(s.dividendPerShare.toFixed(2)).toLocaleString()}`}
                  </td>
                  <td className="py-2 pl-3 text-right">{s.shares.toLocaleString()}</td>
                  <td className="py-2 pl-3 text-right text-slate-600">{yen(Math.round(s.acquisition))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
