import type { GameConfig, GamePhase } from '../game';

interface Props {
  phase: GamePhase;
  botTurn: boolean;
  config: GameConfig;
  shots: number;
  muted: boolean;
  onMenu: () => void;
  onToggleMute: () => void;
}

const STATUS: Record<GamePhase, { text: string; tone: string }> = {
  menu: { text: '대기 중', tone: 'bg-slate-400' },
  aiming: { text: '조준 중', tone: 'bg-emerald-400' },
  pulling: { text: '파워 조절 중', tone: 'bg-amber-400' },
  striking: { text: '타격!', tone: 'bg-rose-500' },
  rolling: { text: '공이 구르는 중…', tone: 'bg-sky-400' },
  placing: { text: '큐볼 배치', tone: 'bg-violet-400' },
  gameover: { text: '게임 종료', tone: 'bg-slate-400' },
};

const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' } as const;

export function Header({ phase, botTurn, config, shots, muted, onMenu, onToggleMute }: Props) {
  const st =
    botTurn && (phase === 'aiming' || phase === 'placing')
      ? { text: 'BOT 생각 중…', tone: 'bg-fuchsia-400' }
      : STATUS[phase];
  const modeLabel =
    config.mode === 'bot' ? `VS BOT · ${DIFF_LABEL[config.difficulty]}` : '2인 대전';

  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
      <div className="flex items-baseline gap-3 whitespace-nowrap">
        <h1 className="text-lg font-black tracking-[0.18em] text-white sm:text-xl">
          8-BALL <span className="text-sky-400">POOL</span>
        </h1>
        {phase !== 'menu' && (
          <span className="hidden whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tracking-widest text-slate-300 sm:inline">
            {modeLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-black/35 px-4 py-1.5 text-sm text-slate-200">
        <span className={`h-2.5 w-2.5 rounded-full ${st.tone} shadow-[0_0_10px_currentColor]`} />
        <span className="font-semibold">{st.text}</span>
        <span className="mx-1 h-4 w-px bg-white/15" />
        <span className="text-slate-400">샷</span>
        <span className="font-bold tabular-nums">{shots}</span>
      </div>

      <div className="flex items-center gap-2 whitespace-nowrap">
        <button
          onClick={onToggleMute}
          className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-medium text-slate-200 transition hover:bg-white/10 active:scale-95"
          title="사운드 켜기/끄기"
        >
          {muted ? '🔇 음소거' : '🔊 사운드'}
        </button>
        <button
          onClick={onMenu}
          className="rounded-lg bg-sky-500 px-4 py-1.5 text-sm font-bold text-white shadow-[0_4px_14px_rgba(14,165,233,0.4)] transition hover:bg-sky-400 active:scale-95"
        >
          새 게임
        </button>
      </div>
    </header>
  );
}
