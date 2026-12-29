// 今の保有銘柄をそのまま持ち続けた場合の、年ごとの配当の予測。
// 考え方は docs/superpowers/specs/2026-12-29-dividend-forecast-design.md。

export const FORECAST_CHART_START_YEAR = 2024;

/** stock_holdings の1行(銘柄 × 口座) */
export interface StockHolding {
  ticker_code: string;
  ticker_name: string;
  account: 'tokutei' | 'nisa';
  currency: 'JPY' | 'USD';
  shares: number;
  /** 取得額の合計(銘柄の通貨) */
  acquisition_value: number;
  /** 保存時の USD/JPY。日本株は null */
  usd_jpy: number | null;
  /** 直近1年分の1株配当(銘柄の通貨)。date は配当落ち日 */
  dividends: { date: string; amount: number }[];
}

/** 実績(dividend_records)のうち、集計に使う項目 */
export interface DividendActual {
  ticker_code: string;
  year: number;
  month: number;
  currency: 'JPY' | 'USD';
  amount_tokutei: number;
  amount_nisa: number;
  gross_tokutei?: number | null;
  gross_nisa?: number | null;
}

export interface ForecastParams {
  /** 増配率(0.03 = 3%) */
  growth: number;
  /** 予測する年数 */
  years: number;
  afterTax: boolean;
}

export interface ForecastYear {
  year: number;
  jp: number;
  us: number;
  jpActual: number;
  usActual: number;
  jpForecast: number;
  usForecast: number;
  actual: number;
  forecast: number;
  total: number;
  /** 増配なしの場合の合計(予測の年だけ) */
  flat?: number;
}

export interface ForecastStock {
  ticker_code: string;
  ticker_name: string;
  currency: 'JPY' | 'USD';
  shares: number;
  /** 1株あたりの年間配当(銘柄の通貨、税引き前) */
  dividendPerShare: number;
  /** 年間配当(円) */
  annual: number;
  /** 取得額(円) */
  acquisition: number;
  yieldOnCost: number | null;
}

export interface DividendForecast {
  years: ForecastYear[];
  firstForecastYear: number;
  /** 今の保有での1年分の配当(円) */
  firstYearTotal: number;
  lastYearTotal: number;
  cumulative: number;
  yieldOnCost: number | null;
  /** 1年分の配当のうち、特定口座の米国株から引かれる米国の税金(円) */
  foreignTax: number;
  stocks: ForecastStock[];
}

// 国内の源泉税(所得税15.315% + 住民税5%)を引いた後と、米国の源泉税(10%)を引いた後の割合
const JP_NET = 1 - 0.20315;
const US_NET = 1 - 0.1;

function netRate(currency: 'JPY' | 'USD', account: 'tokutei' | 'nisa'): number {
  return (currency === 'USD' ? US_NET : 1) * (account === 'tokutei' ? JP_NET : 1);
}

/** 入金の月。日本株は配当落ちの約3か月後、米国株は同じ月とみなす */
function paymentMonth(exDate: string, currency: 'JPY' | 'USD'): number {
  const month = Number(exDate.slice(5, 7));
  return currency === 'JPY' ? ((month + 2) % 12) + 1 : month;
}

export function buildDividendForecast(
  holdings: StockHolding[],
  records: DividendActual[],
  currentYear: number,
  params: ForecastParams
): DividendForecast {
  const { growth, years, afterTax } = params;

  const actualOf = (r: DividendActual) => {
    if (afterTax) return Number(r.amount_tokutei || 0) + Number(r.amount_nisa || 0);
    return (
      Number(r.gross_tokutei ?? Number(r.amount_tokutei || 0) / netRate(r.currency, 'tokutei')) +
      Number(r.gross_nisa ?? Number(r.amount_nisa || 0) / netRate(r.currency, 'nisa'))
    );
  };
  /** 1株配当1あたりの受取額(円) */
  const unitOf = (h: StockHolding) =>
    h.shares * (h.currency === 'USD' ? h.usd_jpy ?? 0 : 1) * (afterTax ? netRate(h.currency, h.account) : 1);
  const perShareOf = (h: StockHolding) => h.dividends.reduce((acc, d) => acc + d.amount, 0);

  const thisYearRecords = records.filter((r) => r.year === currentYear);
  const lastActualMonth = thisYearRecords.reduce((max, r) => Math.max(max, r.month), 0);
  const firstForecastYear = lastActualMonth >= 12 ? currentYear + 1 : currentYear;
  const lastYear = firstForecastYear + years - 1;

  const annual = { JPY: 0, USD: 0 };
  const remaining = { JPY: 0, USD: 0 };
  let foreignTax = 0;
  for (const h of holdings) {
    const unit = unitOf(h);
    annual[h.currency] += perShareOf(h) * unit;
    if (h.currency === 'USD' && h.account === 'tokutei') {
      foreignTax += perShareOf(h) * h.shares * (h.usd_jpy ?? 0) * (1 - US_NET);
    }
    for (const d of h.dividends) {
      const month = paymentMonth(d.date, h.currency);
      if (month <= lastActualMonth) continue;
      // 見込みより1か月早く入金済みのことがある(毎月配当は前の月の分と区別できないので見ない)
      const paidEarly =
        h.dividends.length <= 4 &&
        thisYearRecords.some((r) => r.ticker_code === h.ticker_code && r.month === month - 1);
      if (!paidEarly) remaining[h.currency] += d.amount * unit;
    }
  }

  const rows: ForecastYear[] = [];
  for (let year = Math.min(FORECAST_CHART_START_YEAR, currentYear); year <= lastYear; year++) {
    const own = records.filter((r) => r.year === year && year <= currentYear);
    const jpActual = own.filter((r) => r.currency !== 'USD').reduce((acc, r) => acc + actualOf(r), 0);
    const usActual = own.filter((r) => r.currency === 'USD').reduce((acc, r) => acc + actualOf(r), 0);
    const factor = (1 + growth) ** (year - firstForecastYear);
    const base = year > currentYear ? annual : year === currentYear ? remaining : { JPY: 0, USD: 0 };
    const isForecast = year >= firstForecastYear;
    const jpForecast = isForecast ? base.JPY * factor : 0;
    const usForecast = isForecast ? base.USD * factor : 0;
    const actual = jpActual + usActual;
    const forecast = jpForecast + usForecast;
    rows.push({
      year,
      jp: jpActual + jpForecast,
      us: usActual + usForecast,
      jpActual,
      usActual,
      jpForecast,
      usForecast,
      actual,
      forecast,
      total: actual + forecast,
      flat: isForecast ? actual + base.JPY + base.USD : undefined,
    });
  }

  const byTicker = new Map<string, StockHolding[]>();
  for (const h of holdings) byTicker.set(h.ticker_code, [...(byTicker.get(h.ticker_code) ?? []), h]);
  const stocks = Array.from(byTicker.values(), (list): ForecastStock => {
    const [h] = list;
    const total = list.reduce((acc, x) => acc + perShareOf(x) * unitOf(x), 0);
    // 米国株は配当も取得額も同じレートで円にするので、利回りに為替は影響しない
    const acquisition = list.reduce((acc, x) => acc + x.acquisition_value * (x.currency === 'USD' ? x.usd_jpy ?? 0 : 1), 0);
    return {
      ticker_code: h.ticker_code,
      ticker_name: h.ticker_name,
      currency: h.currency,
      shares: list.reduce((acc, x) => acc + x.shares, 0),
      dividendPerShare: perShareOf(h),
      annual: total,
      acquisition,
      yieldOnCost: acquisition > 0 ? total / acquisition : null,
    };
  }).sort((a, b) => b.annual - a.annual);

  const firstYearTotal = annual.JPY + annual.USD;
  const acquisitionTotal = stocks.reduce((acc, s) => acc + s.acquisition, 0);
  const forecastRows = rows.filter((r) => r.year >= firstForecastYear);
  return {
    years: rows,
    firstForecastYear,
    firstYearTotal,
    lastYearTotal: rows[rows.length - 1].total,
    cumulative: forecastRows.reduce((acc, r) => acc + r.total, 0),
    yieldOnCost: acquisitionTotal > 0 ? firstYearTotal / acquisitionTotal : null,
    foreignTax,
    stocks,
  };
}
