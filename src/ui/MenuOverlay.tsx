import { useMemo, useState } from 'react';
import {
  dailyChallenge,
  TRICK_CHALLENGES,
  type Difficulty,
  type GameConfig,
  type GameMode,
} from '../game';
import type { OnlineSession } from '../net/OnlineSession';
import { StealthPanel } from '../stealth/StealthPanel';
import { OnlinePanel } from './OnlinePanel';
import type { StealthController } from '../stealth/useStealth';

interface Props {
  initial: GameConfig;
  onStart: (config: GameConfig) => void;
  /** 이어할 수 있는 저장본의 샷 수 (없으면 null) */
  resumeShots: number | null;
  onResume: () => void;
  stealth: StealthController;
  session: OnlineSession;
}

const DIFFS: Array<{ id: Difficulty; label: string; desc: string }> = [
  { id: 'easy', label: '쉬움', desc: '조준이 흔들리고 가끔 실수해요' },
  { id: 'normal', label: '보통', desc: '꽤 정확하고 다음 샷도 생각해요' },
  { id: 'hard', label: '어려움', desc: '거의 오차 없이 포지션 플레이까지' },
];

export function MenuOverlay({ initial, onStart, resumeShots, onResume, stealth, session }: Props) {
  const canResume = resumeShots !== null && resumeShots > 0;
  const [mode, setMode] = useState<GameMode>(initial.mode === 'online' ? 'bot' : initial.mode);
  const [difficulty, setDifficulty] = useState<Difficulty>(initial.difficulty);
  const [challengeId, setChallengeId] = useState<string>(
    initial.challengeId?.startsWith('daily') ? 'daily' : (initial.challengeId ?? 'daily'),
  );
  const today = useMemo(() => dailyChallenge(), []);

  const start = () => {
    if (mode === 'trick') onStart({ mode, difficulty, challengeId });
    else onStart({ mode, difficulty });
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#050912]/80 p-3 backdrop-blur-sm">
      <div className="my-auto w-[min(560px,100%)] rounded-3xl border border-white/10 bg-gradient-to-b from-[#121a2e] to-[#0a0f1e] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.7)] sm:p-8">
        <div className="text-center">
          <h2 className="text-2xl font-black tracking-[0.16em] text-white sm:text-3xl sm:tracking-[0.2em]">
            {stealth.enabled ? (
              <>
                DATA <span className="text-sky-400">EXPLORER</span>
              </>
            ) : (
              <>
                8-BALL <span className="text-sky-400">POOL</span>
              </>
            )}
          </h2>
          <p className="mt-2 text-sm text-slate-400">모드를 고르고 게임을 시작하세요</p>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <ModeCard
            selected={mode === 'bot'}
            onClick={() => setMode('bot')}
            title="봇 대결"
            desc="컴퓨터와 겨루기"
            icon="🤖"
          />
          <ModeCard
            selected={mode === 'local'}
            onClick={() => setMode('local')}
            title="2인 대전"
            desc="한 화면 대전"
            icon="👥"
          />
          <ModeCard
            selected={mode === 'practice'}
            onClick={() => setMode('practice')}
            title="연습"
            desc="자유 샷 연습"
            icon="🎯"
          />
          <ModeCard
            selected={mode === 'trick'}
            onClick={() => setMode('trick')}
            title="트릭샷"
            desc="고정 배치 도전"
            icon="✨"
          />
        </div>

        {mode === 'bot' && (
          <div className="mt-6">
            <div className="mb-2 text-xs font-semibold tracking-[0.2em] text-slate-400">난이도</div>
            <div className="grid grid-cols-3 gap-2">
              {DIFFS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDifficulty(d.id)}
                  className={`rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.97] ${
                    difficulty === d.id
                      ? 'border-sky-400/80 bg-sky-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-sm font-bold">{d.label}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-400">{d.desc}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'trick' && (
          <div className="mt-6">
            <div className="mb-2 text-xs font-semibold tracking-[0.2em] text-slate-400">챌린지</div>
            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => setChallengeId('daily')}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                  challengeId === 'daily'
                    ? 'border-amber-400/80 bg-amber-500/15 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="text-sm font-bold">오늘의 트릭샷</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {today.title.replace(/^오늘의 트릭 · /, '')} · {today.maxShots}샷 · 목표{' '}
                  {today.targets.join(', ')}
                </div>
              </button>
              {TRICK_CHALLENGES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChallengeId(c.id)}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    challengeId === c.id
                      ? 'border-amber-400/80 bg-amber-500/15 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-sm font-bold">{c.title}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-400">
                    {c.desc} · {c.maxShots}샷
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <OnlinePanel session={session} />

        <StealthPanel stealth={stealth} />

        {canResume && (
          <button
            onClick={onResume}
            className="mt-6 w-full rounded-xl border border-emerald-400/60 bg-emerald-500/15 py-3 text-base font-black tracking-wider text-emerald-100 transition hover:bg-emerald-500/25 active:scale-[0.98]"
          >
            이어하기 <span className="text-xs font-semibold text-emerald-300/80">· {resumeShots}번째 샷까지</span>
          </button>
        )}

        <button
          onClick={start}
          className={`${canResume ? 'mt-3' : 'mt-6'} w-full rounded-xl bg-sky-500 py-3 text-base font-black tracking-wider text-white shadow-[0_8px_24px_rgba(14,165,233,0.45)] transition hover:bg-sky-400 active:scale-[0.98]`}
        >
          {mode === 'trick' ? '도전 시작' : '게임 시작'}
        </button>

        <ul className="mt-5 space-y-1 text-center text-[11px] text-slate-500">
          {mode === 'practice' ? (
            <>
              <li>그룹·턴 교대 없이 자유롭게 칩니다. 미스포켓도 계속 연습할 수 있어요</li>
              <li>스크래치·무접촉만 파울입니다. 리플레이·큐볼 집기·랙 리셋이 가능해요</li>
            </>
          ) : mode === 'trick' ? (
            <>
              <li>정해진 배치에서 목표 공을 제한 샷 안에 넣으세요</li>
              <li>실패해도 다시 도전·마지막 샷 리플레이로 복기할 수 있어요</li>
            </>
          ) : (
            <>
              <li>브레이크 후 처음 들어간 공으로 솔리드/스트라이프가 배정됩니다</li>
              <li>스크래치·파울 시 상대가 큐볼을 원하는 곳에 놓습니다 (볼 인 핸드)</li>
            </>
          )}
        </ul>
      </div>
    </div>
  );
}

function ModeCard(props: {
  selected: boolean;
  onClick: () => void;
  title: string;
  desc: string;
  icon: string;
}) {
  return (
    <button
      onClick={props.onClick}
      className={`rounded-2xl border p-3 text-left break-keep-all transition active:scale-[0.97] sm:p-4 ${
        props.selected
          ? 'border-sky-400/80 bg-sky-500/15 shadow-[0_0_24px_rgba(56,189,248,0.2)]'
          : 'border-white/10 bg-white/5 hover:bg-white/10'
      }`}
    >
      <div className="text-2xl">{props.icon}</div>
      <div className="mt-2 text-sm font-bold text-white sm:text-base">{props.title}</div>
      <div className="mt-0.5 text-[11px] text-slate-400 sm:text-xs">{props.desc}</div>
    </button>
  );
}
