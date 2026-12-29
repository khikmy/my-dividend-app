/** 表示テーマの選択。system は端末の設定に合わせる */
export type Theme = 'system' | 'light' | 'dark';

export const THEME_KEY = 'theme';

export const parseTheme = (v: string | null): Theme => (v === 'light' || v === 'dark' ? v : 'system');

/**
 * 画面が描かれる前に実行し、ダークのときに一瞬白く光るのを防ぐ。
 * <head> に文字列のまま入れるので、ほかの関数は使わない。
 */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');document.documentElement.classList.toggle('dark',t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))}catch(e){}`;
