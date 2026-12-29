// 資産推移シミュレーションの純粋関数群。口座ごとの基準データから、資産の種類別(iDeCo・投資信託・個別株・貯金)に集計する。
// 実績: 元本は資産管理の実績と「口座の基準データ」(asset_balances)から集計し、
//       評価額は基準データに入力があればそれを使う(入力がなければ元本と同じ)。
//       2つの基準データの間は直線で補間する。
// 予測: 今月の資産額から、想定年間利回りで毎月複利運用しながら積立を足していく(貯金は利回りなし)。
//       積立額は、資産管理に入力済みの月はその金額、入力がない月は最後に入力した金額を使う。
import { ExpenseRow, parseMonthKey, shiftMonthKey } from '@/lib/budget';
import { GROWTH_LABEL, NISA_START_MONTH_KEY, NisaSummary, TSUMITATE_LABEL, futureAmounts } from '@/lib/nisa';

export type AssetType = 'ideco' | 'fund' | 'stock' | 'savings';

/** 画面に出す資産の種類。invested: 想定年間利回りで運用するか(貯金は運用しない) */
export const ASSET_TYPES: { key: AssetType; label: string; color: string; invested: boolean }[] = [
  { key: 'ideco', label: 'iDeCo', color: '#8b5cf6', invested: true },
  { key: 'fund', label: '投資信託', color: '#2f9e6b', invested: true },
  { key: 'stock', label: '個別株', color: 'var(--chart-blue)', invested: true },
  { key: 'savings', label: '貯金', color: '#e08a2e', invested: false },
];

/** 基準データの口座(新NISAは枠ごと) */
export type AssetAccount = 'nisa_tsumitate' | 'nisa_growth' | 'old_nisa' | 'tokutei' | 'ideco' | 'savings';

/** 口座と資産の種類の対応。成長投資枠と特定口座は個別株・ETFだけを持っている前提で、証券会社の現金も個別株に入れる */
const ACCOUNT_TYPE: Record<AssetAccount, AssetType> = {
  nisa_tsumitate: 'fund',
  nisa_growth: 'stock',
  old_nisa: 'fund',
  tokutei: 'stock',
  ideco: 'ideco',
  savings: 'savings',
};
const ACCOUNTS = Object.keys(ACCOUNT_TYPE) as AssetAccount[];

/** 資産額の推移グラフの開始月。評価額の取り込みを始めた月で固定し、ここから先月までを実績として描く */
export const CHART_START_MONTH_KEY = '2026-12';

export const IDECO_LABEL = 'iDeCo';
export const SAVINGS_LABEL = '貯金';
const ACTUALS_REGION = '投資・貯金額';

/** 口座の基準データ。その月末時点の元本・評価額(どちらか片方だけでもよい) */
export interface AssetBalanceRow {
  account: AssetAccount;
  month_key: string;
  /** 元本。新NISAは自動計算するので使わない */
  principal: number | null;
  market_value: number | null;
}

export interface SimParams {
  /** 想定年間利回り(5% なら 0.05) */
  annualRate: number;
  /** 今月から何年先まで予測するか */
  years: number;
  /** iDeCo の拠出を続ける最後の年(null なら期間の最後まで) */
  idecoEndYear: number | null;
  /** true なら stopMonthKey の翌月から投資の積立(投資信託・個別株・iDeCo)をやめ、それまでの資産の運用だけを続ける。貯金の積立は続ける */
  stopInvesting?: boolean;
  /** 投資の積立をする最後の月(null なら今月)。今月より前なら今月と同じ */
  stopMonthKey?: string | null;
}

type PerAccount = Record<AssetAccount, number>;
type PerType = Record<AssetType, number>;

export interface SimMonth {
  monthKey: string;
  projected: boolean;
  /** 予測のうち、資産管理に入力済みの金額を積立に使った月か */
  planned: boolean;
  /** 資産額(実績は評価額ベース、予測は運用込み) */
  value: PerType;
  principal: PerType;
  total: number;
  principalTotal: number;
}

export interface SimResult {
  months: SimMonth[];
  current: SimMonth;
  end: SimMonth;
  /** 5年ごとの予測(期間の最後を含む) */
  milestones: { years: number; month: SimMonth }[];
  /** 今月の元本がマイナスの種類(取り崩しがあるのに基準データの残高がない)。表示は0にしている */
  negativeTypes: AssetType[];
}

const zeroAccounts = (): PerAccount => ({ nisa_tsumitate: 0, nisa_growth: 0, old_nisa: 0, tokutei: 0, ideco: 0, savings: 0 });
const zero = (): PerType => ({ ideco: 0, fund: 0, stock: 0, savings: 0 });
const sum = (p: PerType) => p.ideco + p.fund + p.stock + p.savings;

/** 予測の月利。年利 r を12か月の複利に直したもの */
export function monthlyRate(annualRate: number): number {
  return Math.pow(1 + annualRate, 1 / 12) - 1;
}

export function buildAssetSimulation(
  nisa: NisaSummary,
  expenseRows: ExpenseRow[],
  balances: AssetBalanceRow[],
  currentMonthKey: string,
  params: SimParams
): SimResult {
  // ── 月ごとの積立額(実績) ──
  const contrib = new Map<string, PerAccount>();
  const contribAt = (mk: string) => {
    let c = contrib.get(mk);
    if (!c) contrib.set(mk, (c = zeroAccounts()));
    return c;
  };
  for (const m of nisa.actual) {
    contribAt(m.monthKey).nisa_tsumitate += m.tsumitate;
    contribAt(m.monthKey).nisa_growth += m.growth;
  }
  // iDeCo・貯金は資産管理の実績。来月以降に入力がなければ、実績の行がある直近の月の金額を続ける
  const tracked: { key: 'ideco' | 'savings'; label: string }[] = [
    { key: 'ideco', label: IDECO_LABEL },
    { key: 'savings', label: SAVINGS_LABEL },
  ];
  const latest = { ideco: '', savings: '' };
  const pace = { ideco: 0, savings: 0 };
  for (const r of expenseRows) {
    if (r.region !== ACTUALS_REGION || r.month_key > currentMonthKey) continue;
    const t = tracked.find((x) => x.label === r.label);
    if (!t) continue;
    contribAt(r.month_key)[t.key] += Number(r.amount) || 0;
    if (r.month_key >= latest[t.key]) latest[t.key] = r.month_key;
  }
  for (const { key } of tracked) if (latest[key]) pace[key] = contrib.get(latest[key])![key];

  // ── 基準データ(今月まで)を月順に ──
  const used = balances
    .filter((b) => b.account in ACCOUNT_TYPE && b.month_key <= currentMonthKey)
    .sort((a, b) => (a.month_key < b.month_key ? -1 : a.month_key > b.month_key ? 1 : 0));
  const firstBalance = used[0]?.month_key ?? null;
  const startMonthKey = firstBalance && firstBalance < NISA_START_MONTH_KEY ? firstBalance : NISA_START_MONTH_KEY;
  const monthKeys: string[] = [];
  for (let mk = startMonthKey; mk <= currentMonthKey; mk = shiftMonthKey(mk, 1)) monthKeys.push(mk);
  const indexOf = new Map(monthKeys.map((m, i) => [m, i]));

  // ── 実績の元本: 基準データの月はその値。2つの基準データの間は直線で補間する。
  //    最初の基準データより前と最後の基準データより後は、資産管理の実績の積立を足す ──
  const principalSeries = {} as Record<AssetAccount, number[]>;
  const gainSeries = {} as Record<AssetAccount, number[]>;
  for (const key of ACCOUNTS) {
    const pts =
      key === 'nisa_tsumitate' || key === 'nisa_growth'
        ? []
        : used
            .filter((b) => b.account === key && b.principal != null)
            .map((b) => ({ i: indexOf.get(b.month_key)!, v: Number(b.principal) }));
    const series: number[] = [];
    let p = 0;
    let j = 0;
    monthKeys.forEach((mk, i) => {
      if (j < pts.length && pts[j].i === i) p = pts[j++].v;
      else if (j > 0 && j < pts.length) p = interpolate(pts[j - 1], pts[j], i);
      else p += contrib.get(mk)?.[key] ?? 0;
      series.push(p);
    });
    principalSeries[key] = series;

    // 含み益(評価額 − 元本): 評価額の月はその差。2つの評価額の間は直線で補間し、
    // 最初の評価額より前は0、最後の評価額より後は据え置く
    const gpts = used
      .filter((b) => b.account === key && b.market_value != null)
      .map((b) => {
        const i = indexOf.get(b.month_key)!;
        return { i, v: Number(b.market_value) - series[i] };
      });
    let k = 0;
    gainSeries[key] = monthKeys.map((_, i) => {
      if (k < gpts.length && gpts[k].i === i) return gpts[k++].v;
      if (k > 0 && k < gpts.length) return interpolate(gpts[k - 1], gpts[k], i);
      return k > 0 ? gpts[k - 1].v : 0;
    });
  }

  // ── 口座ごとの実績を、資産の種類ごとにまとめる ──
  const months: SimMonth[] = [];
  let principal = zero();
  let gain = zero();
  monthKeys.forEach((mk, i) => {
    principal = zero();
    gain = zero();
    for (const key of ACCOUNTS) {
      principal[ACCOUNT_TYPE[key]] += principalSeries[key][i];
      gain[ACCOUNT_TYPE[key]] += gainSeries[key][i];
    }
    months.push(toSimMonth(mk, false, false, principal, gain));
  });

  const currentPrincipal = { ...principal };

  // ── 予測 ──
  const rm = monthlyRate(params.annualRate);
  const value = zero();
  for (const { key } of ASSET_TYPES) value[key] = principal[key] + gain[key];
  const futureIdeco = futureAmounts(expenseRows, IDECO_LABEL, currentMonthKey, pace.ideco);
  const futureSavings = futureAmounts(expenseRows, SAVINGS_LABEL, currentMonthKey, pace.savings);
  const plannedMonths = new Set(
    expenseRows
      .filter((r) => r.region === ACTUALS_REGION && [TSUMITATE_LABEL, GROWTH_LABEL, IDECO_LABEL, SAVINGS_LABEL].includes(r.label))
      .map((r) => r.month_key)
  );
  const totalMonths = Math.max(0, Math.round(params.years * 12));

  let mk = currentMonthKey;
  for (let i = 0; i < totalMonths; i++) {
    mk = shiftMonthKey(mk, 1);
    const { year } = parseMonthKey(mk);
    // NISA の枠に入らない分も特定口座で同じものを積み立てるので、枠の上限は関係しない
    const nisaIn = nisa.futureAmount(mk);
    const stop = params.stopInvesting === true && mk > (params.stopMonthKey ?? currentMonthKey);
    const add: PerType = {
      fund: stop ? 0 : nisaIn.tsumitate,
      stock: stop ? 0 : nisaIn.growth,
      ideco: !stop && (params.idecoEndYear == null || year <= params.idecoEndYear) ? futureIdeco.at(mk) : 0,
      savings: futureSavings.at(mk),
    };
    for (const { key, invested } of ASSET_TYPES) {
      value[key] = value[key] * (invested ? 1 + rm : 1) + add[key];
      principal[key] += add[key];
    }
    const g = zero();
    for (const { key } of ASSET_TYPES) g[key] = value[key] - principal[key];
    // 積立をやめた後の月は入力値どおりではないので、入力値の月として扱わない
    months.push(toSimMonth(mk, true, !stop && plannedMonths.has(mk), principal, g));
  }

  const current = months.find((m) => m.monthKey === currentMonthKey)!;
  const end = months[months.length - 1];
  const milestones: SimResult['milestones'] = [];
  for (let y = 5; y < params.years; y += 5) {
    const m = months.find((x) => x.monthKey === shiftMonthKey(currentMonthKey, y * 12));
    if (m) milestones.push({ years: y, month: m });
  }
  if (totalMonths > 0) milestones.push({ years: params.years, month: end });

  return {
    months,
    current,
    end,
    milestones,
    negativeTypes: ASSET_TYPES.filter((a) => currentPrincipal[a.key] < 0).map((a) => a.key),
  };
}

function interpolate(a: { i: number; v: number }, b: { i: number; v: number }, i: number): number {
  return a.v + ((b.v - a.v) * (i - a.i)) / (b.i - a.i);
}

/** 表示用。マイナスは0にする(計算中の値はそのまま持ち越す) */
function toSimMonth(
  monthKey: string,
  projected: boolean,
  planned: boolean,
  principal: PerType,
  gain: PerType
): SimMonth {
  const value = zero();
  const shown = zero();
  for (const { key } of ASSET_TYPES) {
    value[key] = Math.max(0, principal[key] + gain[key]);
    shown[key] = Math.max(0, principal[key]);
  }
  return {
    monthKey,
    projected,
    planned,
    value,
    principal: shown,
    total: sum(value),
    principalTotal: sum(shown),
  };
}
