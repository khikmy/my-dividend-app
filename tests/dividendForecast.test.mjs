import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDividendForecast } from '../lib/dividendForecast.ts';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} != ${b}`);
const jp = (o = {}) => ({
  ticker_code: '1000', ticker_name: '日本A', account: 'tokutei', currency: 'JPY', shares: 100, acquisition_value: 100000,
  usd_jpy: null, dividends: [{ date: '2026-03-30', amount: 20 }, { date: '2026-09-29', amount: 30 }], ...o,
});
const us = (o = {}) => ({
  ticker_code: 'AAA', ticker_name: '米国A', account: 'tokutei', currency: 'USD', shares: 10, acquisition_value: 500,
  usd_jpy: 150, dividends: [{ date: '2026-06-15', amount: 1 }, { date: '2026-12-15', amount: 1 }], ...o,
});
const rec = (o = {}) => ({
  ticker_code: '1000', year: 2026, month: 12, currency: 'JPY', amount_tokutei: 0, amount_nisa: 0, gross_tokutei: null, gross_nisa: null, ...o,
});
const net = { growth: 0.1, years: 3, afterTax: true };
const gross = { ...net, afterTax: false };

test('12月まで記録があれば来年から予測し、2年目から増配率をかける', () => {
  const f = buildDividendForecast([jp()], [rec({ amount_tokutei: 1000 })], 2026, gross);
  assert.equal(f.firstForecastYear, 2027);
  assert.deepEqual(f.years.map((y) => y.year), [2024, 2025, 2026, 2027, 2028, 2029]);
  near(f.years[3].total, 5000);
  near(f.years[4].total, 5500);
  near(f.years[5].total, 6050);
  near(f.years[5].flat, 5000);
  near(f.cumulative, 16550);
});

test('手取り率: 日本/米国 × 特定/NISA', () => {
  const run = (h) => buildDividendForecast([h], [rec()], 2026, net).firstYearTotal;
  near(run(jp()), 5000 * 0.79685);
  near(run(jp({ account: 'nisa' })), 5000);
  near(run(us()), 3000 * 0.9 * 0.79685);
  near(run(us({ account: 'nisa' })), 3000 * 0.9);
});

test('控除対象になりうる米国の税金は特定口座の米国株だけ', () => {
  const f = buildDividendForecast([jp(), us(), us({ account: 'nisa' })], [rec()], 2026, net);
  near(f.foreignTax, 300);
});

test('年の途中は実績と残りの月の見込みを足す', () => {
  // 3月落ち→6月入金は受取済み、9月落ち→12月入金が残り
  const f = buildDividendForecast([jp()], [rec({ month: 6, amount_tokutei: 1500 })], 2026, net);
  assert.equal(f.firstForecastYear, 2026);
  const y = f.years.find((v) => v.year === 2026);
  near(y.actual, 1500);
  near(y.forecast, 30 * 100 * 0.79685);
  assert.equal(f.years.at(-1).year, 2028);
});

test('見込みより1か月早く入金済みなら二重に数えない', () => {
  const f = buildDividendForecast([jp()], [rec({ month: 11, amount_tokutei: 2400 })], 2026, net);
  near(f.years.find((v) => v.year === 2026).forecast, 0);
});

test('今年の記録がまだなければ1年分を見込みにする', () => {
  const f = buildDividendForecast([jp()], [rec({ year: 2025, amount_tokutei: 100 })], 2026, gross);
  assert.equal(f.firstForecastYear, 2026);
  near(f.years.find((v) => v.year === 2026).total, 5000);
});

test('税引き前の実績は、保存値がなければ手取り率から逆算する', () => {
  const f = buildDividendForecast([], [rec({ amount_tokutei: 796.85, amount_nisa: 100 }), rec({ gross_tokutei: 500, amount_tokutei: 398 })], 2026, gross);
  near(f.years.find((v) => v.year === 2026).jp, 1000 + 100 + 500);
});

test('銘柄別: 口座をまとめ、取得額利回りはドルどうしで計算する', () => {
  const f = buildDividendForecast([us(), us({ account: 'nisa', shares: 30, acquisition_value: 700 })], [rec()], 2026, gross);
  assert.equal(f.stocks.length, 1);
  assert.equal(f.stocks[0].shares, 40);
  near(f.stocks[0].dividendPerShare, 2);
  near(f.stocks[0].annual, 12000);
  near(f.stocks[0].yieldOnCost, 80 / 1200);
});

test('取得額が0なら利回りは出さない', () => {
  const f = buildDividendForecast([jp({ acquisition_value: 0 })], [rec()], 2026, gross);
  assert.equal(f.stocks[0].yieldOnCost, null);
  assert.equal(f.yieldOnCost, null);
});
