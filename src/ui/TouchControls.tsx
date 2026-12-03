import { useRef, type ReactNode } from 'react';
import type { GamePhase } from '../game';

interface Props {
  phase: GamePhase;
  power: number;
  botTurn: boolean;
  canPlace: boolean;
  onBegin: () => void;
  onPower: (power: number) => void;
  onEnd: () => void;
  onNudge: (delta: number) => void;
  onPlace: () => void;
  /** bar: 세로 모드 한 줄 / panel: 가로 모드 옆 패널 (조준 버튼 위, 파워 바 아래) */
  variant?: 'bar' | 'panel';
}

const NUDGE = 0.012;

/** 터치 전용: 조준은 테이블 드래그, 발사는 이 바를 당겨서 */
export function TouchControls({
  phase,
  power,
  botTurn,
  canPlace,
  onBegin,
  onPower,
  onEnd,
  onNudge,
  onPlace,
  variant = 'bar',
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const busy = botTurn || phase === 'rolling' || phase === 'striking' || phase === 'menu' || phase === 'gameover';
  const placing = phase === 'placing' && !botTurn;

  const powerAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect();
    const t = (clientX - r.left) / r.width;
    return t < 0 ? 0 : t > 1 ? 1 : t;
  };

  const panel = variant === 'panel';

  const nudgeLeft = (
    <NudgeButton label="조준 왼쪽" onStep={() => onNudge(-NUDGE)} disabled={busy || placing} wide={panel}>
      ‹
    </NudgeButton>
  );
  const nudgeRight = (
    <NudgeButton label="조준 오른쪽" onStep={() => onNudge(NUDGE)} disabled={busy || placing} wide={panel}>
      ›
    </NudgeButton>
  );

  return (
    <div
      className={
        panel
          ? 'flex flex-col gap-2 select-none'
          : 'flex items-center gap-2 px-2 pt-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] select-none'
      }
    >
      {panel ? (
        <div className="flex gap-2">
          {nudgeLeft}
          {nudgeRight}
        </div>
      ) : (
        nudgeLeft
      )}

      {placing ? (
        <button
          onClick={onPlace}
          disabled={!canPlace}
          className="h-12 flex-1 rounded-xl bg-violet-500 text-sm font-black text-white shadow-[0_6px_18px_rgba(139,92,246,0.4)] transition active:scale-[0.98] disabled:bg-white/10 disabled:text-slate-500 disabled:shadow-none"
        >
          {canPlace ? '여기에 놓기' : '다른 공과 겹칩니다'}
        </button>
      ) : (
        <div
          ref={trackRef}
          className={`relative h-12 flex-1 overflow-hidden rounded-xl border border-white/15 bg-black/50 shadow-[inset_0_2px_8px_rgba(0,0,0,0.65)] ${
            busy ? 'opacity-50' : 'touch-none'
          }`}
          onPointerDown={(e) => {
            if (busy || !trackRef.current) return;
            try {
              trackRef.current.setPointerCapture(e.pointerId);
            } catch {
              /* 포인터 캡처를 지원하지 않는 환경 */
            }
            dragging.current = true;
            onBegin();
            onPower(powerAt(e.clientX));
          }}
          onPointerMove={(e) => {
            if (!dragging.current) return;
            onPower(powerAt(e.clientX));
          }}
          onPointerUp={(e) => {
            if (!dragging.current) return;
            dragging.current = false;
            onPower(powerAt(e.clientX));
            onEnd();
          }}
          onPointerCancel={() => {
            if (!dragging.current) return;
            dragging.current = false;
            onPower(0);
            onEnd();
          }}
        >
          <div
            className="absolute inset-y-0 left-0"
            style={{
              width: `${power * 100}%`,
              background: 'linear-gradient(90deg, #22c55e 0%, #eab308 62%, #ef4444 100%)',
            }}
          />
          <div className="relative flex h-full items-center justify-center px-3 text-sm font-bold text-white">
            {busy ? '잠시만요…' : power > 0.02 ? `${Math.round(power * 100)}%  놓고 발사` : '여기를 당겨 발사'}
          </div>
        </div>
      )}

      {!panel && nudgeRight}
    </div>
  );
}

function NudgeButton({
  label,
  disabled,
  onStep,
  children,
  wide = false,
}: {
  label: string;
  disabled: boolean;
  onStep: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const timer = useRef<number>(0);
  const stop = () => {
    window.clearInterval(timer.current);
    timer.current = 0;
  };
  return (
    <button
      aria-label={label}
      disabled={disabled}
      className={`h-12 shrink-0 rounded-xl ${wide ? 'flex-1' : 'w-11'} border border-white/15 bg-white/10 text-2xl font-bold text-white transition active:bg-white/20 disabled:opacity-30`}
      onPointerDown={(e) => {
        if (disabled) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* 포인터 캡처를 지원하지 않는 환경 */
        }
        onStep();
        stop();
        timer.current = window.setInterval(onStep, 70);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    >
      {children}
    </button>
  );
}
