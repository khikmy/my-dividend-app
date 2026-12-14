import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { fetchJpyRate } from '@/lib/forex';
import { fetchFxHistory } from '@/lib/yahooFinance';

export async function POST() {
  try {
    const { data: records, error } = await supabase
      .from('foreignCurrency_records')
      .select('*');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!records || records.length === 0) {
      return NextResponse.json({ message: 'No currency records found', count: 0 });
    }

    const now = new Date().toISOString();
    const updatedList = [];
    let historyCount = 0;
    let historyErrorMsg: string | null = null;

    for (const record of records) {
      const rate = await fetchJpyRate(record.currency);
      if (rate !== null) {
        const jpy = Math.round(record.amount * rate);
        const { error: updateError } = await supabase
          .from('foreignCurrency_records')
          .update({
            rate,
            jpy,
            updated_at: now,
          })
          .eq('currency', record.currency);

        if (!updateError) {
          updatedList.push({ currency: record.currency, rate, jpy });
        }

        // 為替推移は別更新にして、列が未作成でもレート更新自体は成功させる
        const history = await fetchFxHistory(record.currency);
        if (history) {
          const { error: historyError } = await supabase
            .from('foreignCurrency_records')
            .update({
              rate_1m: history.price_1m,
              rate_3m: history.price_3m,
              rate_6m: history.price_6m,
              rate_1y: history.price_1y,
              rate_history: history.monthly,
            })
            .eq('currency', record.currency);
          if (historyError) historyErrorMsg = historyError.message;
          else historyCount++;
        }
      }
    }

    return NextResponse.json({
      success: true,
      updated_at: now,
      updatedCount: updatedList.length,
      historyCount,
      historyError: historyErrorMsg,
      data: updatedList,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Unknown error' }, { status: 500 });
  }
}

