interface Props {
  winnerName: string;
  reason: string | null;
  onRestart: () => void;
  onMenu: () => void;
}

export function GameOverModal({ winnerName, reason, onRestart, onMenu }: Props) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050912]/60 backdrop-blur-[2px]">
      <div className="toast-pop w-[min(440px,90vw)] rounded-3xl border border-amber-300/40 bg-gradient-to-b from-[#2a2110] to-[#0b0f1c] p-8 text-center shadow-[0_30px_80px_rgba(0,0,0,0.75)]">
        <div className="text-5xl">🏆</div>
        <h2 className="mt-3 text-2xl font-black tracking-wide text-amber-200">{winnerName} 승리!</h2>
        {reason && <p className="mt-2 text-sm text-slate-300">{reason}</p>}
        <div className="mt-7 grid grid-cols-2 gap-3">
          <button
            onClick={onMenu}
            className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
          >
            메뉴로
          </button>
          <button
            onClick={onRestart}
            className="rounded-xl bg-sky-500 py-2.5 text-sm font-black text-white shadow-[0_6px_20px_rgba(14,165,233,0.45)] transition hover:bg-sky-400 active:scale-95"
          >
            다시 하기
          </button>
        </div>
      </div>
    </div>
  );
}
