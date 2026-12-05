import { useEffect, useRef, useState } from 'react';
import { useGameEngine } from './hooks/useGameEngine';
import { useViewportMode } from './hooks/useViewportMode';
import { CornerTap, FakeScreen } from './stealth/FakeScreen';
import { useStealth } from './stealth/useStealth';
import { ControlsHelp } from './ui/ControlsHelp';
import { OnlineSession } from './net/OnlineSession';
import { PROTOCOL_VERSION } from './net/protocol';
import { GameOverModal, type RematchState } from './ui/GameOverModal';
import { Header } from './ui/Header';
import { MenuOverlay } from './ui/MenuOverlay';
import { NetLostModal } from './ui/NetLostModal';
import { NoticeToast } from './ui/NoticeToast';
import { PocketedTray } from './ui/PocketedTray';
import { PowerGauge } from './ui/PowerGauge';
import { ChallengeBar } from './ui/ChallengeBar';
import { PracticeBar } from './ui/PracticeBar';
import { ScoreBoard } from './ui/ScoreBoard';
import { SpinBadge, SpinSelector } from './ui/SpinSelector';
import { TouchControls } from './ui/TouchControls';

/** 초대 링크로 들어왔을 때의 방 코드 (처음 한 번만 읽는다) */
const INITIAL_ROOM = new URLSearchParams(window.location.search).get('room');

export default function App() {
  const { engine, state } = useGameEngine();
  const { compact, touch, landscape } = useViewportMode();
  const stealth = useStealth(engine);
  const [session] = useState(() => new OnlineSession());

  // 온라인 연결 ↔ 엔진 연결
  useEffect(() => {
    engine.setNetSender((m) => session.send(m));
    session.onOpen = (role) => {
      if (role !== 'host') return;
      // 호스트가 랙을 만들어 참가자에게 보내며 시작한다
      const balls = engine.startOnline(0, null);
      session.send({ t: 'start', v: PROTOCOL_VERSION, balls });
    };
    session.onMessage = (m) => engine.handleNet(m);
    session.onClose = () => engine.onlineDisconnected();
    // 초대 링크(?room=CODE)로 들어왔다면 바로 접속한다
    if (INITIAL_ROOM) {
      void session.join(INITIAL_ROOM);
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url.toString());
    }
    return () => {
      engine.setNetSender(null);
      session.leave();
    };
  }, [engine, session]);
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

  /** 봇·상대·리플레이 중에는 조작 잠금 */
  const locked = state.botTurn || state.remoteTurn || state.replay.playing;
  const gaugeActive = state.phase === 'pulling' || (locked && state.power > 0);
  const winner = state.rules.winner;
  const online = state.config.mode === 'online';
  const practice = state.config.mode === 'practice';
  const trick = state.config.mode === 'trick';
  const barBusy =
    state.phase === 'rolling' ||
    state.phase === 'striking' ||
    state.phase === 'gameover' ||
    state.replay.playing;
  const modeBar =
    state.phase === 'menu' ? null : practice ? (
      <PracticeBar
        compact={compact}
        stacked={side}
        pocketedCount={state.pocketed.length}
        shots={state.shots}
        busy={barBusy}
        replay={state.replay}
        onResetRack={() => engine.resetPracticeRack()}
        onPickUpCue={() => engine.pickUpCue()}
        onReplayLast={() => engine.playReplay('last')}
        onReplayAll={() => engine.playReplay('all')}
        onStopReplay={() => engine.stopReplay(true)}
      />
    ) : trick && state.challenge ? (
      <ChallengeBar
        challenge={state.challenge}
        shots={state.shots}
        compact={compact}
        stacked={side}
        busy={barBusy}
        replay={state.replay}
        onReset={() => engine.resetPracticeRack()}
        onPickUpCue={() => engine.pickUpCue()}
        onReplayLast={() => engine.playReplay('last')}
        onStopReplay={() => engine.stopReplay(true)}
      />
    ) : null;

  const spinEditable =
    !locked && (state.phase === 'aiming' || state.phase === 'pulling' || state.phase === 'placing');
  const onSpin = (s: number, t: number) => engine.setSpin(s, t);

  /** 메뉴로 나간다. 진행 중인 온라인 대결이면 확인을 받고 연결도 끊는다 */
  const leaveToMenu = () => {
    if (online && state.phase !== 'menu') {
      const inGame = state.netStatus === 'connected' && state.phase !== 'gameover';
      if (inGame && !window.confirm('온라인 대결에서 나갈까요? 상대에게 연결 끊김으로 표시됩니다.')) return;
      session.leave();
    }
    engine.openMenu();
  };

  const rematch: RematchState | undefined = online
    ? state.netStatus === 'lost'
      ? 'lost'
      : state.rematchMine
        ? 'waiting'
        : state.rematchTheirs
          ? 'incoming'
          : 'none'
    : undefined;

  const touchProps = {
    phase: state.phase,
    power: state.power,
    botTurn: locked,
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
          onMenu={leaveToMenu}
          rematch={rematch}
          practice={practice}
          trick={trick ? (winner === 0 ? 'success' : 'fail') : undefined}
          canReplay={state.replay.canPlayAll}
          onReplay={() => engine.playReplay('all')}
        />
      )}
      {online && state.netStatus === 'lost' && state.phase !== 'menu' && state.phase !== 'gameover' && (
        <NetLostModal onMenu={leaveToMenu} />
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
      remoteTurn={state.remoteTurn}
      stealth={stealth.enabled}
      onMenu={leaveToMenu}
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
            {modeBar}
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
          {modeBar}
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
              <div className="flex flex-wrap items-center justify-center gap-2">
                <ControlsHelp phase={state.phase} botTurn={state.botTurn} remoteTurn={state.remoteTurn} />
                {!practice && !trick && state.replay.playing && (
                  <button
                    type="button"
                    onClick={() => engine.stopReplay(true)}
                    className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-bold text-rose-100"
                  >
                    리플레이 중지 ({state.replay.index}/{state.replay.total})
                  </button>
                )}
                {!practice && !trick && !state.replay.playing && state.replay.canPlayLast && (
                  <button
                    type="button"
                    onClick={() => engine.playReplay('last')}
                    className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-slate-200"
                  >
                    마지막 샷 리플레이
                  </button>
                )}
              </div>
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
          session={session}
        />
      )}
    </div>
    {stealth.enabled && touch && <CornerTap onTrigger={stealth.toggleHidden} />}
    {stealth.hidden && <FakeScreen kind={stealth.fake} />}
    </>
  );
}
