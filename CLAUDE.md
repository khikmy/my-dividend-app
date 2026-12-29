# my-dividend-app

資産・配当金・投資推移・会計・税金・外貨を管理する個人用アプリ。
Next.js 15 (App Router) + TypeScript + Tailwind CSS + Supabase。

## 起動・確認
- `npm run dev` → http://localhost:3000(`.claude/launch.json` の `dev`)。手順と既知の問題は `.claude/skills/run/SKILL.md`。
- OneDrive の下にあるコピーでは動かさない(`node_modules` が壊れる)。`C:\dev\my-dividend-app` で動かす。
- スマホでも使うので、画面を変えたらスマホ幅の表示も確認する。

## 構成
- 画面: `app/<画面>/page.tsx`。メニューは `components/Navbar.tsx`。
- 計算・CSV取込のロジック: `lib/`(会計 `accounting.ts`、税金 `tax.ts`、新NISA `nisa.ts`、資産推移シミュレーション `assetSimulation.ts`、為替 `forex.ts`、配当の予測 `dividendForecast.ts` など)。
- 株価・為替の更新: `app/api/*/refresh/route.ts`(`lib/yahooFinance.ts` を使う)。
- テーブル定義・変更の SQL: `supabase/*.sql`。テーブルを変えるときは、ここに SQL を追加する。型は `types/database.ts`。
- 配色(ダークのみ): `theme/colors.ts`。画面は `bg-white`(カード)や `text-slate-500` のように書けば、ダークの色に置き換わる。グラフの線・背景など SVG に直接渡す色は、`app/globals.css` の `--chart-*` を使う。
- 設計メモ: `docs/superpowers/specs/`。
- テスト: `tests/`(`npm test`)。
- `streamlit_backup/`: 旧 Streamlit 版。参照用で、変更しない。
- `scripts/upsert-asset-balances.mjs`: 資産推移シミュレーションの基準データ(評価額など)を書き込む。毎月の定期タスクから使う。
- `scripts/upsert-stock-holdings.mjs`: 配当金推移の保有銘柄と1株配当を書き込む。同じ定期タスクから使う。
- `.github/workflows/keep_alive.yml`: Supabase が休止しないように定期的にアクセスする。

## 個人データの扱い(公開リポジトリ)
- このリポジトリは公開されている。
- ルート直下の CSV・PDF(取引明細、仕訳帳、確定申告書など)は個人データ。git に入れない。
- `git add -A` / `git add .` は使わず、コミットするファイルを指定して add する。
- `.env.local` と `budget_seed.sql` はコミットしない。中身を表示しない。
- 個人データの中身(口座、金額の明細など)を、コード・コミットメッセージ・PR の説明に書き写さない。
- ローカルで動かしても `.env.local` の Supabase につながる。データの追加・削除・一括更新や SQL の実行は、先に内容を見せて確認を取る。

## 作業の流れ
- `master` に直接コミットしない。作業ブランチ `yyyymmdd-種別/内容`(例: `20261221-feat/nisa-investment-trend`)を切る。
- ローカルで動作確認してから push し、PR を作る。マージはユーザーが行う。
- 確認できていないことは「未確認」と書く。
