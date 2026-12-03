import { useEffect, useRef } from 'react';
import { useGameEngine } from './hooks/useGameEngine';
import { ControlsHelp } from './ui/ControlsHelp';
import { GameOverModal } from './ui/GameOverModal';
import { Header } from './ui/Header';
import { MenuOverlay } from './ui/MenuOverlay';
import { NoticeToast } from './ui/NoticeToast';
import { PocketedTray } from './ui/PocketedTray';
import { PowerGauge } from './ui/PowerGauge';
import { ScoreBoard } from './ui/ScoreBoard';

export default function App() {
  const { engine, state } = useGameEngine();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    engine.attach(canvas);
    const apply = () => {
      const r = stage.getBoundingClientRect();
      engine.resize(r.width, r.height);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(stage);
    return () => {
      ro.disconnect();
      engine.detach();
    };
  }, [engine]);

  const gaugeActive = state.phase === 'pulling' || (state.botTurn && state.power > 0);
  const winner = state.rules.winner;

  return (
    <div className="table-stage flex h-full flex-col text-slate-100">
      <Header
        phase={state.phase}
        botTurn={state.botTurn}
        config={state.config}
        shots={state.shots}
        muted={state.muted}
        onMenu={() => engine.openMenu()}
        onToggleMute={() => engine.toggleMuted()}
      />

      <ScoreBoard state={state} />

      <main className="flex min-h-0 flex-1 items-stretch gap-1 px-2 sm:gap-2 sm:px-4">
        <PowerGauge power={state.power} active={gaugeActive} />
        <div ref={stageRef} className="relative min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            className={`absolute inset-0 h-full w-full ${
              state.phase === 'pulling' ? 'cursor-grabbing' : 'cursor-crosshair'
            }`}
          />
          <NoticeToast notice={state.notice} />
          {state.phase === 'gameover' && winner !== null && (
            <GameOverModal
              winnerName={state.playerNames[winner]}
              reason={state.endReason}
              onRestart={() => engine.restart()}
              onMenu={() => engine.openMenu()}
            />
          )}
        </div>
        <div className="hidden w-16 sm:block" aria-hidden />
      </main>

      <footer className="flex flex-col items-center gap-2 px-4 pb-3 pt-2">
        <PocketedTray pocketed={state.pocketed} />
        <ControlsHelp phase={state.phase} botTurn={state.botTurn} />
      </footer>

      {state.phase === 'menu' && (
        <MenuOverlay initial={state.config} onStart={(c) => engine.startGame(c)} />
      )}
    </div>
  );
}
