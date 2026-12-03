import { ballColor } from '../game';

interface Props {
  id: number;
  size?: number;
  dim?: boolean;
}

/** HUD 용 작은 공 아이콘 (CSS 그라데이션) */
export function BallIcon({ id, size = 30, dim = false }: Props) {
  const color = ballColor(id);
  const stripe = id >= 9;
  const background = stripe
    ? `linear-gradient(180deg, #f4f1e8 0 24%, ${color} 24% 76%, #f4f1e8 76% 100%)`
    : color;
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full transition-all duration-300"
      style={{
        width: size,
        height: size,
        background,
        boxShadow: dim
          ? 'inset 0 0 0 1px rgba(255,255,255,0.08)'
          : '0 2px 5px rgba(0,0,0,0.55), inset -2px -3px 6px rgba(0,0,0,0.35)',
        opacity: dim ? 0.22 : 1,
        filter: dim ? 'grayscale(0.7)' : 'none',
      }}
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{
          background:
            'radial-gradient(circle at 32% 28%, rgba(255,255,255,0.85) 0, rgba(255,255,255,0.15) 28%, transparent 46%)',
        }}
      />
      <span
        className="relative flex items-center justify-center rounded-full bg-[#f4f1e8] font-extrabold leading-none text-black"
        style={{ width: size * 0.5, height: size * 0.5, fontSize: size * (id >= 10 ? 0.27 : 0.33) }}
      >
        {id}
      </span>
    </span>
  );
}
