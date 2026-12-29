'use client';

import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { THEME_KEY, Theme, parseTheme } from '@/lib/theme';

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: '自動', icon: Monitor },
  { value: 'light', label: 'ライト', icon: Sun },
  { value: 'dark', label: 'ダーク', icon: Moon },
];

// 保存できない環境(プライベートブラウズなど)でも、その場の切り替えは効くようにする
const readTheme = (): Theme => {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
};
const saveTheme = (theme: Theme) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {}
};

/** 選んだテーマを <html> に反映する。「自動」の間は、端末の設定の変化にも追従する */
export function useTheme() {
  // サーバー側では選択が分からないので、読み込むまでは null(どれも選択中にしない)
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => setTheme(readTheme()), []);

  useEffect(() => {
    if (!theme) return;
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && system.matches));
    apply();
    if (theme !== 'system') return;
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [theme]);

  const select = (next: Theme) => {
    saveTheme(next);
    setTheme(next);
  };
  return { theme, select };
}

export default function ThemeToggle({ theme, onSelect }: { theme: Theme | null; onSelect: (theme: Theme) => void }) {
  return (
    <div role="group" aria-label="表示テーマ" className="flex gap-1 p-1 rounded-xl bg-slate-50 border border-slate-200">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => onSelect(value)}
          aria-pressed={theme === value}
          title={value === 'system' ? '端末の設定に合わせる' : undefined}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2 lg:py-1.5 rounded-lg text-xs whitespace-nowrap ${
            theme === value ? 'bg-white text-blue-700 font-semibold shadow-sm' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {label}
        </button>
      ))}
    </div>
  );
}
