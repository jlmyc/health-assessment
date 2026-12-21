import type { ProjectionPoint } from '@/lib/ui-types';

/** 轻量 SVG 折线图，无第三方依赖 */
export function ProjectionChart({ points }: { points: ProjectionPoint[] }) {
  if (points.length < 2) return null;

  const W = 320;
  const H = 150;
  const PAD = 18;
  const weights = points.map((p) => p.weightKg);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const span = max - min || 1;

  const x = (i: number) => PAD + (i / (points.length - 1)) * (W - PAD * 2);
  const y = (w: number) => PAD + ((max - w) / span) * (H - PAD * 2);

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.weightKg).toFixed(1)}`).join(' ');
  const area = `${path} L${x(points.length - 1).toFixed(1)},${H - PAD} L${x(0).toFixed(1)},${H - PAD} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="体重预测曲线">
      <defs>
        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2aa37c" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#2aa37c" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <line x1={PAD} y1={H - PAD} x2={W - PAD} y2={H - PAD} stroke="#dbe5df" strokeWidth="1" />
      <path d={area} fill="url(#areaFill)" />
      <path d={path} fill="none" stroke="#1f7a5c" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx={x(0)} cy={y(points[0].weightKg)} r="3.5" fill="#1f7a5c" />
      <circle
        cx={x(points.length - 1)}
        cy={y(points[points.length - 1].weightKg)}
        r="3.5"
        fill="#1f7a5c"
      />
      <text x={PAD} y={12} fontSize="10" fill="#6b7a72">
        {points[0].weightKg} kg
      </text>
      <text x={W - PAD} y={12} fontSize="10" fill="#6b7a72" textAnchor="end">
        {points[points.length - 1].weightKg} kg
      </text>
    </svg>
  );
}
