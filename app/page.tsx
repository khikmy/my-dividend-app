'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import StatCard, { yen } from '@/components/StatCard';
import {
  BudgetRow,
  ExpenseRow,
  IncomeRow,
  TaxRow,
  categoriesForMonth,
  REGIONS,
  isTaxCategory,
  buildDashboardData,
  buildExpenseTabData,
  buildCardTrend,
  TREND_CARD_LABELS,
  isTrendCard,
  isMedianBudgetMonth,
  cardMedianBudget,
  shiftMonthKey,
  parseMonthKey,
} from '@/lib/budget';

const YEAR_RANGE_START = 2020;
const YEAR_RANGE_END_OFFSET = 1;

type Tab = 'dashboard' | 'expense';

const REGION_DISPLAY_NAMES: Record<string, string> = {
  引き落とし金額: '引き落とし金額',
  '投資・貯金額': '投資・貯金額',
  共有口座: '共有口座',
};

export default function BudgetPage() {
  const now = new Date();
  const years = useMemo(() => {
    const endYear = now.getFullYear() + YEAR_RANGE_END_OFFSET;
    const arr: number[] = [];
    for (let y = YEAR_RANGE_START; y <= endYear; y++) arr.push(y);
    return arr;
  }, []);
  const months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const [budgetRows, setBudgetRows] = useState<BudgetRow[]>([]);
  const [expenseRows, setExpenseRows] = useState<ExpenseRow[]>([]);
  const [incomeRows, setIncomeRows] = useState<IncomeRow[]>([]);
  const [taxRows, setTaxRows] = useState<TaxRow[]>([]);

  const [expenseEditMode, setExpenseEditMode] = useState(false);
  const [editIncome, setEditIncome] = useState('');
  const [editItems, setEditItems] = useState<Record<string, { budget: string; expense: string }>>({});
  const [savingExpense, setSavingExpense] = useState(false);
  const [creatingNextMonth, setCreatingNextMonth] = useState(false);
  const [trendModalLabel, setTrendModalLabel] = useState<string | null>(null);


  const monthKey = `${year}-${String(month).padStart(2, '0')}`;

  const minYear = years[0];
  const maxYear = years[years.length - 1];
  const canGoPrev = !(year === minYear && month === 1);
  const canGoNext = !(year === maxYear && month === 12);
  const moveMonth = (delta: number) => {
    const idx = year * 12 + (month - 1) + delta;
    const ny = Math.floor(idx / 12);
    if (ny < minYear || ny > maxYear) return;
    setYear(ny);
    setMonth((idx % 12) + 1);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), Math.max(1800, Math.min(6000, msg.length * 90)));
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [budgetRes, expenseRes, incomeRes, taxRes] = await Promise.all([
        supabase.from('budget_items').select('*'),
        supabase.from('expense_items').select('*'),
        supabase.from('income_records').select('*'),
        supabase.from('tax_annual').select('*'),
      ]);
      if (budgetRes.error) throw budgetRes.error;
      if (expenseRes.error) throw expenseRes.error;
      if (incomeRes.error) throw incomeRes.error;
      if (taxRes.error) throw taxRes.error;
      setBudgetRows(budgetRes.data || []);
      setExpenseRows(expenseRes.data || []);
      setIncomeRows(incomeRes.data || []);
      setTaxRows(taxRes.data || []);
    } catch (err) {
      console.error('Failed to load budget data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    setExpenseEditMode(false);
    setTrendModalLabel(null);
  }, [monthKey]);

  const dashboardData = useMemo(
    () => buildDashboardData(monthKey, budgetRows, expenseRows, incomeRows, taxRows),
    [monthKey, budgetRows, expenseRows, incomeRows, taxRows]
  );
  const expenseData = useMemo(
    () => buildExpenseTabData(monthKey, budgetRows, expenseRows, incomeRows, taxRows),
    [monthKey, budgetRows, expenseRows, incomeRows, taxRows]
  );
  const cardTrend = useMemo(() => buildCardTrend(monthKey, expenseRows), [monthKey, expenseRows]);

  // 累計プール金の推移(対象年の1〜12月、計12ヶ月分)
  const poolTrend = useMemo(() => {
    const points = [];
    const targetYear = parseMonthKey(monthKey).year;
    for (let m = 1; m <= 12; m++) {
      const k = `${targetYear}-${String(m).padStart(2, '0')}`;
      const y = targetYear;
      const d = buildDashboardData(k, budgetRows, expenseRows, incomeRows, taxRows);
      points.push({
        monthKey: k,
        label: `${String(y).slice(2)}/${m}`,
        poolTotal: d.poolTotal,
        isSelected: k === monthKey,
      });
    }
    return points;
  }, [monthKey, budgetRows, expenseRows, incomeRows, taxRows]);

  const startExpenseEdit = () => {
    setEditIncome(String(expenseData.income));
    const initial: Record<string, { budget: string; expense: string }> = {};
    expenseData.items.forEach((item) => {
      initial[`${item.region}|${item.label}`] = {
        budget: String(item.budget),
        expense: item.isDefault ? '' : String(item.amount),
      };
    });
    setEditItems(initial);
    setExpenseEditMode(true);
  };

  const saveExpenseBudgetTab = async () => {
    setSavingExpense(true);
    try {
      await supabase
        .from('income_records')
        .upsert({ month_key: monthKey, amount: Number(editIncome) || 0 }, { onConflict: 'month_key' });

      for (const cat of categoriesForMonth(monthKey)) {
        const key = `${cat.region}|${cat.label}`;
        const edit = editItems[key];
        if (!edit) continue;

        if (!isTaxCategory(cat) && !(isTrendCard(cat.region, cat.label) && isMedianBudgetMonth(monthKey))) {
          await supabase.from('budget_items').upsert(
            {
              month_key: monthKey,
              region: cat.region,
              label: cat.label,
              amount: Number(edit.budget) || 0,
            },
            { onConflict: 'month_key,region,label' }
          );
        }

        if (edit.expense !== '') {
          await supabase.from('expense_items').upsert(
            {
              month_key: monthKey,
              region: cat.region,
              label: cat.label,
              amount: Number(edit.expense) || 0,
            },
            { onConflict: 'month_key,region,label' }
          );
        }
      }

      await loadAll();
      setExpenseEditMode(false);
      showToast('保存しました');
    } catch (err) {
      console.error('Failed to save expense/budget tab:', err);
      showToast('保存に失敗しました');
    } finally {
      setSavingExpense(false);
    }
  };

  const createNextMonthData = async () => {
    setCreatingNextMonth(true);
    try {
      const nextKey = shiftMonthKey(monthKey, 1);
      const nextLabel = `${nextKey.split('-')[0]}年${Number(nextKey.split('-')[1])}月`;
      const currentLabel = expenseData.monthLabel;

      const existingNextBudget = budgetRows.filter((r) => r.month_key === nextKey);
      const existingNextExpense = expenseRows.filter((r) => r.month_key === nextKey);
      const existingNextIncome = incomeRows.filter((r) => r.month_key === nextKey);

      if (existingNextBudget.length > 0 || existingNextExpense.length > 0 || existingNextIncome.length > 0) {
        showToast(`${nextLabel} の予算・支出・収入のいずれかがすでに存在するため、作成しませんでした。`);
        return;
      }

      const currentBudgetRows = budgetRows.filter((r) => r.month_key === monthKey);
      const currentIncomeRow = incomeRows.find((r) => r.month_key === monthKey);

      if (currentBudgetRows.length === 0 && !currentIncomeRow) {
        showToast(`${currentLabel} の予算・収入データが無いため、コピー元がありません。`);
        return;
      }

      for (const r of currentBudgetRows) {
        // 適用開始月以降のカード3種・共有口座の支出額は、対象月までの実績の中央値を次月の予算にする(実績は未入力のままにする)
        if (isTrendCard(r.region, r.label) && isMedianBudgetMonth(nextKey)) {
          const median = cardMedianBudget(expenseRows, nextKey, r.region, r.label);
          await supabase.from('budget_items').upsert(
            { month_key: nextKey, region: r.region, label: r.label, amount: median ? median.value : r.amount },
            { onConflict: 'month_key,region,label' }
          );
          continue;
        }
        await supabase.from('budget_items').upsert(
          { month_key: nextKey, region: r.region, label: r.label, amount: r.amount },
          { onConflict: 'month_key,region,label' }
        );
        await supabase.from('expense_items').upsert(
          { month_key: nextKey, region: r.region, label: r.label, amount: r.amount },
          { onConflict: 'month_key,region,label' }
        );
      }

      if (currentIncomeRow) {
        await supabase
          .from('income_records')
          .upsert({ month_key: nextKey, amount: currentIncomeRow.amount }, { onConflict: 'month_key' });
      }

      await loadAll();
      showToast(`${nextLabel} の予算・支出・収入データを ${currentLabel} からコピーして作成しました。`);
    } catch (err) {
      console.error('Failed to create next month data:', err);
      showToast('作成に失敗しました');
    } finally {
      setCreatingNextMonth(false);
    }
  };

  const balClass = (v: number) => (v < 0 ? 'text-red-600' : 'text-green-600');
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-800">資産管理</h1>
      </div>

      {/* 月選択 */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => moveMonth(-1)}
          disabled={!canGoPrev}
          aria-label="前月へ"
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          ‹ 前月
        </button>
        <div className="flex items-center justify-center gap-3 flex-wrap">
        <label className="text-sm font-bold text-slate-700">対象月</label>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>
        <select
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}月
            </option>
          ))}
        </select>
        </div>
        <button
          type="button"
          onClick={() => moveMonth(1)}
          disabled={!canGoNext}
          aria-label="次月へ"
          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          次月 ›
        </button>
      </div>

      {/* タブ */}
      <div className="flex border-b border-slate-200 overflow-x-auto overflow-y-hidden whitespace-nowrap">
        {(
          [
            { key: 'dashboard', label: 'ダッシュボード' },
            { key: 'expense', label: '支出' },
          ] as { key: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`px-3 sm:px-5 py-3 text-sm font-semibold border-b-2 transition flex-shrink-0 flex items-center gap-2 ${
              activeTab === t.key
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center min-h-[300px]">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      ) : (
        <>
          {activeTab === 'dashboard' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard label="収入合計" value={dashboardData.income} />
                <StatCard label="当月プール金" value={dashboardData.poolThisMonth} />
                <StatCard label="累計プール金" value={dashboardData.poolTotal} />
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
                <h2 className="text-base font-bold text-slate-800 mb-1">累計プール金の推移</h2>
                <p className="text-xs text-slate-400 mb-3">
                  {parseMonthKey(monthKey).year}年の1〜12月を表示しています(対象月: {dashboardData.monthLabel})
                </p>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={poolTrend} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid-soft)" />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--chart-grid)' }}
                      />
                      <YAxis
                        tickFormatter={(val) => `¥${(val / 10000).toLocaleString()}万`}
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--chart-grid)' }}
                        width={64}
                      />
                      <Tooltip
                        formatter={(val: number) => [yen(val), '累計プール金']}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid var(--chart-grid)',
                          boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                        }}
                      />
                      {poolTrend.some((p) => p.isSelected) && (
                        <ReferenceLine
                          x={poolTrend.find((p) => p.isSelected)?.label}
                          stroke="#e0554a"
                          strokeDasharray="4 4"
                          label={{ value: '対象月', position: 'top', fill: '#e0554a', fontSize: 11, fontWeight: 700 }}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="poolTotal"
                        stroke="var(--chart-blue)"
                        strokeWidth={2}
                        dot={<PoolTrendDot />}
                        activeDot={{ r: 6 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
                <h2 className="text-base font-bold text-slate-800 mb-3">口座別内訳</h2>
                <div className="overflow-x-auto overflow-y-hidden"><table className="w-full text-sm min-w-[280px]">
                  <thead>
                    <tr className="text-slate-400 text-xs">
                      <th className="text-left font-semibold pb-2">口座名</th>
                      <th className="text-right font-semibold pb-2">金額</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardData.accounts.map((a) => (
                      <tr key={a.name} className="border-t border-slate-100">
                        <td className="py-2.5 font-semibold text-slate-700">{a.name}</td>
                        <td className="py-2.5 text-right font-bold text-slate-800">{yen(a.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
                <p className="text-xs text-slate-400 mt-3">
                  {dashboardData.accounts[0].name}=iDeCoの支出額、SBI証券=個別株の支出額、あおぞら銀行=貯金の支出額、
                  楽天銀行=共有口座(入金-出金、0未満は0)、三菱UFJ銀行=収入からその他4口座を差し引いた額です。
                  入力はできません。収入・各支出額は「支出」タブで編集してください。
                </p>
              </div>
            </div>
          )}

          {activeTab === 'expense' && (
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
              <div className="flex flex-col gap-3">
                <h2 className="text-base font-bold text-slate-800">{expenseData.monthLabel}の収入・予算・支出</h2>
                <div className="flex justify-end gap-2 flex-wrap">
                  {!expenseEditMode && (
                    <button
                      onClick={createNextMonthData}
                      disabled={creatingNextMonth}
                      className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50"
                    >
                      次月分を作成
                    </button>
                  )}
                  {expenseEditMode && (
                    <button
                      onClick={() => setExpenseEditMode(false)}
                      className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-slate-400 hover:bg-slate-500"
                    >
                      戻る
                    </button>
                  )}
                  <button
                    onClick={() => (expenseEditMode ? saveExpenseBudgetTab() : startExpenseEdit())}
                    disabled={savingExpense}
                    className={`px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-50 ${
                      expenseEditMode ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {expenseEditMode ? '保存' : '編集'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard label="支出総額" value={dashboardData.totalExpense} />
                <StatCard label="予算総額" value={dashboardData.totalBudget} />
                <StatCard label="収支" value={dashboardData.balance} signed />
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 pb-3">
                <label className="text-sm font-bold text-slate-700">収入</label>
                {expenseEditMode ? (
                  <input
                    type="number"
                    value={editIncome}
                    onChange={(e) => setEditIncome(e.target.value)}
                    className="w-40 px-3 py-1.5 border border-slate-200 rounded-lg text-right text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                ) : (
                  <span className="text-sm font-bold text-slate-800">{yen(expenseData.income)}</span>
                )}
              </div>

              {REGIONS.map((region) => {
                const regionItems = expenseData.items.filter((i) => i.region === region);
                // 参照画面では現金の出金/入金を1行(出金−入金)にまとめる。編集画面では分けて入力する。
                const viewItems = expenseEditMode
                  ? regionItems
                  : regionItems.flatMap((i) => {
                      if (i.label === '現金入金') return [];
                      if (i.label !== '現金') return [i];
                      const dep = regionItems.find((d) => d.label === '現金入金');
                      if (!dep) return [i];
                      const depAmount = dep.isDefault ? 0 : dep.amount;
                      const amount = i.amount - depAmount;
                      const budget = i.budget - dep.budget;
                      return [{ ...i, displayLabel: '現金', amount, budget, balance: budget - amount, isDefault: i.isDefault && dep.isDefault }];
                    });
                const visibleItems = expenseEditMode ? viewItems : viewItems.filter((i) => !i.isDefault);

                const totalSourceItems = regionItems.filter((i) => !i.isDefault);
                let totalExpense: number, totalBudget: number;
                if (region === '共有口座') {
                  const w = totalSourceItems.find((i) => i.label === '支出額');
                  const dep = totalSourceItems.find((i) => i.label === '入金額');
                  const wBudget = regionItems.find((i) => i.label === '支出額');
                  const depBudget = regionItems.find((i) => i.label === '入金額');
                  totalExpense = Number(w ? w.amount : 0) - Number(dep ? dep.amount : 0);
                  totalBudget = Number(wBudget ? wBudget.budget : 0) - Number(depBudget ? depBudget.budget : 0);
                } else {
                  // 現金の入金など sign=-1 の項目は合計から差し引く
                  totalExpense = totalSourceItems.reduce((s, i) => s + i.sign * Number(i.amount), 0);
                  totalBudget = regionItems.reduce((s, i) => s + i.sign * Number(i.budget), 0);
                }
                const totalBalance = region === '共有口座' ? totalExpense - totalBudget : totalBudget - totalExpense;
                const totalLabel = region === '共有口座' ? '合計(支出-入金)' : '合計';

                return (
                  <div key={region}>
                    <h3 className="text-xs font-bold text-slate-400 mb-2 mt-2">
                      {REGION_DISPLAY_NAMES[region] || region}
                    </h3>
                    <div className="overflow-x-auto overflow-y-hidden"><table className="w-full text-sm table-fixed min-w-[420px]">
                      <colgroup>
                        <col className="w-[31%]" />
                        <col className="w-[23%]" />
                        <col className="w-[23%]" />
                        <col className="w-[23%]" />
                      </colgroup>
                      <thead>
                        <tr className="text-slate-400 text-xs">
                          <th className="text-left font-semibold pb-2">分類</th>
                          <th className="text-right font-semibold pb-2">支出実績</th>
                          <th className="text-right font-semibold pb-2">予算</th>
                          <th className="text-right font-semibold pb-2">収支</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleItems.length === 0 && !expenseEditMode && (
                          <tr>
                            <td colSpan={4} className="py-3 text-xs text-slate-400">
                              まだ実績が入力されていません(編集ボタンから入力できます)
                            </td>
                          </tr>
                        )}
                        {visibleItems.map((item) => {
                          const key = `${item.region}|${item.label}`;
                          const isTaxCat = item.region === '引き落とし金額' && item.label === '税金等';
                          const isAutoBudgetCard = isTrendCard(item.region, item.label) && isMedianBudgetMonth(monthKey);
                          const isSharedWithdraw = item.region === '共有口座' && item.label === '支出額';
                          const shownBalance = isSharedWithdraw
                            ? Number(item.amount) - Number(item.budget)
                            : item.balance;
                          return (
                            <tr key={key} className="border-t border-slate-100">
                              <td className="py-2 font-semibold text-slate-700">{item.displayLabel}</td>
                              <td className="py-2 text-right">
                                {expenseEditMode ? (
                                  <input
                                    type="number"
                                    placeholder={item.isDefault ? '未入力' : ''}
                                    value={editItems[key]?.expense ?? ''}
                                    onChange={(e) =>
                                      setEditItems((prev) => ({
                                        ...prev,
                                        [key]: { ...(prev[key] || { budget: '0', expense: '' }), expense: e.target.value },
                                      }))
                                    }
                                    className="w-full max-w-[110px] px-2 py-1 border border-slate-200 rounded-lg text-right text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                                  />
                                ) : (
                                  <span className="font-semibold text-slate-800">{yen(item.amount)}</span>
                                )}
                              </td>
                              <td className="py-2 text-right">
                                {isTaxCat ? (
                                  <span className="font-semibold text-slate-800">{yen(item.budget)}</span>
                                ) : isAutoBudgetCard ? (
                                  <button
                                    type="button"
                                    onClick={() => setTrendModalLabel(item.label)}
                                    title="押すと実績の推移グラフを表示します"
                                    className="font-semibold text-blue-600 underline decoration-dotted underline-offset-4 hover:text-blue-800"
                                  >
                                    {yen(item.budget)}
                                  </button>
                                ) : expenseEditMode ? (
                                  <input
                                    type="number"
                                    value={editItems[key]?.budget ?? ''}
                                    onChange={(e) =>
                                      setEditItems((prev) => ({
                                        ...prev,
                                        [key]: { ...(prev[key] || { budget: '0', expense: '' }), budget: e.target.value },
                                      }))
                                    }
                                    className="w-full max-w-[110px] px-2 py-1 border border-slate-200 rounded-lg text-right text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                                  />
                                ) : (
                                  <span className="font-semibold text-slate-800">{yen(item.budget)}</span>
                                )}
                              </td>
                              <td className={`py-2 text-right font-bold ${balClass(shownBalance)}`}>
                                {yen(shownBalance)}
                              </td>
                            </tr>
                          );
                        })}
                        <tr className="border-t-2 border-slate-200 font-bold">
                          <td className="py-2 text-slate-800">{totalLabel}</td>
                          <td className="py-2 text-right text-slate-800">{yen(totalExpense)}</td>
                          <td className="py-2 text-right text-slate-800">{yen(totalBudget)}</td>
                          <td className={`py-2 text-right ${balClass(totalBalance)}`}>{yen(totalBalance)}</td>
                        </tr>
                      </tbody>
                    </table></div>
                  </div>
                );
              })}

              {trendModalLabel && (() => {
                const label = trendModalLabel;
                const idx = TREND_CARD_LABELS.indexOf(label);
                const color = ['var(--chart-blue)', '#2f9e6b', '#c08f17', '#9b7bd4'][idx] ?? 'var(--chart-blue)';
                const median = cardTrend.medians[label];
                return (
                  <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    onClick={() => setTrendModalLabel(null)}
                  >
                    <div
                      className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-4 sm:p-5 shadow-xl"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-start justify-between gap-3 mb-1">
                        <h3 className="text-base font-bold text-slate-800">{label}の支出推移</h3>
                        <button
                          type="button"
                          onClick={() => setTrendModalLabel(null)}
                          className="text-sm font-bold text-slate-400 hover:text-slate-600"
                        >
                          閉じる
                        </button>
                      </div>
                      {median !== undefined && (
                        <p className="text-xs text-slate-500 mb-3">
                          点線=予算(対象月より前の実績の中央値) {yen(median)}({cardTrend.medianMonthCounts[label]}か月分)
                        </p>
                      )}
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={cardTrend.points} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid-soft)" />
                            <XAxis
                              dataKey="month"
                              tick={{ fontSize: 12 }}
                              tickLine={false}
                              axisLine={{ stroke: 'var(--chart-grid)' }}
                            />
                            <YAxis
                              tickFormatter={(val) => `¥${(val / 10000).toLocaleString()}万`}
                              tick={{ fontSize: 12 }}
                              tickLine={false}
                              axisLine={{ stroke: 'var(--chart-grid)' }}
                              width={64}
                            />
                            <Tooltip
                              formatter={(val: number) => [yen(val), label]}
                              contentStyle={{
                                borderRadius: '12px',
                                border: '1px solid var(--chart-grid)',
                                boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                              }}
                            />
                            {median !== undefined && (
                              <ReferenceLine y={median} stroke={color} strokeDasharray="5 4" strokeWidth={1.5} />
                            )}
                            <Line
                              type="monotone"
                              dataKey={label}
                              stroke={color}
                              strokeWidth={2}
                              dot={{ r: 3 }}
                              connectNulls
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900 text-white px-5 py-2.5 rounded-xl text-sm shadow-lg flex items-center gap-2 z-50 max-w-[90vw] text-center">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

function PoolTrendDot(props: any) {
  const { cx, cy, payload } = props;
  if (payload?.isSelected) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={9} fill="#e0554a" fillOpacity={0.15} />
        <circle cx={cx} cy={cy} r={5} fill="#e0554a" stroke="var(--chart-surface)" strokeWidth={2} />
      </g>
    );
  }
  return <circle cx={cx} cy={cy} r={3} fill="var(--chart-blue)" />;
}
