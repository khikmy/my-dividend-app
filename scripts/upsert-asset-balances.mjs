// 資産推移シミュレーションの「口座の基準データ」(asset_balances)に、口座ごとの元本・評価額を書き込む。
// Moneytree などから集計した金額を JSON で受け取り、米ドル分はその時点の USD/JPY で円にする。
//
// 使い方(リポジトリのルートで):
//   node scripts/upsert-asset-balances.mjs <入力JSON> [--dry-run]
//
// 入力JSON:
//   {
//     "month_key": "2026-12",               // その月末時点として保存する
//     "accounts": {
//       "nisa_tsumitate": { "mv_jpy": 0 },                              // 新NISAのつみたて投資枠。元本はアプリが計算するので評価額だけ
//       "nisa_growth":    { "mv_jpy": 0, "mv_usd": 0 },                 // 新NISAの成長投資枠。同上
//       "old_nisa": { "principal_jpy": 0, "mv_jpy": 0 },                // 旧つみたてNISA
//       "tokutei":  { "principal_jpy": 0, "principal_usd": 0, "mv_jpy": 0, "mv_usd": 0 },
//       "ideco":    { "mv_jpy": 0 },                                    // 元本はアプリが計算するので評価額だけ
//       "savings":  { "principal_jpy": 0 }                              // 貯金は残高を元本に入れる
//     }
//   }
// 省略した口座・項目は書き込まない(既存の行の値は null で上書きしない)。
//
// 接続先は .env.local の NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY。
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const ACCOUNTS = ['nisa_tsumitate', 'nisa_growth', 'old_nisa', 'tokutei', 'ideco', 'savings'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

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

async function usdJpy() {
  const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/JPY=X?interval=1d&range=5d', {
    headers: { 'User-Agent': UA },
  });
  if (!res.ok) throw new Error(`USD/JPY の取得に失敗しました (HTTP ${res.status})`);
  const rate = (await res.json())?.chart?.result?.[0]?.meta?.regularMarketPrice;
  if (!Number.isFinite(rate)) throw new Error('USD/JPY の値が取得できませんでした');
  return rate;
}

/** 円とドルを足して円にする。どちらも無ければ undefined(書き込まない) */
function toYen(jpy, usd, rate) {
  if (jpy == null && usd == null) return undefined;
  return Math.round((Number(jpy) || 0) + (Number(usd) || 0) * rate);
}

const [, , inputPath, ...flags] = process.argv;
if (!inputPath) {
  console.error('使い方: node scripts/upsert-asset-balances.mjs <入力JSON> [--dry-run]');
  process.exit(1);
}
const dryRun = flags.includes('--dry-run');
const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
if (!/^\d{4}-\d{2}$/.test(input.month_key ?? '')) throw new Error('month_key は YYYY-MM で指定してください');

const needsRate = Object.values(input.accounts ?? {}).some((a) => a.mv_usd != null || a.principal_usd != null);
const rate = needsRate ? await usdJpy() : null;

const rows = [];
for (const [account, a] of Object.entries(input.accounts ?? {})) {
  if (!ACCOUNTS.includes(account)) throw new Error(`不明な口座: ${account}`);
  const row = { account, month_key: input.month_key, updated_at: new Date().toISOString() };
  const principal = toYen(a.principal_jpy, a.principal_usd, rate);
  const marketValue = toYen(a.mv_jpy, a.mv_usd, rate);
  if (principal !== undefined) row.principal = principal;
  if (marketValue !== undefined) row.market_value = marketValue;
  if (principal === undefined && marketValue === undefined) continue;
  rows.push(row);
}

console.log(`month_key=${input.month_key}${rate ? ` USD/JPY=${rate}` : ''}${dryRun ? ' (dry-run: 書き込みません)' : ''}`);
for (const r of rows) {
  console.log(`  ${r.account}: 元本 ${r.principal ?? '(変更なし)'} / 評価額 ${r.market_value ?? '(変更なし)'}`);
}
if (dryRun || rows.length === 0) process.exit(0);

const env = loadEnv();
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
// 項目ごとに書き込む列が違うので、1行ずつ upsert する(省略した列は既存の値を残す)
for (const r of rows) {
  const { error } = await sb.from('asset_balances').upsert(r, { onConflict: 'account,month_key' });
  if (error) throw new Error(`${r.account} の書き込みに失敗しました: ${error.message}`);
}
console.log(`${rows.length}件を書き込みました`);
