import colors from 'tailwindcss/colors';

/**
 * 画面の配色。
 * ライトの色は Tailwind 標準 + brandColors。ダークの色は darkColors に、
 * 使い道(背景・文字・線)ごとに書く。同じ slate-900 でも、背景なら「濃いボタン」、
 * 文字なら「一番目立つ文字」で、ダークでの向きが逆になるため分けている。
 *
 * 画面側は bg-white や text-slate-500 をそのまま書けば、両方のテーマに対応する。
 * ここに無い色は、ダークでもライトと同じ色になる。
 */

type Shades = Record<string, string>;

/** 標準色の blue / red / green / violet を、少し明るく丸みのある色に差し替えたもの */
export const brandColors: Record<string, Shades> = {
  // 主色: やさしい藍
  blue: {
    50: '#eef2fc',
    100: '#dce4f8',
    200: '#bac8f1',
    300: '#93a8e8',
    400: '#6f87d6',
    500: '#5874cc',
    600: '#4a68c4',
    700: '#3c55a6',
    800: '#314688',
    900: '#283869',
  },
  // 赤字・警告: やわらかい朱
  red: {
    50: '#fdf0ee',
    100: '#fadcd8',
    200: '#f4bbb3',
    300: '#ec9488',
    400: '#e6766a',
    500: '#e0554a',
    600: '#d04a3f',
    700: '#b03a31',
    800: '#8d2f28',
    900: '#702620',
  },
  rose: { 500: '#e0554a', 600: '#d04a3f' },
  // 黒字: 明るい緑
  green: {
    50: '#edf8f2',
    100: '#d4efe1',
    200: '#a9dfc3',
    300: '#79caa2',
    400: '#4fb384',
    500: '#2f9e6b',
    600: '#278a5c',
    700: '#206f4b',
    800: '#1b583d',
    900: '#154432',
  },
  // 補助ボタン: 藤色
  violet: {
    50: '#f4f0fb',
    100: '#e7def6',
    500: '#8f6fcb',
    600: '#7e5ec0',
    700: '#6a4aa6',
  },
};

type Usage = 'bg' | 'text' | 'border';

const darkColors: Record<Usage, Record<string, string>> = {
  bg: {
    white: '#1e293b', // カード・メニュー
    'slate-50': '#0f172a', // 画面の背景・カードの中の枠
    'slate-100': '#334155',
    'slate-200': '#334155',
    'slate-300': '#475569',
    'slate-900': '#475569', // 濃いボタン・通知。背景に沈まないように明るくする
    'blue-50': '#2b3c6e',
    'red-50': '#45201e',
    'red-100': '#5a2824',
    'amber-50': '#423014',
    'amber-100': '#5c4014',
    'emerald-50': '#11342d',
    'sky-100': '#163c54',
  },
  text: {
    'slate-900': '#f1f5f9',
    'slate-800': '#e2e8f0',
    'slate-700': '#cbd5e1',
    'slate-600': '#b0bcce',
    'slate-500': '#9aa8bd',
    'slate-400': '#8493aa',
    'blue-600': '#a5b7ee',
    'blue-700': '#bac8f1',
    'blue-800': '#cbd6f5',
    'blue-900': '#dce4f8',
    'red-500': '#ec9488',
    'red-600': '#ec9488',
    'red-700': '#f1a69c',
    'red-800': '#fadcd8',
    'rose-600': '#ec9488',
    'green-600': '#79caa2',
    'green-700': '#94d6b5',
    'green-800': '#a9dfc3',
    'emerald-600': '#34d399',
    'emerald-700': '#6ee7b7',
    'emerald-800': '#a7f3d0',
    'emerald-900': '#d1fae5',
    'amber-600': '#fbbf24',
    'amber-700': '#fcd34d',
    'amber-800': '#fde078',
    'sky-800': '#bae6fd',
  },
  border: {
    'slate-50': '#2d3a4e',
    'slate-100': '#2d3a4e',
    'slate-200': '#3b4a61',
    'slate-300': '#4f5f77',
    'blue-100': '#34467a',
    'blue-200': '#425896',
    'blue-600': '#7d97e6',
    'red-200': '#78342e',
    'amber-200': '#78541c',
    'amber-300': '#926824',
    'emerald-100': '#184e42',
    'emerald-200': '#1e6050',
  },
};

const lightHex = (key: string): string => {
  if (key === 'white') return '#ffffff';
  const [name, shade] = key.split('-');
  return brandColors[name]?.[shade] ?? (colors as unknown as Record<string, Shades>)[name][shade];
};

/** '#1e293b' → '30 41 59'(bg-white/95 のような透明度つきの指定に使える形) */
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

const cssVariables = (pick: (key: string, dark: string) => string) =>
  Object.fromEntries(
    Object.entries(darkColors).flatMap(([usage, table]) =>
      Object.entries(table).map(([key, dark]) => [`--${usage}-${key}`, channels(pick(key, dark))])
    )
  );

export const lightVariables = cssVariables((key) => lightHex(key));
export const darkVariables = cssVariables((_, dark) => dark);

/** Tailwind の backgroundColor / textColor / borderColor に渡す、CSS 変数を見る色 */
export const themedColors = (usage: Usage) => {
  const out: Record<string, string | Shades> = {};
  for (const key of Object.keys(darkColors[usage])) {
    const value = `rgb(var(--${usage}-${key}) / <alpha-value>)`;
    const [name, shade] = key.split('-');
    if (shade) out[name] = { ...(out[name] as Shades | undefined), [shade]: value };
    else out[name] = value;
  }
  return out;
};
