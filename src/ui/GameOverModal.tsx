/** 온라인 대결에서 재대결 진행 상황 */
export type RematchState = 'none' | 'waiting' | 'incoming' | 'lost';

interface Props {
  winnerName: string;
  reason: string | null;
  onRestart: () => void;
  onMenu: () => void;
  /** 온라인 대결이면 재대결 상태 (아니면 undefined) */
  rematch?: RematchState;
  /** 연습 모드 테이블 클리어 */
  practice?: boolean;
  /** 트릭샷 결과 */
  trick?: 'success' | 'fail';
  /** 리플레이 가능하면 표시 */
  canReplay?: boolean;
  onReplay?: () => void;
}

const REMATCH_LABEL: Record<RematchState, string> = {
  none: '재대결',
  waiting: '상대 응답 기다리는 중…',
  incoming: '재대결 수락',
  lost: '연결 끊김',
};

export function GameOverModal({
  winnerName,
  reason,
  onRestart,
  onMenu,
  rematch,
  practice = false,
  trick,
  canReplay = false,
  onReplay,
}: Props) {
  const online = rematch !== undefined;
  const disabled = rematch === 'waiting' || rematch === 'lost';
  const title = trick
    ? trick === 'success'
      ? '트릭샷 성공!'
      : '도전 실패'
    : practice
      ? '테이블 클리어!'
      : `${winnerName} 승리!`;
  const emoji = trick === 'fail' ? '💨' : practice || trick === 'success' ? '✨' : '🏆';
  const restartLabel = online
    ? REMATCH_LABEL[rematch]
    : trick
      ? '다시 도전'
      : practice
        ? '다시 연습'
        : '다시 하기';

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#050912]/60 backdrop-blur-[2px]">
      <div className="toast-pop w-[min(440px,90vw)] rounded-3xl border border-amber-300/40 bg-gradient-to-b from-[#2a2110] to-[#0b0f1c] p-8 text-center shadow-[0_30px_80px_rgba(0,0,0,0.75)]">
        <div className="text-5xl">{emoji}</div>
        <h2 className="mt-3 text-2xl font-black tracking-wide text-amber-200">{title}</h2>
        {reason && <p className="mt-2 text-sm text-slate-300">{reason}</p>}
        {rematch === 'incoming' && <p className="mt-2 text-sm text-violet-200">상대가 재대결을 원해요</p>}
        <div className={`mt-7 grid gap-3 ${canReplay && onReplay ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {canReplay && onReplay && (
            <button
              onClick={onReplay}
              className="rounded-xl border border-amber-300/40 bg-amber-500/15 py-2.5 text-sm font-bold text-amber-100 transition hover:bg-amber-500/25 active:scale-95"
            >
              리플레이 보기
            </button>
          )}
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={onMenu}
              className="rounded-xl border border-white/15 bg-white/5 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
            >
              {online ? '나가기' : '메뉴로'}
            </button>
            <button
              onClick={onRestart}
              disabled={disabled}
              className="rounded-xl bg-sky-500 py-2.5 text-sm font-black text-white shadow-[0_6px_20px_rgba(14,165,233,0.45)] transition enabled:hover:bg-sky-400 enabled:active:scale-95 disabled:opacity-50"
            >
              {restartLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
