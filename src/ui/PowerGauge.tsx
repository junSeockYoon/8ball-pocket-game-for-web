interface Props {
  /** 0..1 */
  power: number;
  active: boolean;
}

/** 세로 파워 게이지 (드래그 중에만 켜진다) */
export function PowerGauge({ power, active }: Props) {
  const pct = Math.round(power * 100);
  return (
    <div className="flex h-full min-h-[220px] w-11 flex-col items-center justify-center gap-2 select-none sm:w-16">
      <div className="text-[10px] font-semibold tracking-[0.25em] text-slate-400">POWER</div>
      <div
        className={`relative w-7 flex-1 overflow-hidden rounded-full border border-white/15 bg-black/50 p-[3px] shadow-[inset_0_2px_8px_rgba(0,0,0,0.7)] transition-opacity ${
          active ? 'opacity-100' : 'opacity-55'
        }`}
        style={{ maxHeight: 380 }}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full">
          {/* 전체 그라데이션 */}
          <div
            className="absolute inset-0"
            style={{ background: 'linear-gradient(to top, #22c55e 0%, #eab308 55%, #ef4444 100%)' }}
          />
          {/* 비어있는 부분을 덮는 마스크 */}
          <div
            className="absolute inset-x-0 top-0 bg-[#0b1020]"
            style={{ height: `${(1 - power) * 100}%`, transition: active ? 'none' : 'height 0.25s ease-out' }}
          />
          {/* 눈금 */}
          {[0.25, 0.5, 0.75].map((t) => (
            <div
              key={t}
              className="absolute inset-x-0 h-px bg-white/35"
              style={{ bottom: `${t * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 rounded-full shadow-[inset_3px_0_5px_rgba(255,255,255,0.18)]" />
        </div>
      </div>
      <div
        className={`w-full text-center text-lg font-bold tabular-nums transition-colors ${
          active ? 'text-white' : 'text-slate-500'
        }`}
      >
        {pct}
        <span className="text-xs font-medium text-slate-400">%</span>
      </div>
    </div>
  );
}
