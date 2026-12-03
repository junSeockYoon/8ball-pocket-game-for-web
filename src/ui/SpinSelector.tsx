import { useRef } from 'react';

interface Props {
  spin: { side: number; top: number };
  /** true 이면 값만 보여주고 조작은 막는다 (봇 차례 등) */
  disabled?: boolean;
  /** 원의 지름(px) */
  size?: number;
  onChange: (side: number, top: number) => void;
  /** 작은 글씨 설명(타점 이름)을 숨긴다 */
  hideLabel?: boolean;
}

/** "팔로우 40% · 오른쪽 20%" 같은 설명 */
export function describeSpin(spin: { side: number; top: number }): string {
  const parts: string[] = [];
  const t = Math.round(Math.abs(spin.top) * 100);
  const s = Math.round(Math.abs(spin.side) * 100);
  if (t >= 3) parts.push(`${spin.top > 0 ? '팔로우' : '드로우'} ${t}%`);
  if (s >= 3) parts.push(`${spin.side > 0 ? '오른쪽' : '왼쪽'} ${s}%`);
  return parts.length ? parts.join(' · ') : '중앙 (스핀 없음)';
}

/** 터치 화면용 작은 버튼: 지금 타점을 보여주고, 누르면 큰 선택기를 연다 */
export function SpinBadge({
  spin,
  active,
  onClick,
}: {
  spin: { side: number; top: number };
  active: boolean;
  onClick: () => void;
}) {
  const size = 26;
  const rho = size / 2 - 5;
  return (
    <button
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold ${
        active ? 'bg-sky-500 text-white' : 'border border-white/15 bg-white/10 text-slate-200'
      }`}
    >
      <span
        className="relative inline-block rounded-full border border-white/40"
        style={{
          width: size,
          height: size,
          background: 'radial-gradient(circle at 34% 30%, #ffffff 0%, #eceff3 50%, #b9c0cb 100%)',
        }}
      >
        <span
          className="absolute rounded-full bg-rose-500"
          style={{
            width: 8,
            height: 8,
            left: size / 2 + spin.side * rho - 4,
            top: size / 2 - spin.top * rho - 4,
          }}
        />
      </span>
      스핀
    </button>
  );
}

/**
 * 큐볼을 정면에서 본 모습. 점을 끌어 타점을 정한다.
 * 위 = 팔로우(앞으로 밀려 나감), 아래 = 드로우(뒤로 끌려옴), 좌우 = 사이드 스핀(잉글리시).
 */
export function SpinSelector({ spin, disabled = false, size = 96, onChange, hideLabel = false }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const dot = 7;
  const rho = size / 2 - dot - 2;

  const setFrom = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    // 눈에 보이는 가장자리(원 반지름 rho) = 최대 타점
    const side = (clientX - cx) / (rho * (r.width / size));
    const top = -(clientY - cy) / (rho * (r.height / size));
    onChange(side, top);
  };

  const dx = spin.side * rho;
  const dy = -spin.top * rho;
  const centered = Math.abs(spin.side) < 0.03 && Math.abs(spin.top) < 0.03;

  return (
    <div className="flex select-none flex-col items-center gap-1">
      <div
        ref={ref}
        role="slider"
        aria-label="큐볼 타점"
        aria-valuetext={describeSpin(spin)}
        className={`relative touch-none rounded-full border border-white/25 shadow-[inset_0_-6px_14px_rgba(0,0,0,0.35),0_4px_12px_rgba(0,0,0,0.4)] ${
          disabled ? 'opacity-60' : 'cursor-crosshair'
        }`}
        style={{
          width: size,
          height: size,
          background: 'radial-gradient(circle at 34% 30%, #ffffff 0%, #eceff3 45%, #b9c0cb 100%)',
        }}
        onPointerDown={(e) => {
          if (disabled) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* 포인터 캡처를 지원하지 않는 환경 */
          }
          dragging.current = true;
          setFrom(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (dragging.current) setFrom(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onDoubleClick={() => {
          if (!disabled) onChange(0, 0);
        }}
      >
        {/* 최대 타점 한계 링 + 십자선 */}
        <div
          className="pointer-events-none absolute rounded-full border border-slate-500/40"
          style={{ inset: dot + 2 - 1 }}
        />
        <div className="pointer-events-none absolute inset-y-[14%] left-1/2 w-px bg-slate-500/35" />
        <div className="pointer-events-none absolute inset-x-[14%] top-1/2 h-px bg-slate-500/35" />
        {/* 표시 라벨 */}
        <span className="pointer-events-none absolute left-1/2 top-[7%] -translate-x-1/2 text-[8px] font-bold text-slate-500">
          위
        </span>
        <span className="pointer-events-none absolute bottom-[7%] left-1/2 -translate-x-1/2 text-[8px] font-bold text-slate-500">
          아래
        </span>
        {/* 타점 */}
        <div
          className={`pointer-events-none absolute rounded-full border border-white/80 shadow-[0_1px_4px_rgba(0,0,0,0.6)] ${
            centered ? 'bg-slate-500' : 'bg-rose-500'
          }`}
          style={{
            width: dot * 2,
            height: dot * 2,
            left: size / 2 + dx - dot,
            top: size / 2 + dy - dot,
          }}
        />
      </div>
      {!hideLabel && (
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-medium leading-none text-slate-300">{describeSpin(spin)}</span>
          {!disabled && !centered && (
            <button
              className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold leading-none text-slate-200 active:bg-white/20"
              onClick={() => onChange(0, 0)}
            >
              초기화
            </button>
          )}
        </div>
      )}
    </div>
  );
}
