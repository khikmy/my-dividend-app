import type { Metadata } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';
import { THEME_INIT_SCRIPT } from '@/lib/theme';

export const metadata: Metadata = {
  title: '資産管理アプリ | 配当金ダッシュボード',
  description: '配当金・外貨・税金管理アプリケーション',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // 下のスクリプトが class を先に付けるので、サーバーとの差の警告を止める
    <html lang="ja" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased lg:flex">
        <Navbar />
        <div className="flex-1 min-w-0 flex flex-col min-h-screen">
          <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            {children}
          </main>
          <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-400">
            © {new Date().getFullYear()} 資産管理アプリ
          </footer>
        </div>
      </body>
    </html>
  );
}
