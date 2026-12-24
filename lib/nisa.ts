// 新NISA(2024年〜)の投資推移を集計する純粋関数群。
// 2025年9月までは申告どおりの定額、2025年10月以降は資産管理の実績(expense_items)を使う。
// 来月以降の予測も、資産管理に入力済みの月はその金額を使い、入力がない月は最後に入力した金額を続ける。
import { ExpenseRow, parseMonthKey, shiftMonthKey, toMonthKey } from '@/lib/budget';

export const NISA_START_MONTH_KEY = '2024-01';
/** この月から資産管理の実績を使う(それより前は定額) */
export const ACTUALS_START_MONTH_KEY = '2025-10';

// 制度上の上限(金融庁)。生涯は簿価で管理し、成長投資枠は生涯1,800万円の内数で1,200万円まで
export const ANNUAL_LIMIT = { tsumitate: 1_200_000, growth: 2_400_000 } as const;
export const LIFETIME_LIMIT = 18_000_000;
export const GROWTH_LIFETIME_LIMIT = 12_000_000;

const ACTUALS_REGION = '投資・貯金額';
export const TSUMITATE_LABEL = 'NISA積立投資';
/** SBI証券への入金額。都度購入だが、入金分は投資済みとみなす */
export const GROWTH_LABEL = '個別株';

const LEGACY_TSUMITATE = 53_000;
const LEGACY_GROWTH = 80_000;
const LEGACY_GROWTH_ZERO_MONTHS = new Set(['2025-05', '2025-06']);

/** 予測を打ち切る最大月数(50年) */
const MAX_PROJECTION_MONTHS = 600;

export interface NisaMonth {
  monthKey: string;
  tsumitate: number;
  growth: number;
  /** 累計(簿価) */
  tsumitateCum: number;
  growthCum: number;
  /** 今月より先の予測値か */
  projected: boolean;
  /** 予測のうち、資産管理に入力済みの金額を使った月か */
  planned: boolean;
}

export interface NisaYear {
  year: number;
  tsumitate: number;
  growth: number;
}

export interface NisaSummary {
  currentMonthKey: string;
  /** 実績(今月まで)。最初は 2024-01 */
  actual: NisaMonth[];
  /** 来月以降の予測。生涯枠が埋まる月まで */
  projection: NisaMonth[];
  tsumitateTotal: number;
  growthTotal: number;
  total: number;
  yearly: NisaYear[];
  /** 来月以降の毎月の投資額。枠の上限で頭打ちにする前の金額 */
  futureAmount: (monthKey: string) => { tsumitate: number; growth: number };
  /** 生涯1,800万円が埋まる月(ペース0などで埋まらなければ null) */
  lifetimeFullMonthKey: string | null;
  /** 成長投資枠1,200万円が埋まる月(生涯枠が先に埋まるなら null) */
  growthFullMonthKey: string | null;
  /** 生涯枠が埋まった時点の成長投資枠の累計 */
  growthAtLifetimeFull: number | null;
}

function legacyAmounts(monthKey: string): { tsumitate: number; growth: number } {
  return {
    tsumitate: LEGACY_TSUMITATE,
    growth: LEGACY_GROWTH_ZERO_MONTHS.has(monthKey) ? 0 : LEGACY_GROWTH,
  };
}

function actualAmount(rows: ExpenseRow[], monthKey: string, label: string): number | null {
  const hit = rows.filter((r) => r.month_key === monthKey && r.region === ACTUALS_REGION && r.label === label);
  if (hit.length === 0) return null;
  return hit.reduce((s, r) => s + (Number(r.amount) || 0), 0);
}

/** 来月以降の毎月の金額。入力がある月はその値、ない月は直前の入力値(1つもなければ initial)を続ける */
export function futureAmounts(
  rows: ExpenseRow[],
  label: string,
  currentMonthKey: string,
  initial: number
): { at: (monthKey: string) => number; has: (monthKey: string) => boolean; lastMonthKey: string | null } {
  const inputs = new Map<string, number>();
  for (const r of rows) {
    if (r.region !== ACTUALS_REGION || r.label !== label || r.month_key <= currentMonthKey) continue;
    inputs.set(r.month_key, (inputs.get(r.month_key) ?? 0) + (Number(r.amount) || 0));
  }
  const keys = [...inputs.keys()].sort();
  return {
    at: (monthKey) => {
      const key = keys.filter((k) => k <= monthKey).pop();
      return key ? inputs.get(key)! : initial;
    },
    has: (monthKey) => inputs.has(monthKey),
    lastMonthKey: keys[keys.length - 1] ?? null,
  };
}

/** 2つの月キーの差(月数)。to - from */
export function monthDiff(from: string, to: string): number {
  const a = parseMonthKey(from);
  const b = parseMonthKey(to);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export function buildNisaSummary(rows: ExpenseRow[], currentMonthKey: string): NisaSummary {
  const actual: NisaMonth[] = [];
  let tCum = 0;
  let gCum = 0;
  // 今月までの実績で、行がある直近の月の金額。来月以降に入力がなければこの金額を続ける
  let pace = { tsumitate: LEGACY_TSUMITATE, growth: LEGACY_GROWTH };

  for (let mk = NISA_START_MONTH_KEY; mk <= currentMonthKey; mk = shiftMonthKey(mk, 1)) {
    let tsumitate: number;
    let growth: number;
    if (mk < ACTUALS_START_MONTH_KEY) {
      ({ tsumitate, growth } = legacyAmounts(mk));
      pace = { tsumitate, growth };
    } else {
      const t = actualAmount(rows, mk, TSUMITATE_LABEL);
      const g = actualAmount(rows, mk, GROWTH_LABEL);
      tsumitate = t ?? 0;
      growth = g ?? 0;
      if (t != null) pace = { ...pace, tsumitate: t };
      if (g != null) pace = { ...pace, growth: g };
    }
    tCum += tsumitate;
    gCum += growth;
    actual.push({ monthKey: mk, tsumitate, growth, tsumitateCum: tCum, growthCum: gCum, projected: false, planned: false });
  }

  const yearMap = new Map<number, NisaYear>();
  for (const m of actual) {
    const { year } = parseMonthKey(m.monthKey);
    const y = yearMap.get(year) ?? { year, tsumitate: 0, growth: 0 };
    y.tsumitate += m.tsumitate;
    y.growth += m.growth;
    yearMap.set(year, y);
  }
  const yearly = [...yearMap.values()].sort((a, b) => a.year - b.year);

  // ── 予測: 年間上限・成長の生涯上限・生涯合計の上限で頭打ちにしながら1か月ずつ積み上げる ──
  const futureT = futureAmounts(rows, TSUMITATE_LABEL, currentMonthKey, pace.tsumitate);
  const futureG = futureAmounts(rows, GROWTH_LABEL, currentMonthKey, pace.growth);
  const projection: NisaMonth[] = [];
  let lifetimeFullMonthKey: string | null = null;
  let growthFullMonthKey: string | null = null;
  let growthAtLifetimeFull: number | null = null;
  const curYear = parseMonthKey(currentMonthKey).year;
  let yearT = yearMap.get(curYear)?.tsumitate ?? 0;
  let yearG = yearMap.get(curYear)?.growth ?? 0;

  if (tCum + gCum >= LIFETIME_LIMIT) {
    lifetimeFullMonthKey = currentMonthKey;
    growthAtLifetimeFull = gCum;
  }
  if (gCum >= GROWTH_LIFETIME_LIMIT) growthFullMonthKey = currentMonthKey;

  let mk = currentMonthKey;
  for (let i = 0; i < MAX_PROJECTION_MONTHS && lifetimeFullMonthKey == null; i++) {
    mk = shiftMonthKey(mk, 1);
    const { year, month } = parseMonthKey(mk);
    if (month === 1) {
      yearT = 0;
      yearG = 0;
    }
    let g = Math.min(futureG.at(mk), ANNUAL_LIMIT.growth - yearG, GROWTH_LIFETIME_LIMIT - gCum, LIFETIME_LIMIT - tCum - gCum);
    g = Math.max(0, g);
    let t = Math.min(futureT.at(mk), ANNUAL_LIMIT.tsumitate - yearT, LIFETIME_LIMIT - tCum - gCum - g);
    t = Math.max(0, t);
    // この先ずっと0円なら打ち切る(後の月に入力があれば続ける)
    const hasLaterInput = mk < (futureT.lastMonthKey ?? '') || mk < (futureG.lastMonthKey ?? '');
    if (futureG.at(mk) + futureT.at(mk) === 0 && !hasLaterInput) break;
    yearT += t;
    yearG += g;
    tCum += t;
    gCum += g;
    projection.push({
      monthKey: toMonthKey(year, month),
      tsumitate: t,
      growth: g,
      tsumitateCum: tCum,
      growthCum: gCum,
      projected: true,
      planned: futureT.has(mk) || futureG.has(mk),
    });
    if (growthFullMonthKey == null && gCum >= GROWTH_LIFETIME_LIMIT) growthFullMonthKey = mk;
    if (tCum + gCum >= LIFETIME_LIMIT) {
      lifetimeFullMonthKey = mk;
      growthAtLifetimeFull = gCum;
    }
  }

  const last = actual[actual.length - 1];
  const tsumitateTotal = last?.tsumitateCum ?? 0;
  const growthTotal = last?.growthCum ?? 0;

  return {
    currentMonthKey,
    actual,
    projection,
    tsumitateTotal,
    growthTotal,
    total: tsumitateTotal + growthTotal,
    yearly,
    futureAmount: (monthKey) => ({ tsumitate: futureT.at(monthKey), growth: futureG.at(monthKey) }),
    lifetimeFullMonthKey,
    growthFullMonthKey,
    growthAtLifetimeFull,
  };
}

/** 「あと12年4か月」の形にする */
export function formatDuration(months: number): string {
  if (months <= 0) return '上限に到達済み';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `あと${m}か月`;
  return m === 0 ? `あと${y}年` : `あと${y}年${m}か月`;
}
