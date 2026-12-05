import { BallIcon } from './BallIcon';
import type { ChallengeStatus, ReplayStatus } from '../game';

interface Props {
  challenge: ChallengeStatus;
  shots: number;
  compact?: boolean;
  stacked?: boolean;
  busy: boolean;
  replay: ReplayStatus;
  onReset: () => void;
  onPickUpCue: () => void;
  onReplayLast: () => void;
  onStopReplay: () => void;
}

/** 트릭샷 진행 + 리플레이/리셋 조작 */
export function ChallengeBar({
  challenge,
  shots,
  compact,
  stacked,
  busy,
  replay,
  onReset,
  onPickUpCue,
  onReplayLast,
  onStopReplay,
}: Props) {
  return (
    <div
      className={`flex items-stretch justify-center ${
        stacked ? 'flex-col gap-1' : compact ? 'gap-1.5 px-2 pb-0.5' : 'gap-2 px-4 pb-1'
      }`}
    >
      <div
        className={`flex min-w-0 flex-1 flex-col rounded-2xl border border-amber-400/35 bg-amber-500/10 ${
          compact ? 'gap-1 px-2 py-1.5' : 'gap-1.5 px-3 py-2 sm:px-4'
        }`}
        style={compact || stacked ? undefined : { maxWidth: 760 }}
      >
        <div className="flex items-center gap-2">
          <div
            className={`flex shrink-0 items-center justify-center rounded-full bg-amber-500 font-black text-white ${
              compact ? 'h-6 w-6 text-[10px]' : 'h-9 w-9 text-sm'
            }`}
          >
            TR
          </div>
          <div className="min-w-0 flex-1">
            <div className={`truncate font-bold text-white ${compact ? 'text-xs' : 'text-sm'}`}>
              {challenge.title}
            </div>
            <div className={`text-slate-300 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
              샷 <span className="font-bold text-white tabular-nums">{shots}</span>
              <span className="text-slate-500">/{challenge.maxShots}</span>
              {replay.playing && (
                <>
                  <span className="mx-1.5 text-white/20">·</span>
                  <span className="text-amber-200">
                    리플레이 {replay.index}/{replay.total}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[10px] font-semibold tracking-wider text-amber-200/80">목표</span>
          {challenge.targets.map((id) => (
            <BallIcon
              key={id}
              id={id}
              size={compact ? 14 : 18}
              dim={!challenge.remaining.includes(id)}
            />
          ))}
        </div>

        <div className={`flex flex-wrap ${compact || stacked ? 'gap-1' : 'gap-1.5'}`}>
          {replay.playing ? (
            <button
              type="button"
              onClick={onStopReplay}
              className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-100"
            >
              리플레이 중지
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
                disabled={busy}
                onClick={onPickUpCue}
                className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-100 disabled:opacity-40"
              >
                큐볼 집기
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onReset}
                className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 disabled:opacity-40"
              >
                다시 도전
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
