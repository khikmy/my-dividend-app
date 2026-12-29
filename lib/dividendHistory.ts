// Yahoo Finance のチャートの配当履歴を、比べられる形にそろえる。
// scripts/upsert-stock-holdings.mjs からも読むので、他のファイルを import しない。

export interface DividendEvent {
  date: Date;
  amount: number;
}

const DAY_MS = 86400 * 1000;
/** 1年分として数える期間。配当落ち日は年によって数日ずれるので、1年より少し短くする */
const TRAILING_DAYS = 350;
/** 最後の配当からこの日数を超えたら、無配になったとみなす */
const SUSPENDED_DAYS = 400;

/**
 * 配当を日付順に並べ、株式分割の後の基準にそろえる。
 * Yahoo は過去の配当を分割後の基準に換算して返すが、分割と同じ日の配当だけは、換算済みのものと分割前のままのものがある。
 * そのままの額と分割比率で割った額のうち、前後の配当に近い方を使う。
 */
export function normalizeDividends(events: any): DividendEvent[] {
  const splits = Object.values(events?.splits ?? {})
    .map((s: any) => ({
      time: Number(s.date || 0),
      ratio: Number(s.denominator) > 0 ? Number(s.numerator) / Number(s.denominator) : 1,
    }))
    .filter((s) => s.ratio > 0);
  const raw = Object.values(events?.dividends ?? {})
    .map((d: any) => ({ time: Number(d.date || 0), amount: Number(d.amount || 0) }))
    .filter((d) => d.amount > 0)
    .sort((a, b) => a.time - b.time);

  return raw.map((d, i) => {
    const ratio = splits.filter((s) => Math.abs(s.time - d.time) < 86400).reduce((acc, s) => acc * s.ratio, 1);
    let amount = d.amount;
    if (ratio !== 1) {
      const neighbors = [raw[i - 1], raw[i + 1]].filter((n) => n !== undefined);
      const distance = (v: number) => neighbors.reduce((acc, n) => acc + Math.abs(Math.log(v / n.amount)), 0);
      if (distance(d.amount / ratio) < distance(d.amount)) amount = d.amount / ratio;
    }
    return { date: new Date(d.time * 1000), amount };
  });
}

/** 直近1年分の配当。最後の配当落ち日からさかのぼって数える(今日から数えると、次の配当が数日遅いだけで1回分抜ける) */
export function trailingDividends(list: DividendEvent[], now: Date): DividendEvent[] {
  const latest = list[list.length - 1];
  if (!latest || now.getTime() - latest.date.getTime() > SUSPENDED_DAYS * DAY_MS) return [];
  return list.filter((d) => latest.date.getTime() - d.date.getTime() < TRAILING_DAYS * DAY_MS);
}
