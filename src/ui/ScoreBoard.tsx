import { ballsOfGroup, GameSnapshot, Group } from '../game';
import { BallIcon } from './BallIcon';

interface Props {
  state: GameSnapshot;
}

const GROUP_LABEL: Record<Group, string> = { solids: '솔리드 1–7', stripes: '스트라이프 9–15' };

/** 두 플레이어의 이름 · 그룹 · 남은 공 · 차례 표시 */
export function ScoreBoard({ state }: Props) {
  const { rules, playerNames, pocketed, phase, botTurn } = state;
  const live = phase !== 'menu';

  return (
    <div className="flex flex-wrap items-stretch justify-center gap-2 px-4 pb-1 sm:gap-3">
      {[0, 1].map((i) => (
        <PlayerCard
          key={i}
          index={i as 0 | 1}
          name={playerNames[i]}
          group={rules.groups[i]}
          pocketed={pocketed}
          active={live && rules.winner === null && rules.currentPlayer === i}
          winner={rules.winner === i}
          ballInHand={live && rules.winner === null && rules.currentPlayer === i && rules.ballInHand}
          thinking={botTurn && rules.currentPlayer === i && (phase === 'aiming' || phase === 'placing')}
        />
      ))}
    </div>
  );
}

interface CardProps {
  index: 0 | 1;
  name: string;
  group: Group | null;
  pocketed: number[];
  active: boolean;
  winner: boolean;
  ballInHand: boolean;
  thinking: boolean;
}

function PlayerCard({ index, name, group, pocketed, active, winner, ballInHand, thinking }: CardProps) {
  const ids = group ? ballsOfGroup(group) : [];
  const left = ids.filter((id) => !pocketed.includes(id)).length;
  const eightReady = group !== null && left === 0 && !pocketed.includes(8);

  return (
    <div
      className={`relative flex min-w-[260px] flex-1 items-center gap-3 rounded-2xl border px-3 py-2 transition-all duration-300 sm:px-4 ${
        active
          ? 'border-sky-400/70 bg-sky-500/10 shadow-[0_0_24px_rgba(56,189,248,0.25)]'
          : 'border-white/10 bg-black/30'
      } ${winner ? 'border-amber-300/80 bg-amber-400/10 shadow-[0_0_28px_rgba(251,191,36,0.35)]' : ''}`}
      style={{ maxWidth: 520 }}
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${
          index === 0 ? 'bg-sky-500 text-white' : 'bg-fuchsia-500 text-white'
        }`}
      >
        {index === 0 ? 'P1' : 'P2'}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-white">{name}</span>
          {active && (
            <span className="rounded bg-sky-400/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-200">
              {thinking ? '생각 중…' : 'TURN'}
            </span>
          )}
          {ballInHand && (
            <span className="rounded bg-violet-400/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-violet-200">
              볼 인 핸드
            </span>
          )}
          {winner && (
            <span className="rounded bg-amber-300/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-200">
              WIN
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {group ? (
            <>
              {ids.map((id) => (
                <BallIcon key={id} id={id} size={21} dim={pocketed.includes(id)} />
              ))}
              <span className="mx-1 h-5 w-px bg-white/10" />
              <BallIcon id={8} size={21} dim={!eightReady} />
            </>
          ) : (
            <span className="text-xs text-slate-400">그룹 미정 · 첫 포켓 시 자동 배정</span>
          )}
        </div>
      </div>

      {group && (
        <div className="hidden text-right text-[11px] leading-tight text-slate-400 lg:block">
          <div className="font-semibold text-slate-200">{GROUP_LABEL[group]}</div>
          <div>
            남은 공 <span className="font-bold text-white">{left}</span>
          </div>
        </div>
      )}
    </div>
  );
}
