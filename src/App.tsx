import { useEffect, useRef, useState } from 'react';
import { useGameEngine } from './hooks/useGameEngine';
import { useViewportMode } from './hooks/useViewportMode';
import { CornerTap, FakeScreen } from './stealth/FakeScreen';
import { useStealth } from './stealth/useStealth';
import { ControlsHelp } from './ui/ControlsHelp';
import { GameOverModal } from './ui/GameOverModal';
import { Header } from './ui/Header';
import { MenuOverlay } from './ui/MenuOverlay';
import { NoticeToast } from './ui/NoticeToast';
import { PocketedTray } from './ui/PocketedTray';
import { PowerGauge } from './ui/PowerGauge';
import { ScoreBoard } from './ui/ScoreBoard';
import { SpinBadge, SpinSelector } from './ui/SpinSelector';
import { TouchControls } from './ui/TouchControls';

export default function App() {
  const { engine, state } = useGameEngine();
  const { compact, touch, landscape } = useViewportMode();
  const stealth = useStealth(engine);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [spinOpen, setSpinOpen] = useState(false);
  /** 휴대폰 가로 모드: 테이블을 최대한 크게, 조작은 오른쪽 패널로 */
  const side = touch && landscape;

  // 레이아웃이 바뀌면 캔버스 요소가 새로 만들어지므로 다시 연결한다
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
  }, [engine, side]);

  useEffect(() => {
    engine.setTouchControls(touch);
  }, [engine, touch]);

  const gaugeActive = state.phase === 'pulling' || (state.botTurn && state.power > 0);
  const winner = state.rules.winner;

  const spinEditable =
    !state.botTurn && (state.phase === 'aiming' || state.phase === 'pulling' || state.phase === 'placing');
  const onSpin = (s: number, t: number) => engine.setSpin(s, t);

  const touchProps = {
    phase: state.phase,
    power: state.power,
    botTurn: state.botTurn,
    canPlace: state.placeValid,
    onBegin: () => engine.beginTouchPower(),
    onPower: (p: number) => engine.setTouchPower(p),
    onEnd: () => engine.endTouchPower(),
    onNudge: (d: number) => engine.nudgeAim(d),
    onPlace: () => engine.confirmPlacement(),
  };

  const zoomButton = (
    <button
      onClick={() => engine.toggleZoom()}
      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
        state.zoomed ? 'bg-sky-500 text-white' : 'border border-white/15 bg-white/10 text-slate-200'
      }`}
    >
      {state.zoomed ? '전체' : '확대'}
    </button>
  );

  const stage = (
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
  );

  const header = (
    <Header
      phase={state.phase}
      botTurn={state.botTurn}
      config={state.config}
      shots={state.shots}
      muted={state.muted}
      compact={compact}
      stealth={stealth.enabled}
      onMenu={() => engine.openMenu()}
      onToggleMute={() => engine.toggleMuted()}
    />
  );

  return (
    <>
    <div
      className={`table-stage flex h-full flex-col pt-[env(safe-area-inset-top)] text-slate-100 ${
        stealth.enabled ? 'stealth-ui' : ''
      }`}
    >
      {header}

      {side ? (
        <div className="flex min-h-0 flex-1 items-stretch gap-1 pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))]">
          {stage}
          <aside className="flex w-[13.5rem] shrink-0 flex-col gap-2 overflow-y-auto pb-[max(0.4rem,env(safe-area-inset-bottom))]">
            <ScoreBoard state={state} compact stacked />
            <div className="flex items-center gap-2 px-1">
              <SpinSelector spin={state.spin} disabled={!spinEditable} size={92} onChange={onSpin} />
              <div className="flex flex-1 flex-col items-stretch gap-1.5">
                <p className="text-[11px] leading-tight text-slate-400">
                  {state.phase === 'placing' ? '큐볼을 옮긴 뒤 놓기' : '드래그 조준 · 점을 끌어 스핀'}
                </p>
                {zoomButton}
              </div>
            </div>
            <TouchControls {...touchProps} variant="panel" />
          </aside>
        </div>
      ) : (
        <>
          <ScoreBoard state={state} compact={compact} />

          <main className={`flex min-h-0 flex-1 items-stretch ${touch ? 'px-1' : 'gap-1 px-2 sm:gap-2 sm:px-4'}`}>
            {!touch && <PowerGauge power={state.power} active={gaugeActive} />}
            {stage}
            {!touch && (
              <div className="hidden w-28 flex-col items-center justify-center gap-2 sm:flex">
                <div className="text-[10px] font-semibold tracking-[0.25em] text-slate-400">SPIN</div>
                <SpinSelector spin={state.spin} disabled={!spinEditable} size={96} onChange={onSpin} />
                <p className="text-center text-[10px] leading-tight text-slate-500">
                  위·아래: 팔로우/드로우
                  <br />
                  좌·우: 사이드 스핀
                  <br />
                  더블클릭: 초기화
                </p>
              </div>
            )}
          </main>

          {touch ? (
            <div className="relative flex flex-col">
              {spinOpen && (
                <div className="absolute bottom-full right-2 z-20 mb-1 flex flex-col items-center gap-2 rounded-2xl border border-white/15 bg-slate-900/95 p-3 shadow-2xl backdrop-blur">
                  <SpinSelector spin={state.spin} disabled={!spinEditable} size={150} onChange={onSpin} />
                  <div className="flex gap-2">
                    <button
                      onClick={() => onSpin(0, 0)}
                      disabled={!spinEditable}
                      className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-slate-200 disabled:opacity-40"
                    >
                      중앙
                    </button>
                    <button
                      onClick={() => setSpinOpen(false)}
                      className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-white"
                    >
                      확인
                    </button>
                  </div>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 px-3 pt-1">
                <p className="min-w-0 text-[11px] text-slate-400">
                  {state.phase === 'placing'
                    ? '손가락으로 큐볼을 옮긴 뒤 놓기를 누르세요'
                    : '드래그로 조준 · ‹ › 미세 조정'}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  <SpinBadge spin={state.spin} active={spinOpen} onClick={() => setSpinOpen((v) => !v)} />
                  {zoomButton}
                </div>
              </div>
              <TouchControls {...touchProps} />
            </div>
          ) : (
            <footer className="flex flex-col items-center gap-2 px-4 pb-3 pt-2">
              <PocketedTray pocketed={state.pocketed} />
              <ControlsHelp phase={state.phase} botTurn={state.botTurn} />
            </footer>
          )}
        </>
      )}

      {state.phase === 'menu' && (
        <MenuOverlay
          initial={state.config}
          onStart={(c) => engine.startGame(c)}
          resumeShots={state.resumeShots}
          onResume={() => engine.resumeGame()}
          stealth={stealth}
        />
      )}
    </div>
    {stealth.enabled && touch && <CornerTap onTrigger={stealth.toggleHidden} />}
    {stealth.hidden && <FakeScreen kind={stealth.fake} />}
    </>
  );
}
