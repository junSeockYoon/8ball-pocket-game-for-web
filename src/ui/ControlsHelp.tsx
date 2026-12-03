import type { GamePhase } from '../game';

function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-slate-100 shadow-[0_2px_0_rgba(0,0,0,0.5)]">
      {children}
    </kbd>
  );
}

interface Props {
  phase: GamePhase;
  botTurn: boolean;
  remoteTurn?: boolean;
}

export function ControlsHelp({ phase, botTurn, remoteTurn = false }: Props) {
  if (remoteTurn && phase !== 'rolling' && phase !== 'gameover') {
    return <div className="text-xs text-violet-300/90">상대가 샷을 준비하고 있습니다…</div>;
  }
  if (botTurn && phase !== 'rolling' && phase !== 'gameover') {
    return <div className="text-xs text-fuchsia-300/90">BOT이 샷을 준비하고 있습니다…</div>;
  }
  if (phase === 'placing') {
    return (
      <div className="text-xs text-violet-200">
        <Key>마우스 이동</Key> 큐볼 위치 선택 · <Key>클릭</Key> 배치 (빈 공간만 가능)
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-slate-400">
      <span>
        <Key>마우스 이동</Key> 조준
      </span>
      <span>
        <Key>클릭 + 뒤로 드래그</Key> 파워
      </span>
      <span>
        <Key>버튼 놓기</Key> 발사
      </span>
      <span>
        <Key>ESC</Key> / <Key>우클릭</Key> 취소
      </span>
    </div>
  );
}
