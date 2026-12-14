-- 為替推移(1ヶ月・3ヶ月・6ヶ月・1年前の対円レート)用の列追加。Supabase の SQL Editor で実行してください。
-- 「為替レートを更新」ボタン押下時に保存されます。推移(%)は画面側で現在レートとの比較から算出します。
alter table "foreignCurrency_records" add column if not exists rate_1m numeric; -- 1ヶ月前の対円レート(終値)
alter table "foreignCurrency_records" add column if not exists rate_3m numeric; -- 3ヶ月前
alter table "foreignCurrency_records" add column if not exists rate_6m numeric; -- 6ヶ月前
alter table "foreignCurrency_records" add column if not exists rate_1y numeric; -- 1年前
-- 月次の為替推移(折れ線グラフ用)。[{"m":"2026-11","r":150.23}, ...] の形式で直近36ヶ月分
alter table "foreignCurrency_records" add column if not exists rate_history jsonb;
