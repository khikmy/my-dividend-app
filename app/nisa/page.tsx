'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
  Legend,
} from 'recharts';
import { ChevronDown } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { yen } from '@/components/StatCard';
import { ExpenseRow, monthKeyToDisplayLabel, parseMonthKey, toMonthKey } from '@/lib/budget';
import {
  ANNUAL_LIMIT,
  GROWTH_LABEL,
  GROWTH_LIFETIME_LIMIT,
  LIFETIME_LIMIT,
  NisaSummary,
  TSUMITATE_LABEL,
  buildNisaSummary,
  formatDuration,
  monthDiff,
} from '@/lib/nisa';
import { IDECO_LABEL, SAVINGS_LABEL } from '@/lib/assetSimulation';
import AssetSimulation from './AssetSimulation';

const COLOR_TSUMITATE = '#2f9e6b';
const COLOR_GROWTH = 'var(--chart-blue)';

/** 1,234万円 の形(グラフ・補足用) */
function man(n: number): string {
  const v = n / 10_000;
  return `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}万円`;
}

function pct(n: number, d: number): string {
  return d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '-';
}

function UsageBar({
  segments,
  limit,
  className = 'h-2.5',
}: {
  segments: { value: number; color: string; label?: string }[];
  limit: number;
  className?: string;
}) {
  return (
    <div className={`${className} w-full rounded-full bg-slate-100 overflow-hidden flex`}>
      {segments.map((s, i) => (
        <div
          key={i}
          className="flex items-center justify-center overflow-hidden whitespace-nowrap text-[10px] font-bold text-white dark:text-slate-950"
          style={{ width: `${Math.min(100, (s.value / limit) * 100)}%`, backgroundColor: s.color }}
        >
          {s.label}
        </div>
      ))}
    </div>
  );
}

function FillLine({ currentMonthKey, fullMonthKey }: { currentMonthKey: string; fullMonthKey: string | null }) {
  if (!fullMonthKey) return <span className="text-slate-400">今のペースでは上限に届きません</span>;
  return (
    <span>
      <span className="font-bold text-slate-800">{formatDuration(monthDiff(currentMonthKey, fullMonthKey))}</span>
      <span className="text-slate-500">({monthKeyToDisplayLabel(fullMonthKey)}に上限)</span>
    </span>
  );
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

/** 生涯投資枠のまとめ。押すと、つみたて・成長の内訳カードを開閉する */
function LifetimeCard({
  total,
  tsumitateTotal,
  growthTotal,
  currentMonthKey,
  fullMonthKey,
  open,
  onToggle,
}: {
  total: number;
  tsumitateTotal: number;
  growthTotal: number;
  currentMonthKey: string;
  fullMonthKey: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="w-full text-left bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4 hover:shadow-md hover:border-blue-200 transition"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-800">生涯投資枠(合計)</h2>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
          {open ? '内訳を閉じる' : 'つみたて・成長の内訳'}
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <BigStat label="累計投資額" value={yen(total)} />
        <BigStat label="利用率" value={pct(total, LIFETIME_LIMIT)} sub={`生涯上限 ${man(LIFETIME_LIMIT)}`} />
        <BigStat label="残り枠" value={yen(Math.max(0, LIFETIME_LIMIT - total))} />
        {fullMonthKey ? (
          <BigStat
            label="上限まで"
            value={formatDuration(monthDiff(currentMonthKey, fullMonthKey)).replace(/^あと/, '')}
            sub={`${monthKeyToDisplayLabel(fullMonthKey)}に上限`}
          />
        ) : (
          <BigStat label="上限まで" value="-" sub="今のペースでは届きません" />
        )}
      </div>
      <div className="space-y-2">
        <UsageBar
          className="h-5"
          limit={LIFETIME_LIMIT}
          segments={[
            { value: growthTotal, color: COLOR_GROWTH, label: man(growthTotal).replace('円', '') },
            { value: tsumitateTotal, color: COLOR_TSUMITATE, label: man(tsumitateTotal).replace('円', '') },
          ]}
        />
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          {[
            { label: '成長', value: growthTotal, color: COLOR_GROWTH },
            { label: 'つみたて', value: tsumitateTotal, color: COLOR_TSUMITATE },
            { label: '残り', value: Math.max(0, LIFETIME_LIMIT - total), color: 'var(--chart-grid)' },
          ].map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: l.color }} />
              {l.label}
              <span className="font-bold text-slate-800">{yen(l.value)}</span>
              <span className="text-slate-400">({pct(l.value, LIFETIME_LIMIT)})</span>
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

function LimitCard({
  title,
  accent,
  total,
  limit,
  limitLabel,
  remaining,
  bar,
  fill,
}: {
  title: string;
  accent: string;
  total: number;
  limit: number;
  limitLabel: string;
  remaining: number;
  bar: React.ReactNode;
  fill: React.ReactNode;
}) {
  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: accent }} />
        <h2 className="text-sm font-bold text-slate-700">{title}</h2>
      </div>
      <div>
        <div className="text-xs font-bold text-slate-500">累計投資額</div>
        <div className="text-2xl font-extrabold text-slate-900 leading-tight">{yen(total)}</div>
        <div className="text-xs text-slate-500 mt-0.5">
          {limitLabel} {man(limit)} のうち {pct(total, limit)}
        </div>
      </div>
      {bar}
      <div className="text-sm">
        <span className="text-slate-500">残り枠 </span>
        <span className="font-bold text-slate-800">{yen(remaining)}</span>
      </div>
      <div className="text-sm">{fill}</div>
    </div>
  );
}

type Tab = 'plan' | 'simulation';

export default function NisaPage() {
  const now = new Date();
  const currentMonthKey = toMonthKey(now.getFullYear(), now.getMonth() + 1);
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('plan');

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('expense_items')
        .select('month_key,region,label,amount')
        .eq('region', '投資・貯金額')
        .in('label', [TSUMITATE_LABEL, GROWTH_LABEL, IDECO_LABEL, SAVINGS_LABEL]);
      if (error) setError(error.message);
      else setRows((data ?? []) as ExpenseRow[]);
      setLoading(false);
    })();
  }, []);

  const s = useMemo(() => buildNisaSummary(rows, currentMonthKey), [rows, currentMonthKey]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-800">投資推移</h1>

      <div className="flex border-b border-slate-200 overflow-x-auto overflow-y-hidden whitespace-nowrap">
        {(
          [
            { key: 'plan', label: 'NISA計画' },
            { key: 'simulation', label: '資産推移シミュレーション' },
          ] as { key: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 sm:px-5 py-3 text-sm font-semibold border-b-2 transition flex-shrink-0 flex items-center gap-2 ${
              tab === t.key
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
          実績の読み込みに失敗しました: {error}
        </div>
      )}

      {loading ? (
        <div className="py-20 text-center text-slate-400 text-sm">読み込み中...</div>
      ) : tab === 'plan' ? (
        <NisaPlan s={s} />
      ) : (
        <AssetSimulation nisa={s} expenseRows={rows} currentMonthKey={currentMonthKey} />
      )}
    </div>
  );
}

function NisaPlan({ s }: { s: NisaSummary }) {
  const [showBreakdown, setShowBreakdown] = useState(false);

  const chartData = useMemo(
    () =>
      [...s.actual, ...s.projection].map((m) => ({
        m: m.monthKey,
        growth: m.growthCum,
        tsumitate: m.tsumitateCum,
        projected: m.projected,
        planned: m.planned,
      })),
    [s]
  );

  const curYear = parseMonthKey(s.currentMonthKey).year;
  const lastChartKey = chartData[chartData.length - 1]?.m;
  let runningTotal = 0;

  return (
    <div className="space-y-6">
      <LifetimeCard
        total={s.total}
        tsumitateTotal={s.tsumitateTotal}
        growthTotal={s.growthTotal}
        currentMonthKey={s.currentMonthKey}
        fullMonthKey={s.lifetimeFullMonthKey}
        open={showBreakdown}
        onToggle={() => setShowBreakdown((v) => !v)}
      />

      {showBreakdown && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <LimitCard
          title="つみたて投資枠"
          accent={COLOR_TSUMITATE}
          total={s.tsumitateTotal}
          limit={LIFETIME_LIMIT}
          limitLabel="生涯上限(成長と共通)"
          remaining={Math.max(0, LIFETIME_LIMIT - s.total)}
          bar={<UsageBar limit={LIFETIME_LIMIT} segments={[{ value: s.tsumitateTotal, color: COLOR_TSUMITATE }]} />}
          fill={<FillLine currentMonthKey={s.currentMonthKey} fullMonthKey={s.lifetimeFullMonthKey} />}
        />
        <LimitCard
          title="成長投資枠"
          accent={COLOR_GROWTH}
          total={s.growthTotal}
          limit={GROWTH_LIFETIME_LIMIT}
          limitLabel="成長の上限"
          remaining={Math.max(0, Math.min(GROWTH_LIFETIME_LIMIT - s.growthTotal, LIFETIME_LIMIT - s.total))}
          bar={<UsageBar limit={GROWTH_LIFETIME_LIMIT} segments={[{ value: s.growthTotal, color: COLOR_GROWTH }]} />}
          fill={
            s.growthFullMonthKey ? (
              <FillLine currentMonthKey={s.currentMonthKey} fullMonthKey={s.growthFullMonthKey} />
            ) : s.growthAtLifetimeFull != null ? (
              <span className="text-slate-600">
                1,200万円より先に生涯枠が埋まります(その時点で約{man(s.growthAtLifetimeFull)})
              </span>
            ) : (
              <span className="text-slate-400">今のペースでは上限に届きません</span>
            )
          }
        />
      </div>
      )}

      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800 mb-4">累計投資額の推移</h2>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 22, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
              <XAxis
                dataKey="m"
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                tickFormatter={(v: string) => v.replace('-', '/')}
                minTickGap={32}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                width={56}
                domain={[0, LIFETIME_LIMIT]}
                allowDataOverflow
                ticks={[0, 3_000_000, 6_000_000, 9_000_000, 12_000_000, 15_000_000, 18_000_000]}
                tickFormatter={(v: number) => `${v / 10_000}万`}
              />
              <Tooltip
                formatter={(val: number, name: string) => [yen(val), name]}
                labelFormatter={(l: string) => {
                  const p = chartData.find((d) => d.m === l);
                  return `${l.replace('-', '年')}月${p?.planned ? '(入力値)' : p?.projected ? '(予測)' : ''}`;
                }}
                contentStyle={{ borderRadius: '12px', border: '1px solid var(--chart-grid)', fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {s.projection.length > 0 && lastChartKey && (
                <ReferenceArea x1={s.currentMonthKey} x2={lastChartKey} fill="var(--chart-forecast)" fillOpacity={0.8} />
              )}
              <ReferenceLine
                y={GROWTH_LIFETIME_LIMIT}
                stroke={COLOR_GROWTH}
                strokeDasharray="4 4"
                label={{ value: '成長 1,200万', position: 'insideTopLeft', fontSize: 10, fill: COLOR_GROWTH }}
              />
              <ReferenceLine
                y={LIFETIME_LIMIT}
                stroke="var(--chart-ink)"
                strokeDasharray="4 4"
                label={{ value: '生涯 1,800万', position: 'insideBottomLeft', fontSize: 10, fill: 'var(--chart-ink)' }}
              />
              <ReferenceLine x={s.currentMonthKey} stroke="#94a3b8" label={{ value: '今月', position: 'top', fontSize: 10, fill: 'var(--chart-label)' }} />
              <Area
                type="monotone"
                dataKey="growth"
                name="成長投資枠"
                stackId="1"
                stroke={COLOR_GROWTH}
                fill={COLOR_GROWTH}
                fillOpacity={0.35}
              />
              <Area
                type="monotone"
                dataKey="tsumitate"
                name="つみたて投資枠"
                stackId="1"
                stroke={COLOR_TSUMITATE}
                fill={COLOR_TSUMITATE}
                fillOpacity={0.35}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <h2 className="text-base font-bold text-slate-800 mb-3">年別の投資額</h2>
        <table className="w-full text-sm min-w-[560px]">
          <thead>
            <tr className="text-xs text-slate-500 border-b border-slate-200">
              <th className="text-left font-semibold pb-2">年</th>
              <th className="text-right font-semibold pb-2">つみたて</th>
              <th className="text-right font-semibold pb-2">年間枠の利用</th>
              <th className="text-right font-semibold pb-2">成長</th>
              <th className="text-right font-semibold pb-2">年間枠の利用</th>
              <th className="text-right font-semibold pb-2">合計</th>
              <th className="text-right font-semibold pb-2">累計</th>
            </tr>
          </thead>
          <tbody>
            {s.yearly.map((y) => {
              runningTotal += y.tsumitate + y.growth;
              return (
                <tr key={y.year} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 font-semibold text-slate-700">
                    {y.year}年{y.year === curYear && <span className="text-xs text-slate-400">(今月まで)</span>}
                  </td>
                  <td className="py-2 text-right">{yen(y.tsumitate)}</td>
                  <td className="py-2 text-right text-slate-500">{pct(y.tsumitate, ANNUAL_LIMIT.tsumitate)}</td>
                  <td className="py-2 text-right">{yen(y.growth)}</td>
                  <td className="py-2 text-right text-slate-500">{pct(y.growth, ANNUAL_LIMIT.growth)}</td>
                  <td className="py-2 text-right font-semibold">{yen(y.tsumitate + y.growth)}</td>
                  <td className="py-2 text-right text-slate-600">{yen(runningTotal)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
