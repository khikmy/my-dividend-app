-- 資産推移シミュレーション用の「口座の基準データ」。Supabase の SQL Editor で実行してください。
-- 口座ごとに、ある月末時点の元本(累計投資額)を入れる。貯金は残高を入れる。
--   account: 'old_nisa'(旧つみたてNISA) / 'tokutei'(特定口座) / 'ideco' / 'savings'(貯金)
--            'nisa'(新NISA)は元本を自動計算するので使わない
--   iDeCo・貯金は、基準月より後の資産管理の実績(投資・貯金額 / iDeCo・貯金)を自動で足す
--   2つの基準月の間は直線で補間する
create table if not exists asset_balances (
  account text not null check (account in ('nisa', 'old_nisa', 'tokutei', 'ideco', 'savings')),
  month_key text not null,        -- 'YYYY-MM'(その月末時点)
  principal bigint not null,      -- 元本(貯金は残高)
  updated_at timestamptz default now(),
  primary key (account, month_key)
);

-- 既存テーブルと同様、anon キーからの読み書きを許可する
alter table asset_balances enable row level security;
create policy "asset_balances anon all" on asset_balances for all using (true) with check (true);

-- 評価額の列を含む旧版で作成済みの場合(評価額は使わなくなった)。実行しなくても動く
-- alter table asset_balances drop column if exists market_value;
-- alter table asset_balances alter column principal set not null;
