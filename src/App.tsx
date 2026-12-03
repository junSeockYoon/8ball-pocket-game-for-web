import { useEffect, useRef } from 'react';
import { useGameEngine } from './hooks/useGameEngine';
import { useViewportMode } from './hooks/useViewportMode';
import { ControlsHelp } from './ui/ControlsHelp';
import { GameOverModal } from './ui/GameOverModal';
import { Header } from './ui/Header';
import { MenuOverlay } from './ui/MenuOverlay';
import { NoticeToast } from './ui/NoticeToast';
import { PocketedTray } from './ui/PocketedTray';
import { PowerGauge } from './ui/PowerGauge';
import { ScoreBoard } from './ui/ScoreBoard';
import { TouchControls } from './ui/TouchControls';

export default function App() {
  const { engine, state } = useGameEngine();
  const { compact, touch } = useViewportMode();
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

  useEffect(() => {
    engine.setTouchControls(touch);
  }, [engine, touch]);

  const gaugeActive = state.phase === 'pulling' || (state.botTurn && state.power > 0);
  const winner = state.rules.winner;

  return (
    <div className="table-stage flex h-full flex-col pt-[env(safe-area-inset-top)] text-slate-100">
      <Header
        phase={state.phase}
        botTurn={state.botTurn}
        config={state.config}
        shots={state.shots}
        muted={state.muted}
        compact={compact}
        onMenu={() => engine.openMenu()}
        onToggleMute={() => engine.toggleMuted()}
      />

      <ScoreBoard state={state} compact={compact} />

      <main className={`flex min-h-0 flex-1 items-stretch ${touch ? 'px-1' : 'gap-1 px-2 sm:gap-2 sm:px-4'}`}>
        {!touch && <PowerGauge power={state.power} active={gaugeActive} />}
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
        {!touch && <div className="hidden w-16 sm:block" aria-hidden />}
      </main>

      {touch ? (
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-2 px-3 pt-1">
            <p className="min-w-0 text-[11px] text-slate-400">
              {state.phase === 'placing'
                ? '손가락으로 큐볼을 옮긴 뒤 놓기를 누르세요'
                : '드래그로 조준 · ‹ › 미세 조정'}
            </p>
            <button
              onClick={() => engine.toggleZoom()}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
                state.zoomed ? 'bg-sky-500 text-white' : 'border border-white/15 bg-white/10 text-slate-200'
              }`}
            >
              {state.zoomed ? '전체' : '확대'}
            </button>
          </div>
          <TouchControls
            phase={state.phase}
            power={state.power}
            botTurn={state.botTurn}
            canPlace={state.placeValid}
            onBegin={() => engine.beginTouchPower()}
            onPower={(p) => engine.setTouchPower(p)}
            onEnd={() => engine.endTouchPower()}
            onNudge={(d) => engine.nudgeAim(d)}
            onPlace={() => engine.confirmPlacement()}
          />
        </div>
      ) : (
        <footer className="flex flex-col items-center gap-2 px-4 pb-3 pt-2">
          <PocketedTray pocketed={state.pocketed} />
          <ControlsHelp phase={state.phase} botTurn={state.botTurn} />
        </footer>
      )}

      {state.phase === 'menu' && (
        <MenuOverlay initial={state.config} onStart={(c) => engine.startGame(c)} />
      )}
    </div>
  );
}
