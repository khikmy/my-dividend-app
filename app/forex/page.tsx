'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  RefreshCw,
  PlusCircle,
  Edit2,
  Trash2,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { supabase } from '@/lib/supabase';
import { ForeignCurrencyRecord } from '@/types/database';
import { CURRENCY_TO_COUNTRY } from '@/lib/forex';
import ForexModal from '@/components/ForexModal';
import ConfirmModal from '@/components/ConfirmModal';

const COLORS = [
  'var(--chart-blue)', '#e0654f', '#2f9e6b', '#c08f17', '#a3b3e6',
  '#9b7bd4', '#4f9aa0', '#a0693a', '#6b7f3a', '#d98a7a',
  'var(--chart-indigo)', '#8d958f', 'var(--chart-teal)', '#b0a15a'
];
const PIE_TOP_N = 10;

/** レートの表示桁数。ベトナムドン等の小さいレートは桁数を増やして変化が見えるようにする */
function fmtRate(v: number): string {
  const decimals = v >= 10 ? 2 : v >= 1 ? 3 : v >= 0.1 ? 4 : 5;
  return v.toFixed(decimals);
}

const TREND_PERIODS: { key: 'rate_1m' | 'rate_3m' | 'rate_6m' | 'rate_1y'; label: string }[] = [
  { key: 'rate_1m', label: '1ヶ月前' },
  { key: 'rate_3m', label: '3ヶ月前' },
  { key: 'rate_6m', label: '6ヶ月前' },
  { key: 'rate_1y', label: '1年前' },
];

/** 現在レートと、各期間前のレートに対する騰落率を表示(円高=下落=赤、円安=上昇=緑) */
function RateTrend({ record }: { record: ForeignCurrencyRecord }) {
  const current = record.rate;
  const hasAny = TREND_PERIODS.some(({ key }) => record[key] != null);
  if (current == null || !hasAny) {
    return (
      <div className="text-[11px] text-slate-400">
        為替推移未取得（「為替レートを更新」で取得）
      </div>
    );
  }
  const fmt = fmtRate;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
      {TREND_PERIODS.map(({ key, label }) => {
        const past = record[key];
        if (past == null || past <= 0) {
          return (
            <span key={key} className="text-slate-400">
              {label} -
            </span>
          );
        }
        const rate = ((current - past) / past) * 100;
        const color = rate > 0 ? 'text-green-600' : rate < 0 ? 'text-red-600' : 'text-slate-500';
        return (
          <span key={key} className="text-slate-500" title={`${label}のレート ${fmt(past)} JPY`}>
            {label}比{' '}
            <span className={`font-semibold ${color}`}>
              {rate >= 0 ? '+' : ''}
              {rate.toFixed(1)}%
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** 月次の為替推移を折れ線グラフで表示 */
function RateHistoryChart({ record }: { record: ForeignCurrencyRecord }) {
  const data = record.rate_history ?? [];
  if (data.length < 2) {
    return (
      <div className="text-xs text-slate-400 py-6 text-center">
        月次の為替推移がありません（「為替レートを更新」で取得）
      </div>
    );
  }
  return (
    <div className="h-48 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
          <XAxis
            dataKey="m"
            tick={{ fontSize: 10, fill: '#94a3b8' }}
            tickFormatter={(v: string) => v.slice(2).replace('-', '/')}
            minTickGap={24}
          />
          <YAxis
            domain={['auto', 'auto']}
            tick={{ fontSize: 10, fill: '#94a3b8' }}
            width={52}
            tickFormatter={(v: number) => (v >= 100 ? v.toFixed(0) : fmtRate(v))}
          />
          <Tooltip
            formatter={(val: number) => [`${fmtRate(val)} JPY`, `1 ${record.currency}`]}
            labelFormatter={(l: string) => `${l.replace('-', '年')}月末`}
            contentStyle={{ borderRadius: '12px', border: '1px solid var(--chart-grid)', fontSize: 12 }}
          />
          <Line type="monotone" dataKey="r" stroke="var(--chart-blue)" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function ForexPage() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'list'>('dashboard');

  const [records, setRecords] = useState<ForeignCurrencyRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Sorting
  const [sortOption, setSortOption] = useState<'high' | 'low' | 'name'>('high');

  // 為替推移グラフを開いている通貨
  const [openCharts, setOpenCharts] = useState<Set<string>>(new Set());
  const toggleChart = (currency: string) =>
    setOpenCharts((prev) => {
      const next = new Set(prev);
      if (next.has(currency)) next.delete(currency);
      else next.add(currency);
      return next;
    });

  // Refresh
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<string | null>(null);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ForeignCurrencyRecord | null>(null);

  // Delete modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<ForeignCurrencyRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadForexData = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('foreignCurrency_records')
        .select('*');
      if (error) throw error;
      setRecords(data || []);
    } catch (err) {
      console.error('Failed to load forex data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadForexData();
  }, []);

  // Last update string
  const lastUpdateStr = useMemo(() => {
    const dates = records
      .map((r) => r.updated_at)
      .filter(Boolean) as string[];
    if (dates.length === 0) return '未実施';
    const latest = new Date(Math.max(...dates.map((d) => new Date(d).getTime())));
    return latest.toLocaleString('ja-JP', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [records]);

  // Handle refresh rates
  const handleRefreshRates = async () => {
    setRefreshing(true);
    setRefreshMsg('最新の為替レートを取得・更新中...');
    try {
      const res = await fetch('/api/forex/refresh', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setRefreshMsg(
          `レート更新が完了しました。（${data.updatedCount || 0}通貨）` +
            (data.historyError ? ` ※為替推移の保存に失敗: ${data.historyError}（SQLの実行が必要な可能性があります）` : '')
        );
        await loadForexData();
      } else {
        setRefreshMsg(`レート更新エラー: ${data.error || '不明なエラー'}`);
      }
    } catch (err: any) {
      setRefreshMsg(`更新失敗: ${err.message}`);
    } finally {
      setRefreshing(false);
      setTimeout(() => setRefreshMsg(null), 5000);
    }
  };

  // Sorted items
  const sortedRecords = useMemo(() => {
    return [...records].sort((a, b) => {
      const jpyA = a.jpy || 0;
      const jpyB = b.jpy || 0;
      const nameA = CURRENCY_TO_COUNTRY[a.currency] || a.currency;
      const nameB = CURRENCY_TO_COUNTRY[b.currency] || b.currency;

      if (sortOption === 'high') return jpyB - jpyA;
      if (sortOption === 'low') return jpyA - jpyB;
      return nameA.localeCompare(nameB);
    });
  }, [records, sortOption]);

  // Total JPY
  const totalJpy = useMemo(() => {
    return records.reduce((acc, r) => acc + (r.jpy || 0), 0);
  }, [records]);

  // Pie chart data: top N currencies + rest grouped into "その他"
  const pieData = useMemo(() => {
    const all = records
      .filter((r) => (r.jpy || 0) > 0)
      .map((r) => ({
        name: CURRENCY_TO_COUNTRY[r.currency] || r.currency,
        value: r.jpy || 0,
      }))
      .sort((a, b) => b.value - a.value);

    if (all.length <= PIE_TOP_N) return all;
    return [
      ...all.slice(0, PIE_TOP_N),
      {
        name: 'その他',
        value: all.slice(PIE_TOP_N).reduce((sum, d) => sum + d.value, 0),
      },
    ];
  }, [records]);

  // Delete confirm
  const handleDeleteConfirm = async () => {
    if (!recordToDelete) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from('foreignCurrency_records')
        .delete()
        .eq('currency', recordToDelete.currency);
      if (error) throw error;
      setDeleteModalOpen(false);
      setRecordToDelete(null);
      await loadForexData();
    } catch (err) {
      console.error('Delete failed:', err);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">外貨管理</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            為替レート状況最終更新日時: {lastUpdateStr}
          </p>
        </div>
      </div>

      {/* Message alert */}
      {refreshMsg && (
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-sm text-blue-800 flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-blue-600 flex-shrink-0" />
          <span>{refreshMsg}</span>
        </div>
      )}

      {/* Tabs + Action buttons */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-slate-200">
        <div className="flex overflow-x-auto overflow-y-hidden whitespace-nowrap">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-3 sm:px-5 py-3 text-sm font-semibold border-b-2 transition flex-shrink-0 flex items-center gap-2 ${
              activeTab === 'dashboard'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>ダッシュボード</span>
          </button>
          <button
            onClick={() => setActiveTab('list')}
            className={`px-3 sm:px-5 py-3 text-sm font-semibold border-b-2 transition flex-shrink-0 flex items-center gap-2 ${
              activeTab === 'list'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>保有外貨一覧</span>
          </button>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <button
            onClick={handleRefreshRates}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 hover:bg-slate-50 shadow-sm transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 text-blue-600 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? '更新中...' : '為替レートを更新'}</span>
          </button>

          <button
            onClick={() => {
              setEditingRecord(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold shadow-sm transition active:scale-95"
          >
            <PlusCircle className="w-4 h-4" />
            <span>新規外貨金額を登録</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center min-h-[300px]">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
        </div>
      ) : activeTab === 'dashboard' ? (
        <div className="space-y-6">
          {/* Total Forex Card */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-500">
              保有外貨総額 (日本円換算)
            </h3>
            <div className="text-3xl sm:text-4xl font-extrabold text-slate-900 mt-2">
              ¥ {totalJpy.toLocaleString()}
            </div>
          </div>

          {/* Forex Pie Chart */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm">
            <h3 className="text-sm font-bold text-slate-700 mb-4 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-blue-600" />
              <span>通貨別保有割合（円換算）</span>
            </h3>
            {pieData.length > 0 ? (
              <>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={95}
                        paddingAngle={2}
                      >
                        {pieData.map((entry, index) => (
                          <Cell
                            key={`cell-fx-${index}`}
                            fill={entry.name === 'その他' ? '#cbd5e1' : COLORS[index % COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: number, name: string) => {
                          const percent = totalJpy > 0 ? ((val / totalJpy) * 100).toFixed(1) : '0.0';
                          return [`¥ ${val.toLocaleString()} (${percent}%)`, name];
                        }}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid var(--chart-grid)',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2">
                  {pieData.map((entry, index) => (
                    <div key={entry.name} className="flex items-center gap-1.5 text-xs text-slate-600">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: entry.name === 'その他' ? '#cbd5e1' : COLORS[index % COLORS.length] }}
                      />
                      <span>{entry.name}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-slate-400">
                外貨データが登録されていません
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Total & Sort Panel */}
          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-slate-400 block">外貨資産総額 (円換算)</span>
              <span className="text-2xl sm:text-2xl font-bold text-slate-800 mt-0.5 block">
                ¥ {totalJpy.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">並べ替え:</span>
              <select
                value={sortOption}
                onChange={(e) => setSortOption(e.target.value as any)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="high">保有額が高い順</option>
                <option value="low">保有額が低い順</option>
                <option value="name">国名順</option>
              </select>
            </div>
          </div>

          {/* Currency Cards List */}
          {sortedRecords.length === 0 ? (
            <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-400 text-sm">
              外貨データがありません。「新規外貨金額を登録」から追加してください。
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {sortedRecords.map((r) => {
                const countryName = CURRENCY_TO_COUNTRY[r.currency] || r.currency;
                const jpyVal = r.jpy || 0;
                const rateStr = r.rate ? `${fmtRate(r.rate)} JPY` : '未取得';

                return (
                  <div
                    key={r.currency}
                    className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4 hover:shadow-md transition"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 font-bold flex items-center justify-center text-sm border border-blue-100 flex-shrink-0">
                          {r.currency}
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-slate-900">{countryName}</h3>
                          <span className="text-xs text-slate-400 font-mono">1 {r.currency} = {rateStr}</span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-xs text-slate-400 block">日本円換算</span>
                        <span className="text-lg font-extrabold text-blue-700">
                          ¥ {jpyVal.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block">保有金額</span>
                        <span className="text-sm font-bold text-slate-800 mt-0.5 block">
                          {r.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {r.currency}
                        </span>
                      </div>

                      <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                        <span className="text-slate-400 block">為替レート</span>
                        <span className="text-sm font-bold text-slate-800 mt-0.5 block">
                          {rateStr}
                        </span>
                      </div>
                    </div>

                    <RateTrend record={r} />

                    <div>
                      <button
                        onClick={() => toggleChart(r.currency)}
                        aria-expanded={openCharts.has(r.currency)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-100 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
                      >
                        <span>為替推移グラフ（月次）</span>
                        <ChevronDown
                          className={`w-4 h-4 transition-transform ${openCharts.has(r.currency) ? 'rotate-180' : ''}`}
                        />
                      </button>
                      {openCharts.has(r.currency) && (
                        <div className="pt-3">
                          <RateHistoryChart record={r} />
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                      <button
                        onClick={() => {
                          setEditingRecord(r);
                          setModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>編集</span>
                      </button>
                      <button
                        onClick={() => {
                          setRecordToDelete(r);
                          setDeleteModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>削除</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Forex Add / Edit Modal */}
      {modalOpen && (
        <ForexModal
          isOpen={modalOpen}
          initialData={editingRecord}
          onClose={() => {
            setModalOpen(false);
            setEditingRecord(null);
          }}
          onSuccess={() => {
            setModalOpen(false);
            setEditingRecord(null);
            loadForexData();
          }}
        />
      )}

      {/* Delete Confirm Modal */}
      {deleteModalOpen && recordToDelete && (
        <ConfirmModal
          isOpen={deleteModalOpen}
          title="外貨データの削除"
          message={`【${CURRENCY_TO_COUNTRY[recordToDelete.currency] || recordToDelete.currency}】の保有データを削除しますか？この操作は取り消せません。`}
          confirmLabel="はい、削除します"
          loading={deleting}
          onConfirm={handleDeleteConfirm}
          onCancel={() => {
            setDeleteModalOpen(false);
            setRecordToDelete(null);
          }}
        />
      )}
    </div>
  );
}
