// 配当金推移の「保有銘柄」(stock_holdings)に、Moneytree の保有明細を書き込む。
// 直近1年分の1株配当と USD/JPY を Yahoo Finance から取得して一緒に保存する。
//
// 使い方(リポジトリのルートで):
//   node --experimental-strip-types scripts/upsert-stock-holdings.mjs <入力JSON> [--dry-run]
//
// 入力JSON(個別株・ETFだけ。投資信託・iDeCo は入れない):
//   {
//     "as_of": "2026-12-29",
//     "positions": [
//       { "ticker": "0000", "name": "銘柄名", "account": "tokutei", "currency": "JPY",
//         "shares": 0, "acquisition_value": 0, "market_value": 0 }
//     ]
//   }
// account は "tokutei"(特定口座) / "nisa"。金額は銘柄の通貨での合計。
//
// 1銘柄でも取得に失敗したとき、または株価が 評価額÷株数 と大きく違うとき(分割の反映ずれ)は、何も書き込まずに終了する。
// 接続先は .env.local の NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY。
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { normalizeDividends, trailingDividends } from '../lib/dividendHistory.ts';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
/** 株価と 評価額÷株数 の差がこの割合を超えたら、分割の反映ずれとみなして止める */
const MAX_PRICE_GAP = 0.3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadEnv() {
  const text = fs.readFileSync('.env.local', 'utf8');
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.includes('=') || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('=');
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"|"$/g, '');
  }
  return env;
}

async function fetchChart(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?events=div%7Csplit&interval=1d&range=3y`;
  let reason = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt);
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      const result = res.ok ? (await res.json())?.chart?.result?.[0] : null;
      if (Number(result?.meta?.regularMarketPrice) > 0) return result;
      reason = `HTTP ${res.status}`;
    } catch (err) {
      reason = err.message;
    }
  }
  throw new Error(`${symbol} の取得に失敗しました (${reason})`);
}

function validate(input) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.as_of ?? '')) throw new Error('as_of は YYYY-MM-DD で指定してください');
  if (!Array.isArray(input.positions) || input.positions.length === 0) throw new Error('positions が空です');
  const seen = new Set();
  for (const p of input.positions) {
    const key = `${p.ticker} ${p.account}`;
    if (!p.ticker || !p.name) throw new Error(`銘柄コードか銘柄名がありません: ${JSON.stringify(p)}`);
    if (!['tokutei', 'nisa'].includes(p.account)) throw new Error(`不明な口座: ${key}`);
    if (!['JPY', 'USD'].includes(p.currency)) throw new Error(`不明な通貨: ${key}`);
    if (!(p.shares > 0) || !(p.market_value > 0) || !(p.acquisition_value >= 0)) throw new Error(`株数か金額が正しくありません: ${key}`);
    if (seen.has(key)) throw new Error(`同じ銘柄・口座が2行あります(合計して1行にしてください): ${key}`);
    seen.add(key);
  }
}

const [, , inputPath, ...flags] = process.argv;
if (!inputPath) {
  console.error('使い方: node --experimental-strip-types scripts/upsert-stock-holdings.mjs <入力JSON> [--dry-run]');
  process.exit(1);
}
const dryRun = flags.includes('--dry-run');
const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
validate(input);

const usdJpy = input.positions.some((p) => p.currency === 'USD')
  ? (await fetchChart('JPY=X')).meta.regularMarketPrice
  : null;

const now = new Date();
const quotes = new Map();
// Yahoo の制限(429)を避けるため、同時に取得する銘柄数は控えめにする
const CONCURRENCY = 5;
const queue = [...new Map(input.positions.map((p) => [p.ticker, p])).values()];
const worker = async () => {
  for (let p = queue.shift(); p; p = queue.shift()) {
    const chart = await fetchChart(p.currency === 'JPY' ? `${p.ticker}.T` : p.ticker);
    const dividends = trailingDividends(normalizeDividends(chart.events), now).map((d) => ({
      date: d.date.toISOString().slice(0, 10),
      amount: Number(d.amount.toFixed(6)),
    }));
    quotes.set(p.ticker, { price: chart.meta.regularMarketPrice, dividends });
  }
};
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const mismatched = input.positions.filter((p) => {
  const unit = p.market_value / p.shares;
  return Math.abs(quotes.get(p.ticker).price / unit - 1) > MAX_PRICE_GAP;
});
if (mismatched.length > 0) {
  throw new Error(
    `株価が Moneytree の評価額÷株数と大きく違います(株式分割の反映ずれの可能性): ${mismatched.map((p) => p.ticker).join(', ')}`
  );
}

const rows = input.positions.map((p) => ({
  as_of: input.as_of,
  ticker_code: p.ticker,
  account: p.account,
  ticker_name: p.name,
  currency: p.currency,
  shares: p.shares,
  acquisition_value: p.acquisition_value,
  market_value: p.market_value,
  usd_jpy: p.currency === 'USD' ? usdJpy : null,
  dividends: quotes.get(p.ticker).dividends,
  updated_at: now.toISOString(),
}));

console.log(`as_of=${input.as_of}${usdJpy ? ` USD/JPY=${usdJpy}` : ''}${dryRun ? ' (dry-run: 書き込みません)' : ''}`);
let total = 0;
for (const r of rows) {
  const perShare = r.dividends.reduce((acc, d) => acc + d.amount, 0);
  const yen = perShare * r.shares * (r.usd_jpy ?? 1);
  total += yen;
  console.log(
    `  ${r.ticker_code} ${r.ticker_name} [${r.account}] ${r.shares}株 取得額 ${r.acquisition_value} ${r.currency} / 1株配当 ${Number(perShare.toFixed(4))}(${r.dividends.length}回) / 年 ${Math.round(yen)}円`
  );
}
console.log(`${rows.length}行、年間配当(税引き前)の合計 ${Math.round(total)}円`);
const noDividend = [...quotes].filter(([, q]) => q.dividends.length === 0).map(([ticker]) => ticker);
if (noDividend.length > 0) console.log(`配当の履歴がない銘柄(0円で計算): ${noDividend.join(', ')}`);
if (dryRun) process.exit(0);

const env = loadEnv();
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const { error } = await sb.from('stock_holdings').upsert(rows, { onConflict: 'as_of,ticker_code,account' });
if (error) throw new Error(`書き込みに失敗しました: ${error.message}`);
console.log(`${rows.length}行を書き込みました`);
