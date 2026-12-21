import { FunnelClient } from '@/components/FunnelClient';

export default function HomePage() {
  return (
    <main className="shell">
      <div className="topbar">
        <div className="logo">
          <span className="logo-dot">轻</span>
          轻衡健康
        </div>
        <span className="tag">3 分钟健康测评</span>
      </div>
      <FunnelClient />
    </main>
  );
}
