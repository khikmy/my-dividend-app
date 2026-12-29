-- 配当金推移(配当金管理のタブ)用の「保有銘柄」。Supabase の SQL Editor で実行してください。
-- Moneytree の保有明細を、保存した日ごとに 銘柄 × 口座 で入れる。アプリは最新の as_of の行だけを使う。
-- 書き込みは scripts/upsert-stock-holdings.mjs(毎月の定期タスク)が行う。
create table if not exists stock_holdings (
  as_of date not null,                 -- 保存した日
  ticker_code text not null,
  account text not null check (account in ('tokutei', 'nisa')),
  ticker_name text not null,
  currency text not null check (currency in ('JPY', 'USD')),
  shares numeric not null,
  acquisition_value numeric not null,  -- 取得額の合計(銘柄の通貨)
  market_value numeric,                -- 評価額の合計(銘柄の通貨)
  usd_jpy numeric,                     -- 保存時の USD/JPY(米国株だけ)
  dividends jsonb not null default '[]'::jsonb, -- 直近1年分の1株配当 [{"date":"YYYY-MM-DD","amount":0}](date は配当落ち日)
  updated_at timestamptz default now(),
  primary key (as_of, ticker_code, account)
);

-- 既存テーブルと同様、anon キーからの読み書きを許可する(削除は許可しない)
alter table stock_holdings enable row level security;
create policy "stock_holdings anon select" on stock_holdings for select using (true);
create policy "stock_holdings anon insert" on stock_holdings for insert with check (true);
create policy "stock_holdings anon update" on stock_holdings for update using (true) with check (true);
