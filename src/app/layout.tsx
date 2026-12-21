import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '轻衡 · 健康测评',
  description: '3 分钟了解你的身体，获得个性化体重管理方案',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
