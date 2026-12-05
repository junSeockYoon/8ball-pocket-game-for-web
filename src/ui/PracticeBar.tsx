import type { ReplayStatus } from '../game';

interface Props {
  compact?: boolean;
  stacked?: boolean;
  pocketedCount: number;
  shots: number;
  busy: boolean;
  replay: ReplayStatus;
  onResetRack: () => void;
  onPickUpCue: () => void;
  onReplayLast: () => void;
  onReplayAll: () => void;
  onStopReplay: () => void;
}

/** 연습 모드 전용: 진행 요약 + 랙 리셋 / 큐볼 집기 / 리플레이 */
export function PracticeBar({
  compact,
  stacked,
  pocketedCount,
  shots,
  busy,
  replay,
  onResetRack,
  onPickUpCue,
  onReplayLast,
  onReplayAll,
  onStopReplay,
}: Props) {
  const left = 15 - pocketedCount;
  return (
    <div
      className={`flex items-stretch justify-center ${
        stacked ? 'flex-col gap-1' : compact ? 'gap-1.5 px-2 pb-0.5' : 'gap-2 px-4 pb-1'
      }`}
    >
      <div
        className={`flex min-w-0 flex-1 items-center rounded-2xl border border-emerald-400/40 bg-emerald-500/10 ${
          compact ? 'gap-1.5 px-2 py-1' : 'gap-3 px-3 py-2 sm:px-4'
        }`}
        style={compact || stacked ? undefined : { maxWidth: 720 }}
      >
        <div
          className={`flex shrink-0 items-center justify-center rounded-full bg-emerald-500 font-black text-white ${
            compact ? 'h-6 w-6 text-[10px]' : 'h-9 w-9 text-sm'
          }`}
        >
          PR
        </div>
        <div className="min-w-0 flex-1">
          <div className={`font-bold text-white ${compact ? 'text-xs' : 'text-sm'}`}>연습 모드</div>
          <div className={`text-slate-300 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
            남은 공 <span className="font-bold text-white">{left}</span>
            <span className="mx-1.5 text-white/20">·</span>
            샷 <span className="font-bold text-white tabular-nums">{shots}</span>
            {replay.playing && (
              <>
                <span className="mx-1.5 text-white/20">·</span>
                <span className="text-emerald-200">
                  리플레이 {replay.index}/{replay.total}
                </span>
              </>
            )}
          </div>
        </div>
        <div className={`flex shrink-0 flex-wrap justify-end ${compact || stacked ? 'flex-col gap-1' : 'gap-1.5'}`}>
          {replay.playing ? (
            <button
              type="button"
              onClick={onStopReplay}
              className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-100"
            >
              중지
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !replay.canPlayLast}
                onClick={onReplayLast}
                className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-100 disabled:opacity-40"
              >
                마지막 샷
              </button>
              <button
                type="button"
                disabled={busy || !replay.canPlayAll}
                onClick={onReplayAll}
                className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-100 disabled:opacity-40"
              >
                전체 리플레이
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onPickUpCue}
                className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-100 disabled:opacity-40"
              >
                큐볼 집기
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onResetRack}
                className="rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-100 disabled:opacity-40"
              >
                랙 리셋
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
