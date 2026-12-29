import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDividends, trailingDividends } from '../lib/dividendHistory.ts';

const t = (d) => Date.parse(`${d}T00:00:00Z`) / 1000;
const ev = (divs, splits = []) => ({
  dividends: Object.fromEntries(divs.map(([d, amount]) => [d, { date: t(d), amount }])),
  splits: Object.fromEntries(splits.map(([d, n]) => [d, { date: t(d), numerator: n, denominator: 1 }])),
});
const sum = (list) => Number(list.reduce((a, d) => a + d.amount, 0).toFixed(6));

test('分割日の配当が調整済みなら割らない', () => {
  const list = normalizeDividends(ev([['2025-09-29', 7], ['2026-03-30', 7.5], ['2026-09-29', 8]], [['2026-09-29', 15]]));
  assert.deepEqual(list.map((d) => d.amount), [7, 7.5, 8]);
});

test('分割日の配当が未調整なら分割比率で割る', () => {
  const list = normalizeDividends(ev([['2025-03-28', 16], ['2025-09-29', 60], ['2026-03-30', 12]], [['2025-09-29', 5]]));
  assert.deepEqual(list.map((d) => d.amount), [16, 12, 12]);
});

test('配当も分割もなければ空', () => {
  assert.deepEqual(normalizeDividends(undefined), []);
  assert.deepEqual(trailingDividends([], new Date('2026-12-29')), []);
});

test('直近の配当が遅れていても4回分を数える', () => {
  const list = normalizeDividends(
    ev([['2025-09-19', 0.8], ['2025-12-19', 0.9], ['2026-03-20', 0.9], ['2026-06-18', 1], ['2026-09-18', 0.9]])
  );
  const tr = trailingDividends(list, new Date('2026-12-29'));
  assert.equal(tr.length, 4);
  assert.equal(sum(tr), 3.7);
});

test('去年の同じ時期の配当を二重に数えない', () => {
  const list = normalizeDividends(ev([['2025-09-29', 40], ['2026-03-30', 40], ['2026-09-29', 42]]));
  assert.equal(sum(trailingDividends(list, new Date('2026-12-29'))), 82);
});

test('最後の配当から400日を超えたら無配とみなす', () => {
  const list = normalizeDividends(ev([['2025-03-28', 40], ['2025-09-29', 40]]));
  assert.deepEqual(trailingDividends(list, new Date('2026-12-29')), []);
});
