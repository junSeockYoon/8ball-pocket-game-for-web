import type { GameConfig, GamePhase } from '../game';

interface Props {
  phase: GamePhase;
  botTurn: boolean;
  config: GameConfig;
  shots: number;
  muted: boolean;
  compact: boolean;
  /** 온라인 대결에서 상대 차례인가 */
  remoteTurn?: boolean;
  /** 회사 모드: 제목/상태 문구를 업무용처럼 바꾼다 */
  stealth?: boolean;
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

/** 회사 모드에서 쓰는 중립 상태 문구 */
const STEALTH_STATUS: Record<GamePhase, string> = {
  menu: '대기 중',
  aiming: '입력 중',
  pulling: '입력 중',
  striking: '실행',
  rolling: '계산 중…',
  placing: '입력 중',
  gameover: '완료',
};

/** 좁은 화면에서 쓰는 짧은 상태 문구 */
const SHORT_STATUS: Record<string, string> = {
  '파워 조절 중': '파워 조절',
  '공이 구르는 중…': '구르는 중',
  'BOT 생각 중…': 'BOT 생각',
};

const DIFF_LABEL = { easy: '쉬움', normal: '보통', hard: '어려움' } as const;

export function Header({
  phase,
  botTurn,
  config,
  shots,
  muted,
  compact,
  remoteTurn = false,
  stealth = false,
  onMenu,
  onToggleMute,
}: Props) {
  const waiting = (botTurn || remoteTurn) && (phase === 'aiming' || phase === 'placing');
  const st = waiting
    ? remoteTurn
      ? { text: '상대 차례', tone: 'bg-violet-400' }
      : { text: 'BOT 생각 중…', tone: 'bg-fuchsia-400' }
    : STATUS[phase];
  const statusText = stealth
    ? waiting
      ? '처리 중…'
      : STEALTH_STATUS[phase]
    : compact
      ? (SHORT_STATUS[st.text] ?? st.text)
      : st.text;
  const modeLabel =
    config.mode === 'online'
      ? '온라인 대결'
      : config.mode === 'bot'
        ? `VS BOT · ${DIFF_LABEL[config.difficulty]}`
        : config.mode === 'practice'
          ? '연습 모드'
          : config.mode === 'trick'
            ? '트릭샷'
            : '2인 대전';

  return (
    <header
      className={`flex items-center justify-between gap-2 ${
        compact ? 'px-3 py-1.5' : 'flex-wrap gap-y-2 px-4 py-3 sm:px-6'
      }`}
    >
      <div className="flex min-w-0 items-baseline gap-2 whitespace-nowrap">
        <h1 className={`font-black tracking-[0.14em] text-white ${compact ? 'text-sm' : 'text-lg sm:text-xl'}`}>
          {stealth ? (
            <>
              DATA <span className="text-sky-400">EXPLORER</span>
            </>
          ) : (
            <>
              8-BALL <span className="text-sky-400">POOL</span>
            </>
          )}
        </h1>
        {phase !== 'menu' && !stealth && (
          <span className="hidden whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tracking-widest text-slate-300 sm:inline">
            {modeLabel}
          </span>
        )}
      </div>

      <div
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-black/35 text-slate-200 ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-1.5 text-sm'
        }`}
      >
        <span className={`h-2.5 w-2.5 rounded-full ${st.tone} shadow-[0_0_10px_currentColor]`} />
        <span className="font-semibold">{statusText}</span>
        <span className="mx-1 h-4 w-px bg-white/15" />
        <span className="text-slate-400">{stealth ? '건수' : '샷'}</span>
        <span className="font-bold tabular-nums">{shots}</span>
      </div>

      <div className="flex items-center gap-2 whitespace-nowrap">
        <button
          onClick={onToggleMute}
          className={`rounded-lg border border-white/10 bg-white/5 font-medium text-slate-200 transition hover:bg-white/10 active:scale-95 ${
            compact ? 'px-2 py-1 text-sm' : 'px-3 py-1.5 text-sm'
          }`}
          title="사운드 켜기/끄기"
        >
          {muted ? '🔇' : '🔊'}
          <span className={compact ? 'sr-only' : 'ml-1'}>{muted ? '음소거' : '사운드'}</span>
        </button>
        <button
          onClick={onMenu}
          className={`rounded-lg bg-sky-500 font-bold text-white shadow-[0_4px_14px_rgba(14,165,233,0.4)] transition hover:bg-sky-400 active:scale-95 ${
            compact ? 'px-2.5 py-1 text-xs' : 'px-4 py-1.5 text-sm'
          }`}
        >
          {compact ? '메뉴' : '새 게임'}
        </button>
      </div>
    </header>
  );
}
