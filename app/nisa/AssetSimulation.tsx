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
import { ExpenseRow, monthKeyToDisplayLabel, parseMonthKey, shiftMonthKey, toMonthKey } from '@/lib/budget';
import { NisaSummary } from '@/lib/nisa';
import {
  ASSET_TYPES,
  CHART_START_MONTH_KEY,
  AssetType,
  AssetBalanceRow,
  SimParams,
  buildAssetSimulation,
} from '@/lib/assetSimulation';

const PARAMS_STORAGE_KEY = 'assetSimulation.params';
const RATE_PRESETS = [3, 4, 5, 6, 7];
const DEFAULT_PARAMS: SimParams = { annualRate: 0.05, years: 30, idecoEndYear: null, stopInvesting: false, stopMonthKey: null };

/** 1,234万円 / 1.2億円 の形 */
function man(n: number): string {
  if (Math.abs(n) >= 100_000_000) {
    return `${(n / 100_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 })}億円`;
  }
  return `${Math.round(n / 10_000).toLocaleString()}万円`;
}

function axisMan(v: number): string {
  return v >= 100_000_000 ? `${v / 100_000_000}億` : `${v / 10_000}万`;
}

function typeLabel(key: AssetType): string {
  return ASSET_TYPES.find((a) => a.key === key)?.label ?? key;
}

function BigStat({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="bg-slate-50 px-3 sm:px-4 py-3.5 rounded-xl border border-slate-200 min-w-0">
      <div className="text-xs font-bold text-slate-500 mb-1">{label}</div>
      <div className="text-xl sm:text-2xl font-extrabold leading-tight text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function loadParams(): SimParams {
  if (typeof window === 'undefined') return DEFAULT_PARAMS;
  try {
    const raw = window.localStorage.getItem(PARAMS_STORAGE_KEY);
    // iDeCo の拠出を続ける最後の年は画面から外したので、保存済みの値があっても期間の最後まで続ける
    return raw ? { ...DEFAULT_PARAMS, ...JSON.parse(raw), idecoEndYear: null } : DEFAULT_PARAMS;
  } catch {
    return DEFAULT_PARAMS;
  }
}

export default function AssetSimulation({
  nisa,
  expenseRows,
  currentMonthKey,
}: {
  nisa: NisaSummary;
  expenseRows: ExpenseRow[];
  currentMonthKey: string;
}) {
  const [params, setParams] = useState<SimParams>(DEFAULT_PARAMS);
  const [rateText, setRateText] = useState(String(DEFAULT_PARAMS.annualRate * 100));
  const [balances, setBalances] = useState<AssetBalanceRow[]>([]);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  // 基準データ(評価額・残高)を読む前に計算すると、貯金がマイナスになる注意などが一瞬出るので、読み終わるまで結果を出さない
  const [balancesLoaded, setBalancesLoaded] = useState(false);
  const [paramsLoaded, setParamsLoaded] = useState(false);

  useEffect(() => {
    const p = loadParams();
    setParams(p);
    setRateText(String(Math.round(p.annualRate * 1000) / 10));
    setParamsLoaded(true);
  }, []);

  useEffect(() => {
    // 保存した条件を読み込む前に初期値で上書きしない
    if (paramsLoaded) window.localStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(params));
  }, [params, paramsLoaded]);

  async function loadBalances() {
    const { data, error } = await supabase
      .from('asset_balances')
      .select('account,month_key,principal,market_value')
      .order('month_key');
    if (error) setBalanceError(error.message);
    else {
      setBalanceError(null);
      setBalances((data ?? []) as AssetBalanceRow[]);
    }
    setBalancesLoaded(true);
  }

  useEffect(() => {
    loadBalances();
  }, []);

  const sim = useMemo(
    () => buildAssetSimulation(nisa, expenseRows, balances, currentMonthKey, params),
    [nisa, expenseRows, balances, currentMonthKey, params]
  );
  // 比較用: 積立を続ける/やめるの反対側
  const stopInvesting = params.stopInvesting === true;
  const simAlt = useMemo(
    () => buildAssetSimulation(nisa, expenseRows, balances, currentMonthKey, { ...params, stopInvesting: !stopInvesting }),
    [nisa, expenseRows, balances, currentMonthKey, params, stopInvesting]
  );
  // 積立をやめる月は、今月〜予測する期間の最後の月の中から選ぶ(保存した値が範囲の外なら、近い方の端にする)
  const endMonthKey = shiftMonthKey(currentMonthKey, params.years * 12);
  const clampStop = (mk: string) => (mk < currentMonthKey ? currentMonthKey : mk > endMonthKey ? endMonthKey : mk);
  const stopMonthKey = clampStop(params.stopMonthKey ?? currentMonthKey);
  const stop = parseMonthKey(stopMonthKey);
  const altLabel = stopInvesting ? '積立を続けた場合' : `${monthKeyToDisplayLabel(stopMonthKey)}でやめた場合`;

  // グラフは開始月(固定)から描く。開始月〜先月は実績、今月から先は予測
  const chartStart = CHART_START_MONTH_KEY < currentMonthKey ? CHART_START_MONTH_KEY : currentMonthKey;
  const chartData = useMemo(
    () =>
      sim.months
        .map((m, i) => ({
          m: m.monthKey,
          projected: m.projected,
          planned: m.planned,
          ...m.value,
          principalTotal: m.principalTotal,
          total: m.total,
          // 比較の線は予測部分だけ(今月から)
          altTotal: m.monthKey >= currentMonthKey ? simAlt.months[i]?.total : undefined,
        }))
        .filter((d) => d.m >= chartStart),
    [sim, simAlt, chartStart, currentMonthKey]
  );

  function setRate(pctValue: number) {
    setRateText(String(pctValue));
    setParams((p) => ({ ...p, annualRate: pctValue / 100 }));
  }

  function setStopMonth(year: number, month: number) {
    const mk = clampStop(toMonthKey(year, month));
    // 今月を選んだときは null にして、月が変わっても「今月」のままにする
    setParams((p) => ({ ...p, stopMonthKey: mk === currentMonthKey ? null : mk }));
  }

  const curYear = parseMonthKey(currentMonthKey).year;
  const currentLabel = monthKeyToDisplayLabel(currentMonthKey);
  const currentGain = sim.current.total - sim.current.principalTotal;
  const endGain = sim.end.total - sim.end.principalTotal;
  const ratePct = Math.round(params.annualRate * 1000) / 10;
  const lastKey = chartData[chartData.length - 1]?.m;
  const hasActual = chartStart < currentMonthKey;

  if (!balancesLoaded) {
    return (
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm text-sm text-slate-500">
        資産データを読み込み中…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 条件 */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <h2 className="text-base font-bold text-slate-800">シミュレーションの条件</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">想定年間利回り</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="decimal"
                step={0.5}
                min={-20}
                max={30}
                value={rateText}
                onChange={(e) => {
                  setRateText(e.target.value);
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) setParams((p) => ({ ...p, annualRate: v / 100 }));
                }}
                className="w-24 border border-slate-300 rounded-lg px-3 py-2 text-sm text-right"
              />
              <span className="text-sm text-slate-600">%</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {RATE_PRESETS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRate(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                    ratePct === r
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {r}%
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">予測する期間</label>
            <select
              value={params.years}
              onChange={(e) => setParams((p) => ({ ...p, years: Number(e.target.value) }))}
              className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {[10, 15, 20, 25, 30, 35, 40].map((y) => (
                <option key={y} value={y}>
                  {y}年({curYear + y}年まで)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">今後の投資の積立</label>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              {[
                { stop: false, label: '続ける' },
                { stop: true, label: '途中でやめる' },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, stopInvesting: o.stop }))}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition ${
                    stopInvesting === o.stop ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {stopInvesting && (
              <div className="mt-2">
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="積立をやめる年"
                    value={stop.year}
                    onChange={(e) => setStopMonth(Number(e.target.value), stop.month)}
                    className="border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white"
                  >
                    {Array.from({ length: params.years + 1 }, (_, i) => curYear + i).map((y) => (
                      <option key={y} value={y}>
                        {y}年
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="積立をやめる月"
                    value={stop.month}
                    onChange={(e) => setStopMonth(stop.year, Number(e.target.value))}
                    className="border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1)
                      .filter((m) => clampStop(toMonthKey(stop.year, m)) === toMonthKey(stop.year, m))
                      .map((m) => (
                        <option key={m} value={m}>
                          {m}月
                        </option>
                      ))}
                  </select>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {stopMonthKey === currentMonthKey ? '今月' : monthKeyToDisplayLabel(stopMonthKey)}
                  まで積み立て、翌月からは運用だけを続けます(貯金の積立は続けます)。
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {sim.negativeTypes.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">
          {sim.negativeTypes.map(typeLabel).join('・')}
          は、取り崩しを差し引くと残高がマイナスになるため0円で表示しています。毎月1日の取り込みで残高が入ると正しくなります。
        </div>
      )}

      {/* まとめ */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <BigStat
          label={`資産額(${currentLabel}時点)`}
          value={man(sim.current.total)}
          sub={`元本 ${man(sim.current.principalTotal)}`}
        />
        <BigStat label={`運用益(${currentLabel}時点)`} value={man(currentGain)} />
        <BigStat
          label={`${params.years}年後の資産額`}
          value={man(sim.end.total)}
          sub={`${altLabel} ${man(simAlt.end.total)}`}
        />
        <BigStat label={`${params.years}年後の運用益`} value={man(endGain)} sub={`元本 ${man(sim.end.principalTotal)}`} />
      </div>

      {/* グラフ */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800 mb-4">資産額の推移</h2>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 22, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="m"
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                tickFormatter={(v: string) => v.slice(0, 4)}
                minTickGap={32}
              />
              <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} width={56} tickFormatter={axisMan} />
              <Tooltip
                formatter={(val: number, name: string) => [yen(Math.round(val)), name]}
                labelFormatter={(l: string) => {
                  const p = chartData.find((d) => d.m === l);
                  const kind = p?.planned ? '(入力値)' : p?.projected ? '(予測)' : l === currentMonthKey ? '(今月)' : '(実績)';
                  return `${l.replace('-', '年')}月${kind} 合計 ${yen(Math.round(p?.total ?? 0))}`;
                }}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {hasActual && lastKey && (
                <ReferenceArea x1={currentMonthKey} x2={lastKey} fill="#f1f5f9" fillOpacity={0.8} />
              )}
              {hasActual && (
                <ReferenceLine
                  x={currentMonthKey}
                  stroke="#94a3b8"
                  label={{ value: '今月', position: 'top', fontSize: 10, fill: '#64748b' }}
                />
              )}
              {stopInvesting && stopMonthKey > currentMonthKey && (
                <ReferenceLine
                  x={stopMonthKey}
                  stroke="#e0554a"
                  strokeDasharray="3 3"
                  label={{
                    value: '積立をやめる月',
                    // 期間の後半では、右にはみ出さないように線の左側に出す
                    position: stopMonthKey > shiftMonthKey(currentMonthKey, params.years * 6) ? 'insideTopRight' : 'insideTopLeft',
                    fontSize: 10,
                    fill: '#e0554a',
                  }}
                />
              )}
              {ASSET_TYPES.map((a) => (
                <Area
                  key={a.key}
                  type="monotone"
                  dataKey={a.key}
                  name={a.label}
                  stackId="1"
                  stroke={a.color}
                  fill={a.color}
                  fillOpacity={0.35}
                />
              ))}
              <Line
                type="monotone"
                dataKey="principalTotal"
                name="元本(合計)"
                stroke="#0f172a"
                strokeDasharray="5 4"
                strokeWidth={1.5}
                dot={false}
              />
              {/* 比較の線は「途中でやめる」のときだけ(続けた場合を出す) */}
              {stopInvesting && (
                <Line
                  type="monotone"
                  dataKey="altTotal"
                  name={`${altLabel}(合計)`}
                  stroke="#e0554a"
                  strokeDasharray="2 3"
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 節目の表 */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <h2 className="text-base font-bold text-slate-800 mb-3">種類別の資産額</h2>
        <table className="w-full text-sm min-w-[600px]">
          <thead>
            <tr className="text-xs text-slate-500 border-b border-slate-200">
              <th className="text-left font-semibold pb-2">時点</th>
              {ASSET_TYPES.map((a) => (
                <th key={a.key} className="text-right font-semibold pb-2">
                  {a.label}
                </th>
              ))}
              <th className="text-right font-semibold pb-2">合計</th>
              <th className="text-right font-semibold pb-2">元本</th>
              <th className="text-right font-semibold pb-2">運用益</th>
            </tr>
          </thead>
          <tbody>
            {[{ years: 0, month: sim.current }, ...sim.milestones].map(({ years, month }) => (
              <tr key={month.monthKey} className="border-b border-slate-100 last:border-0">
                <td className="py-2 font-semibold text-slate-700 whitespace-nowrap">
                  {years === 0 ? '今月' : `${years}年後`}
                  <span className="text-xs text-slate-400 ml-1">{month.monthKey.replace('-', '/')}</span>
                </td>
                {ASSET_TYPES.map((a) => (
                  <td key={a.key} className="py-2 text-right">
                    {man(month.value[a.key])}
                  </td>
                ))}
                <td className="py-2 text-right font-bold">{man(month.total)}</td>
                <td className="py-2 text-right text-slate-600">{man(month.principalTotal)}</td>
                <td className="py-2 text-right text-slate-600">{man(month.total - month.principalTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {balanceError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">
          口座の基準データ(評価額など)の読み込みに失敗したため、元本だけで計算しています: {balanceError}
        </div>
      )}
    </div>
  );
}
