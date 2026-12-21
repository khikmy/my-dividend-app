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
import { ChevronDown, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { yen } from '@/components/StatCard';
import { ExpenseRow, monthKeyToDisplayLabel, parseMonthKey } from '@/lib/budget';
import { NisaSummary } from '@/lib/nisa';
import {
  ASSET_ACCOUNTS,
  AssetAccount,
  AssetBalanceRow,
  SimParams,
  buildAssetSimulation,
} from '@/lib/assetSimulation';

const PARAMS_STORAGE_KEY = 'assetSimulation.params';
const RATE_PRESETS = [3, 4, 5, 6, 7];
const DEFAULT_PARAMS: SimParams = { annualRate: 0.05, years: 30, idecoEndYear: null };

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

function accountLabel(key: AssetAccount): string {
  return ASSET_ACCOUNTS.find((a) => a.key === key)?.label ?? key;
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
    return raw ? { ...DEFAULT_PARAMS, ...JSON.parse(raw) } : DEFAULT_PARAMS;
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
  }

  useEffect(() => {
    loadBalances();
  }, []);

  const sim = useMemo(
    () => buildAssetSimulation(nisa, expenseRows, balances, currentMonthKey, params),
    [nisa, expenseRows, balances, currentMonthKey, params]
  );

  const chartData = useMemo(
    () =>
      sim.months.map((m) => ({
        m: m.monthKey,
        projected: m.projected,
        ...m.value,
        principalTotal: m.principalTotal,
        total: m.total,
      })),
    [sim]
  );

  function setRate(pctValue: number) {
    setRateText(String(pctValue));
    setParams((p) => ({ ...p, annualRate: pctValue / 100 }));
  }

  const curYear = parseMonthKey(currentMonthKey).year;
  const endLabel = monthKeyToDisplayLabel(sim.end.monthKey);
  const currentGain = sim.current.total - sim.current.principalTotal;
  const endGain = sim.end.total - sim.end.principalTotal;
  const lastKey = chartData[chartData.length - 1]?.m;
  const ratePct = Math.round(params.annualRate * 1000) / 10;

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
            <label className="block text-xs font-semibold text-slate-500 mb-1">iDeCoの拠出を続ける最後の年</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={curYear}
                max={curYear + 60}
                placeholder="期間の最後まで"
                value={params.idecoEndYear ?? ''}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  setParams((p) => ({ ...p, idecoEndYear: Number.isFinite(v) ? v : null }));
                }}
                className="w-36 border border-slate-300 rounded-lg px-3 py-2 text-sm text-right"
              />
              <span className="text-sm text-slate-600">年</span>
            </div>
          </div>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          毎月の積立: 新NISA {yen(sim.pace.nisa)}(枠が埋まったら同じ額を特定口座へ)、iDeCo {yen(sim.pace.ideco)}、
          貯金 {yen(sim.pace.savings)}。どれも資産管理の直近の実績です。貯金は利回りをかけず、引き出しも考えていません。
          旧つみたてNISAは追加投資なしで運用だけ続けます。税金・手数料は考えていません。
        </p>
      </div>

      {sim.negativeAccounts.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">
          {sim.negativeAccounts.map(accountLabel).join('・')}
          は、取り崩しを差し引くと残高がマイナスになるため0円で表示しています。下の「口座の基準データ」に、ある月末時点の残高を入れてください。
        </div>
      )}

      {/* まとめ */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <BigStat label="今の資産額" value={man(sim.current.total)} sub={`元本 ${man(sim.current.principalTotal)}`} />
        <BigStat
          label="今の含み益"
          value={man(currentGain)}
          sub={currentGain === 0 ? '評価額の入力なし' : '入力した評価額から'}
        />
        <BigStat label={`${params.years}年後の資産額`} value={man(sim.end.total)} sub={`${endLabel}・利回り${ratePct}%`} />
        <BigStat label={`${params.years}年後の運用益`} value={man(endGain)} sub={`元本 ${man(sim.end.principalTotal)}`} />
      </div>

      {/* グラフ */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm">
        <h2 className="text-base font-bold text-slate-800 mb-1">資産額の推移</h2>
        <p className="text-xs text-slate-500 mb-4">
          今月までは実績(評価額の入力がない口座は元本)、来月からは利回り{ratePct}%での予測です。点線は元本の合計。
        </p>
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
                  return `${l.replace('-', '年')}月${p?.projected ? '(予測)' : ''} 合計 ${yen(Math.round(p?.total ?? 0))}`;
                }}
                contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: 12 }}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {lastKey && lastKey > currentMonthKey && (
                <ReferenceArea x1={currentMonthKey} x2={lastKey} fill="#f1f5f9" fillOpacity={0.8} />
              )}
              <ReferenceLine
                x={currentMonthKey}
                stroke="#94a3b8"
                label={{ value: '今月', position: 'top', fontSize: 10, fill: '#64748b' }}
              />
              {ASSET_ACCOUNTS.map((a) => (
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
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 節目の表 */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <h2 className="text-base font-bold text-slate-800 mb-3">口座別の資産額</h2>
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="text-xs text-slate-500 border-b border-slate-200">
              <th className="text-left font-semibold pb-2">時点</th>
              {ASSET_ACCOUNTS.map((a) => (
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
                {ASSET_ACCOUNTS.map((a) => (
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

      <BalanceEditor balances={balances} error={balanceError} onSaved={loadBalances} />
    </div>
  );
}

/** 口座の基準データ(ある月末時点の元本・評価額)。ふだんは毎月の定期タスクが書き込むので、閉じておく */
function BalanceEditor({
  balances,
  error,
  onSaved,
}: {
  balances: AssetBalanceRow[];
  error: string | null;
  onSaved: () => Promise<void>;
}) {
  const [account, setAccount] = useState<AssetAccount>('old_nisa');
  const [monthKey, setMonthKey] = useState('');
  const [principal, setPrincipal] = useState('');
  const [marketValue, setMarketValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const toNum = (s: string) => {
    const v = parseInt(s.replace(/[,\s円]/g, ''), 10);
    return Number.isFinite(v) ? v : null;
  };

  async function save() {
    const p = account === 'nisa' ? null : toNum(principal);
    const mv = toNum(marketValue);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return setMessage('基準月を入れてください');
    if (p == null && mv == null) return setMessage('元本か評価額のどちらかを入れてください');
    setSaving(true);
    const { error } = await supabase
      .from('asset_balances')
      .upsert(
        { account, month_key: monthKey, principal: p, market_value: mv, updated_at: new Date().toISOString() },
        { onConflict: 'account,month_key' }
      );
    setSaving(false);
    if (error) return setMessage(`保存に失敗しました: ${error.message}`);
    setMessage(`${accountLabel(account)}(${monthKey.replace('-', '/')})を保存しました`);
    setPrincipal('');
    setMarketValue('');
    await onSaved();
  }

  async function remove(b: AssetBalanceRow) {
    if (!window.confirm(`${accountLabel(b.account)}(${b.month_key.replace('-', '/')})の基準データを削除しますか?`)) return;
    const { error } = await supabase.from('asset_balances').delete().eq('account', b.account).eq('month_key', b.month_key);
    if (error) return setMessage(`削除に失敗しました: ${error.message}`);
    setMessage('削除しました');
    await onSaved();
  }

  function edit(b: AssetBalanceRow) {
    setAccount(b.account);
    setMonthKey(b.month_key);
    setPrincipal(b.principal != null ? String(b.principal) : '');
    setMarketValue(b.market_value != null ? String(b.market_value) : '');
    setMessage(null);
  }

  const tableMissing = error != null && /asset_balances/.test(error);
  const [open, setOpen] = useState(false);
  const latestMonth = balances.reduce((max, b) => (b.month_key > max ? b.month_key : max), '');
  const sorted = [...balances].sort((a, b) =>
    a.month_key !== b.month_key ? (a.month_key < b.month_key ? 1 : -1) : a.account.localeCompare(b.account)
  );

  return (
    <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-800">口座の基準データ</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            毎月1日に Moneytree から前月末の値を自動で取り込みます
            {latestMonth && `(最新 ${latestMonth.replace('-', '/')}・${balances.length}件)`}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 shrink-0">
          {open ? '閉じる' : '確認・修正'}
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {error && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl px-4 py-3">
          {tableMissing
            ? '基準データのテーブルがまだありません。supabase/asset_balances.sql を Supabase の SQL Editor で実行してください。'
            : `基準データの読み込みに失敗しました: ${error}`}
        </div>
      )}

      {open && (
      <>
      <p className="text-xs text-slate-500 leading-relaxed">
        取り込みに失敗した月や、間違った値を直すときに使います。ある月末時点の元本と評価額(どちらか片方でも可)が、
        実績とシミュレーションの出発点になります。2つの基準月の間は直線でつなぎ、iDeCo・貯金は基準月より後の資産管理の実績を元本に足します。
        新NISAの元本は「NISA計画」から自動で計算するので、評価額だけ入れてください。
      </p>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">口座</label>
          <select
            value={account}
            onChange={(e) => setAccount(e.target.value as AssetAccount)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white"
          >
            {ASSET_ACCOUNTS.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">基準月(月末時点)</label>
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">元本(円)</label>
          <input
            inputMode="numeric"
            value={account === 'nisa' ? '' : principal}
            disabled={account === 'nisa'}
            placeholder={account === 'nisa' ? '自動計算' : ''}
            onChange={(e) => setPrincipal(e.target.value)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-right disabled:bg-slate-100"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">評価額(円)</label>
          <input
            inputMode="numeric"
            value={marketValue}
            onChange={(e) => setMarketValue(e.target.value)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-right"
          />
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving || tableMissing}
          className="col-span-2 md:col-span-1 px-4 py-2 rounded-lg text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? '保存中...' : '保存'}
        </button>
      </div>
      {message && <p className="text-xs text-slate-600">{message}</p>}

      {balances.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[480px]">
            <thead>
              <tr className="text-xs text-slate-500 border-b border-slate-200">
                <th className="text-left font-semibold pb-2">口座</th>
                <th className="text-left font-semibold pb-2">基準月</th>
                <th className="text-right font-semibold pb-2">元本</th>
                <th className="text-right font-semibold pb-2">評価額</th>
                <th className="pb-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((b) => (
                <tr key={`${b.account}|${b.month_key}`} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 font-semibold text-slate-700">{accountLabel(b.account)}</td>
                  <td className="py-2 text-slate-600">{b.month_key.replace('-', '/')}</td>
                  <td className="py-2 text-right">{b.principal != null ? yen(Number(b.principal)) : '-'}</td>
                  <td className="py-2 text-right">{b.market_value != null ? yen(Number(b.market_value)) : '-'}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => edit(b)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                      aria-label="編集"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(b)}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"
                      aria-label="削除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>
      )}
    </div>
  );
}
