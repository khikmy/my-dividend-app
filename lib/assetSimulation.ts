// 資産推移シミュレーション(新NISA・旧つみたてNISA・特定口座・iDeCo・貯金)の純粋関数群。
// 実績: 元本は資産管理の実績と「口座の基準データ」(asset_balances)から集計し、
//       評価額は基準データに入力があればそれを使う(入力がなければ元本と同じ)。
// 予測: 今月の資産額から、想定年間利回りで毎月複利運用しながら積立を足していく(貯金は利回りなし)。
import { ExpenseRow, parseMonthKey, shiftMonthKey } from '@/lib/budget';
import { NISA_START_MONTH_KEY, NisaSummary } from '@/lib/nisa';

export type AssetAccount = 'nisa' | 'old_nisa' | 'tokutei' | 'ideco' | 'savings';

/** invested: 想定年間利回りで運用するか(貯金は運用しない) */
export const ASSET_ACCOUNTS: { key: AssetAccount; label: string; color: string; invested: boolean }[] = [
  { key: 'nisa', label: '新NISA', color: '#4a68c4', invested: true },
  { key: 'old_nisa', label: '旧つみたてNISA', color: '#2f9e6b', invested: true },
  { key: 'tokutei', label: '特定口座', color: '#e08a2e', invested: true },
  { key: 'ideco', label: 'iDeCo', color: '#8b5cf6', invested: true },
  { key: 'savings', label: '貯金', color: '#64748b', invested: false },
];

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
}

type PerAccount = Record<AssetAccount, number>;

export interface SimMonth {
  monthKey: string;
  projected: boolean;
  /** 資産額(実績は評価額ベース、予測は運用込み) */
  value: PerAccount;
  principal: PerAccount;
  total: number;
  principalTotal: number;
}

export interface SimResult {
  months: SimMonth[];
  current: SimMonth;
  end: SimMonth;
  /** 5年ごとの予測(期間の最後を含む) */
  milestones: { years: number; month: SimMonth }[];
  /** 予測に使う毎月の積立額 */
  pace: { nisa: number; ideco: number; savings: number };
  /** 新NISAの生涯枠が埋まり、特定口座への積立に切り替わる月 */
  nisaFullMonthKey: string | null;
  /** 今月の元本がマイナスの口座(取り崩しがあるのに基準データの残高がない)。表示は0にしている */
  negativeAccounts: AssetAccount[];
}

const zero = (): PerAccount => ({ nisa: 0, old_nisa: 0, tokutei: 0, ideco: 0, savings: 0 });
const sum = (p: PerAccount) => p.nisa + p.old_nisa + p.tokutei + p.ideco + p.savings;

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
    if (!c) contrib.set(mk, (c = zero()));
    return c;
  };
  for (const m of nisa.actual) contribAt(m.monthKey).nisa += m.tsumitate + m.growth;
  // iDeCo・貯金は資産管理の実績。予測の月額は、実績の行がある直近の月の金額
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

  // ── 基準データ(口座×月) ──
  const snap = new Map<string, AssetBalanceRow>();
  for (const b of balances) if (b.month_key <= currentMonthKey) snap.set(`${b.account}|${b.month_key}`, b);

  const firstBalance = balances.reduce<string | null>(
    (min, b) => (b.month_key <= currentMonthKey && (min == null || b.month_key < min) ? b.month_key : min),
    null
  );
  const startMonthKey = firstBalance && firstBalance < NISA_START_MONTH_KEY ? firstBalance : NISA_START_MONTH_KEY;

  // ── 実績: 元本は積立を足し、基準データの元本があればその値に置き換える。
  //    含み益(評価額 − 元本)は評価額の入力がある月に更新し、次の入力までは据え置く ──
  const months: SimMonth[] = [];
  const principal = zero();
  const gain = zero();
  for (let mk = startMonthKey; mk <= currentMonthKey; mk = shiftMonthKey(mk, 1)) {
    const c = contrib.get(mk) ?? zero();
    for (const { key } of ASSET_ACCOUNTS) {
      const b = snap.get(`${key}|${mk}`);
      if (key !== 'nisa' && b?.principal != null) principal[key] = Number(b.principal);
      else principal[key] += c[key];
      if (b?.market_value != null) gain[key] = Number(b.market_value) - principal[key];
    }
    months.push(toSimMonth(mk, false, principal, gain));
  }

  const currentPrincipal = { ...principal };

  // ── 予測 ──
  const rm = monthlyRate(params.annualRate);
  const value = zero();
  for (const { key } of ASSET_ACCOUNTS) value[key] = principal[key] + gain[key];
  const nisaProjection = new Map(nisa.projection.map((m) => [m.monthKey, m.tsumitate + m.growth]));
  const nisaPace = nisa.pace.tsumitate + nisa.pace.growth;
  const totalMonths = Math.max(0, Math.round(params.years * 12));

  let mk = currentMonthKey;
  for (let i = 0; i < totalMonths; i++) {
    mk = shiftMonthKey(mk, 1);
    const { year } = parseMonthKey(mk);
    const nisaIn = nisaProjection.get(mk) ?? 0;
    // NISA の枠に入らない分は特定口座で積み立てる
    const add: PerAccount = {
      nisa: nisaIn,
      old_nisa: 0,
      tokutei: Math.max(0, nisaPace - nisaIn),
      ideco: params.idecoEndYear == null || year <= params.idecoEndYear ? pace.ideco : 0,
      savings: pace.savings,
    };
    for (const { key, invested } of ASSET_ACCOUNTS) {
      value[key] = value[key] * (invested ? 1 + rm : 1) + add[key];
      principal[key] += add[key];
    }
    const g = zero();
    for (const { key } of ASSET_ACCOUNTS) g[key] = value[key] - principal[key];
    months.push(toSimMonth(mk, true, principal, g));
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
    pace: { nisa: nisaPace, ...pace },
    nisaFullMonthKey: nisa.lifetimeFullMonthKey,
    negativeAccounts: ASSET_ACCOUNTS.filter((a) => currentPrincipal[a.key] < 0).map((a) => a.key),
  };
}

/** 表示用。マイナスは0にする(計算中の値はそのまま持ち越す) */
function toSimMonth(monthKey: string, projected: boolean, principal: PerAccount, gain: PerAccount): SimMonth {
  const value = zero();
  const shown = zero();
  for (const { key } of ASSET_ACCOUNTS) {
    value[key] = Math.max(0, principal[key] + gain[key]);
    shown[key] = Math.max(0, principal[key]);
  }
  return {
    monthKey,
    projected,
    value,
    principal: shown,
    total: sum(value),
    principalTotal: sum(shown),
  };
}
