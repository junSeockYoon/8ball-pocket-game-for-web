/** 온라인 대결 중 상대와의 연결이 끊어졌을 때 */
export function NetLostModal({ onMenu }: { onMenu: () => void }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050912]/70 backdrop-blur-[2px]">
      <div className="toast-pop w-[min(400px,90vw)] rounded-3xl border border-rose-400/40 bg-gradient-to-b from-[#2a1017] to-[#0b0f1c] p-8 text-center shadow-[0_30px_80px_rgba(0,0,0,0.75)]">
        <div className="text-4xl">📡</div>
        <h2 className="mt-3 text-xl font-black tracking-wide text-rose-200">상대와 연결이 끊어졌어요</h2>
        <p className="mt-2 text-sm text-slate-300">상대가 나갔거나 네트워크가 불안정합니다.</p>
        <button
          onClick={onMenu}
          className="mt-6 w-full rounded-xl bg-sky-500 py-2.5 text-sm font-black text-white shadow-[0_6px_20px_rgba(14,165,233,0.45)] transition hover:bg-sky-400 active:scale-95"
        >
          메뉴로
        </button>
      </div>
    </div>
  );
}
