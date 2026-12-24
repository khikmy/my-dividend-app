-- asset_balances の新NISAの評価額を、つみたて投資枠・成長投資枠に分けて入れられるようにする。Supabase の SQL Editor で実行してください。
-- 行の追加・削除はしない。以前の 'nisa'(2つの枠の合計)の行は残るが、アプリはもう使わない。
-- 「destructive operations」の警告は、制約をいったん外して付け直すため(データは消えない)。
begin;
alter table asset_balances drop constraint if exists asset_balances_account_check;
alter table asset_balances add constraint asset_balances_account_check
  check (account in ('nisa', 'nisa_tsumitate', 'nisa_growth', 'old_nisa', 'tokutei', 'ideco', 'savings'));
commit;
