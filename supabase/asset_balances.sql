-- 資産推移シミュレーション用の「口座の基準データ」。Supabase の SQL Editor で実行してください。
-- 口座ごとに、ある月末時点の元本(累計投資額)と評価額を入れる。どちらか片方だけでもよい。
--   account: 'nisa_tsumitate'(新NISAのつみたて投資枠) / 'nisa_growth'(新NISAの成長投資枠)。新NISAの元本は自動計算するので評価額だけ使う
--            'old_nisa'(旧つみたてNISA) / 'tokutei'(特定口座) / 'ideco' / 'savings'(貯金。残高を元本に入れる)
--   iDeCo・貯金の元本は、基準月より後の資産管理の実績(投資・貯金額 / iDeCo・貯金)を自動で足す
create table if not exists asset_balances (
  account text not null check (account in ('nisa_tsumitate', 'nisa_growth', 'old_nisa', 'tokutei', 'ideco', 'savings')),
  month_key text not null,        -- 'YYYY-MM'(その月末時点)
  principal bigint,               -- 元本
  market_value bigint,            -- 評価額
  updated_at timestamptz default now(),
  primary key (account, month_key)
);

-- 既存テーブルと同様、anon キーからの読み書きを許可する
alter table asset_balances enable row level security;
create policy "asset_balances anon all" on asset_balances for all using (true) with check (true);
