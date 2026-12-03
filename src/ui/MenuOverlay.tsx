import { useState } from 'react';
import type { Difficulty, GameConfig, GameMode } from '../game';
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

        <div className="mt-7 grid grid-cols-2 gap-3">
          <ModeCard
            selected={mode === 'bot'}
            onClick={() => setMode('bot')}
            title="봇과 대결"
            desc="혼자서 컴퓨터와 겨뤄요"
            icon="🤖"
          />
          <ModeCard
            selected={mode === 'local'}
            onClick={() => setMode('local')}
            title="2인 대전"
            desc="한 화면에서 번갈아 플레이"
            icon="👥"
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
          onClick={() => onStart({ mode, difficulty })}
          className={`${canResume ? 'mt-3' : 'mt-6'} w-full rounded-xl bg-sky-500 py-3 text-base font-black tracking-wider text-white shadow-[0_8px_24px_rgba(14,165,233,0.45)] transition hover:bg-sky-400 active:scale-[0.98]`}
        >
          게임 시작
        </button>

        <ul className="mt-5 space-y-1 text-center text-[11px] text-slate-500">
          <li>브레이크 후 처음 들어간 공으로 솔리드/스트라이프가 배정됩니다</li>
          <li>스크래치·파울 시 상대가 큐볼을 원하는 곳에 놓습니다 (볼 인 핸드)</li>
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
      <div className="mt-2 text-base font-bold text-white">{props.title}</div>
      <div className="mt-0.5 text-xs text-slate-400">{props.desc}</div>
    </button>
  );
}
