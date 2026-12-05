import { AudioManager } from './AudioManager';
import { Ball } from './Ball';
import {
  BALL_R,
  FIXED_DT,
  FOOT_SPOT,
  HEAD_SPOT,
  MAX_STEPS_PER_FRAME,
  PHYSICS,
  SHOT,
  TABLE_H,
  TABLE_W,
} from './constants';
import { BotClient } from './bot/BotClient';
import type { BotInput, BotPlan, Difficulty } from './bot/types';
import { Effects } from './Effects';
import { computeGuide, GuideResult } from './Guide';
import { InputController } from './InputController';
import { clamp, easeInQuad, easeOutCubic, lerp, TAU, Vec2 } from './math';
import { PhysicsEngine } from './PhysicsEngine';
import { createBalls } from './Rack';
import { CueState, Renderer, SkinId } from './Renderer';
import {
  challengeLayout,
  challengeTargetsDone,
  dailyChallenge,
  getChallenge,
  type TrickChallenge,
} from './challenges';
import {
  initialRules,
  PlayerIndex,
  resolvePracticeShot,
  resolveShot,
  RulesState,
  ShotEval,
} from './Rules';
import { ReplayLog, type ReplayShot } from './ReplayLog';
import { applyShotSpin, clampSpin, NO_SPIN, powerToSpeed, type Spin } from './shot';
import { ShotRecorder } from './ShotRecorder';
import { Table } from './Table';
import { isNum, PROTOCOL_VERSION, validBalls } from '../net/protocol';
import type { BallPos, NetMsg, SyncPayload } from '../net/protocol';
import type { GameConfig, GamePhase, GameSnapshot, Notice, ShotReport } from './types';

const MUTE_KEY = 'pool8.muted';
const SAVE_KEY = 'pool8.save.v1';

/** 이어하기용 저장 데이터. 샷이 끝나 공이 멈춘 시점의 상태만 저장한다 */
interface SaveData {
  v: 1;
  config: GameConfig;
  rules: RulesState;
  balls: Array<{ id: number; x: number; y: number; active: boolean; pocketIndex: number }>;
  pocketed: number[];
  shots: number;
  aimAngle: number;
}

function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d.v !== 1 || !Array.isArray(d.balls) || d.balls.length !== 16 || !d.rules || !d.config) {
      return null;
    }
    for (const b of d.balls) {
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) return null;
    }
    return d;
  } catch {
    return null;
  }
}
const IDLE_GAP = BALL_R + 4;
const CONTACT_GAP = BALL_R + 0.4;

/** 봇 연출 타이밍(초) */
const BOT_MIN_THINK = 0.9;
const BOT_PLACE_TIME = 0.6;
const BOT_AIM_TIME = 0.8;
const BOT_PULL_TIME = 0.85;
const BOT_HOLD_TIME = 0.22;

/** 온라인: 조준 상태를 상대에게 보내는 간격(초) */
const NET_AIM_INTERVAL = 0.05;
/** 온라인: 상대 샷의 결과가 먼저 도착했을 때 내 재생이 끝나길 기다리는 최대 시간(ms) */
const NET_SYNC_WAIT_MS = 4000;

interface BotRun {
  id: number;
  stage: 'thinking' | 'placing' | 'aiming' | 'pulling';
  t: number;
  plan: BotPlan | null;
  fromX: number;
  fromY: number;
  fromAngle: number;
}

/**
 * 게임 전체를 구동하는 코어. React 와 무관하며, rAF 루프에서
 * 입력/봇 → 상태머신 → (고정 스텝) 물리 → 렌더 순으로 진행한다.
 * UI 는 subscribe / getSnapshot 으로만 상태를 읽는다 (useSyncExternalStore 호환).
 */
export class GameEngine {
  private readonly table = new Table();
  private balls: Ball[] = createBalls();
  private readonly audio = new AudioManager();
  private readonly recorder = new ShotRecorder();
  private readonly botClient = new BotClient();
  private readonly physics: PhysicsEngine;

  private renderer: Renderer | null = null;
  private input: InputController | null = null;
  private raf = 0;
  private lastTs = 0;
  private clock = 0;
  private accumulator = 0;

  // 설정 / 룰
  private config: GameConfig = { mode: 'bot', difficulty: 'normal' };
  private rules: RulesState = initialRules();
  private activeBefore: number[] = [];

  /** 회사 모드: 화면이 가려진 동안 시뮬레이션과 소리를 멈춘다 */
  private suspended = false;
  private skin: SkinId = 'classic';
  /** 이어하기 저장본의 샷 수 (없으면 null) */
  private savedShots: number | null = null;

  // 상태머신
  private phase: GamePhase = 'menu';
  private aimAngle = 0;
  private mouse: Vec2 = { x: HEAD_SPOT.x + 200, y: HEAD_SPOT.y };
  private pullAnchor: Vec2 = { x: 0, y: 0 };
  private power = 0;
  /** 큐볼 타점 (샷 후 중앙으로 되돌아간다) */
  private spin: Spin = NO_SPIN;
  private strikeT = 0;
  private strikeFromGap = IDLE_GAP;
  private cueAlpha = 0;
  private guideAlpha = 0;
  private placeValid = true;
  /** 터치 화면: 캔버스는 조준/배치만, 발사는 파워 바가 담당 */
  private touchMode = false;
  /** 터치에서 큐볼 주변을 확대해 조준한다 */
  private zoomed = false;
  /** 손가락으로 드래그하는 동안 카메라가 공을 쫓지 않게 고정 */
  private frozenFocus: Vec2 | null = null;

  /** 당구장 연출 (분필·스키드·랙·쿠션) */
  private readonly fx = new Effects();
  /**
   * 카메라 연출 배율 목표.
   * 1 = 전체, >1 조준 줌, <1 브레이크 광각.
   */
  private camZoomTarget = 1;
  private camZoomCurrent = 1;
  private camFocusSmooth: Vec2 | null = null;
  /** 8번 포켓 시 짧은 슬로모 남은 시간 (온라인에서는 시각만) */
  private slowMoLeft = 0;
  /** 이번 샷이 브레이크인지 */
  private breakShot = false;

  /** 트릭샷 챌린지 (trick 모드) */
  private challenge: TrickChallenge | null = null;
  /** 샷 입력 기록 (리플레이) */
  private readonly replayLog = new ReplayLog();
  private replayPlaying = false;
  private replayQueue: ReplayShot[] = [];
  private replayIndex = 0;
  private replayPause = 0;
  /** 리플레이 시작 전 상태 복원용 */
  private replayBookmark: {
    balls: BallPos[];
    pocketed: number[];
    rules: RulesState;
    phase: GamePhase;
    shots: number;
    endReason: string | null;
  } | null = null;

  // 봇
  private botRun: BotRun | null = null;
  private botSeq = 0;

  // 온라인 대결
  private net: ((msg: NetMsg) => void) | null = null;
  private netStatus: 'off' | 'connected' | 'lost' = 'off';
  private netAcc = 0;
  private lastAimKey = '';
  private pendingSync: { data: SyncPayload; at: number } | null = null;
  private rematchMine = false;
  private rematchTheirs = false;

  // UI 상태
  private lastShot: ShotReport | null = null;
  private pocketed: number[] = [];
  private shots = 0;
  private muted = false;
  private notice: Notice | null = null;
  private noticeSeq = 0;
  private endReason: string | null = null;

  // React 연동
  private listeners = new Set<() => void>();
  private snapshot: GameSnapshot;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      /* ignore */
    }
    this.audio.setMuted(this.muted);
    this.savedShots = readSave()?.shots ?? null;

    const rec = this.recorder.events;
    this.physics = new PhysicsEngine(this.table, this.balls, {
      onBallCollision: (a, b, speed) => {
        rec.onBallCollision?.(a, b, speed);
        if (speed >= PHYSICS.MIN_EVENT_SPEED) this.audio.playBallHit(speed);
      },
      onCushion: (ball, speed, kind) => {
        rec.onCushion?.(ball, speed, kind);
        if (speed >= PHYSICS.MIN_EVENT_SPEED) this.audio.playCushion(speed);
        this.fx.cushionHit(ball.x, ball.y, speed);
      },
      onPocket: (ball, pocket, speed) => {
        rec.onPocket?.(ball, pocket, speed);
        this.audio.playPocket(speed);
        if (!ball.isCue) this.pocketed = [...this.pocketed, ball.id];
        // 8번 포켓: 짧은 슬로모 + 카메라 펀치 (온라인은 카메라만)
        if (ball.isEight) {
          this.slowMoLeft = this.online ? 0 : 0.32;
          this.camZoomTarget = Math.max(this.camZoomTarget, 1.16);
          this.camFocusSmooth = { x: pocket.x, y: pocket.y };
        }
        this.commit();
      },
    });

    this.snapshot = this.buildSnapshot();
  }

  // ------------------------------------------------------------ lifecycle
  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this.renderer = new Renderer(canvas, this.table);
    this.renderer.setSkin(this.skin);
    this.input = new InputController(
      canvas,
      {
        onMove: (w) => this.handleMove(w),
        onPress: (w) => this.handlePress(w),
        onRelease: () => this.handleRelease(),
        onCancel: () => this.cancelShot(),
        onGesture: () => this.audio.unlock(),
      },
      (x, y) => this.renderer!.clientToWorld(x, y),
    );
    this.input.attach();
    this.lastTs = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    this.input?.detach();
    this.input = null;
    this.renderer = null;
  }

  resize(cssW: number, cssH: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer?.resize(cssW, cssH, dpr);
  }

  // ------------------------------------------------------------- React API
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): GameSnapshot => this.snapshot;

  /** 새 게임 시작 (메뉴에서 모드/난이도를 고른 뒤 호출) */
  startGame(config: GameConfig): void {
    this.config = config.mode === 'online' ? { ...config, mode: 'bot' } : { ...config };
    this.netStatus = 'off';
    this.stopReplay(false);

    if (this.config.mode === 'trick') {
      const id = this.config.challengeId;
      this.challenge =
        !id || id === 'daily' || id.startsWith('daily-')
          ? dailyChallenge()
          : (getChallenge(id) ?? dailyChallenge());
      this.config = { ...this.config, challengeId: this.challenge.id };
      const { balls, pocketed } = challengeLayout(this.challenge);
      this.beginGame(balls, pocketed, { trick: true });
      return;
    }

    this.challenge = null;
    this.beginGame(null);
  }

  private beginGame(
    layout: BallPos[] | null,
    initialPocketed: number[] = [],
    opts: { trick?: boolean } = {},
  ): void {
    this.audio.unlock();
    this.botRun = null;
    this.botSeq++;
    this.balls = createBalls();
    // 온라인: 충돌 처리 순서가 배열 순서에 좌우되므로 양쪽이 같은 순서(번호순)를 쓴다
    if (this.online) this.balls.sort((p, q) => p.id - q.id);
    if (layout) this.restoreBalls(layout);
    this.physics.setBalls(this.balls);
    this.pendingSync = null;
    this.rematchMine = false;
    this.rematchTheirs = false;
    this.lastAimKey = '';
    this.rules = opts.trick ? { ...initialRules(), isBreak: false } : initialRules();
    this.phase = 'aiming';
    this.power = 0;
    this.spin = NO_SPIN;
    this.pocketed = [...initialPocketed];
    this.shots = 0;
    this.lastShot = null;
    this.endReason = null;
    this.recorder.reset();
    this.replayLog.clear();
    this.accumulator = 0;
    this.cueAlpha = 0;
    this.guideAlpha = 0;
    this.fx.startRackIntro();
    if (opts.trick) this.fx.skipRack();
    this.breakShot = !opts.trick;
    this.camZoomTarget = 1;
    this.camZoomCurrent = 1;
    this.camFocusSmooth = null;
    this.slowMoLeft = 0;
    this.updateAimFromMouse();
    this.saveGame();
    if (opts.trick && this.challenge) {
      this.showNotice(
        `${this.challenge.title}\n${this.challenge.desc} · ${this.challenge.maxShots}샷`,
        'info',
      );
    } else if (this.config.mode === 'practice') {
      this.showNotice('연습 모드\n자유롭게 샷을 연습하세요', 'info');
    } else {
      this.showNotice(`브레이크 샷!\n${this.nameOf(0)} 차례`, 'info');
    }
    this.commit();
    this.maybeStartBot();
  }

  restart(): void {
    if (this.config.mode === 'online') {
      this.requestRematch();
      return;
    }
    this.startGame(this.config);
  }

  // --------------------------------------------------------- 온라인 대결
  /** 연결된 세션으로 메시지를 보내는 함수를 등록한다 (null 이면 해제) */
  setNetSender(send: ((msg: NetMsg) => void) | null): void {
    this.net = send;
  }

  /**
   * 온라인 게임 시작. 호스트(me=0)는 랙을 만들어 돌려주고 상대에게 보내고,
   * 참가자(me=1)는 받은 배치로 시작한다.
   */
  startOnline(me: PlayerIndex, layout: BallPos[] | null): BallPos[] {
    this.config = { mode: 'online', difficulty: 'normal', me };
    this.netStatus = 'connected';
    this.beginGame(layout);
    return this.exportBalls();
  }

  private exportBalls(): BallPos[] {
    return this.balls.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      active: b.active,
      pocketIndex: b.pocketIndex,
    }));
  }

  /** 받은 공 위치로 현재 공들을 맞춘다 (같은 공 객체를 유지해 회전 표시가 튀지 않는다) */
  private restoreBalls(snaps: BallPos[]): void {
    for (const s of snaps) {
      const b = this.balls.find((x) => x.id === s.id);
      if (!b) continue;
      b.x = s.x;
      b.y = s.y;
      b.halt();
      if (s.active) {
        if (!b.active) {
          b.state = 'active';
          b.pocketIndex = -1;
          b.resetOrientation();
        }
      } else if (b.active) {
        b.state = 'pocketed';
        b.pocketIndex = s.pocketIndex;
        b.pocketedAt = this.physics.time - 10;
      }
    }
  }

  private get meIndex(): PlayerIndex {
    return this.config.me ?? 0;
  }

  private get online(): boolean {
    return this.config.mode === 'online';
  }

  /** 상대(또는 끊긴 연결) 때문에 내가 조작할 수 없는 차례인가 */
  private isRemoteTurn(): boolean {
    return (
      this.online &&
      this.rules.winner === null &&
      this.phase !== 'menu' &&
      this.phase !== 'gameover' &&
      (this.netStatus === 'lost' || this.rules.currentPlayer !== this.meIndex)
    );
  }

  /** 봇 또는 상대 차례라서 입력을 받지 않는가 */
  private isLocked(): boolean {
    return this.isBotTurn() || this.isRemoteTurn() || this.replayPlaying;
  }

  private applyReplayShot(shot: ReplayShot): void {
    this.restoreBalls(shot.balls);
    this.pocketed = [...shot.pocketed];
    const cue = this.cueBall;
    cue.x = shot.balls.find((b) => b.id === 0)?.x ?? cue.x;
    cue.y = shot.balls.find((b) => b.id === 0)?.y ?? cue.y;
    cue.halt();
    if (!cue.active) {
      cue.state = 'active';
      cue.pocketIndex = -1;
    }
    this.aimAngle = shot.angle;
    this.spin = { ...shot.spin };
    this.power = shot.power;
    this.strikeFromGap = IDLE_GAP + shot.power * SHOT.MAX_PULL;
    this.strikeT = 0;
    this.phase = 'striking';
    this.commit();
  }

  private advanceReplay(): void {
    this.replayIndex++;
    if (this.replayIndex >= this.replayQueue.length) {
      this.showNotice('리플레이 종료', 'info');
      this.stopReplay(true);
      return;
    }
    this.replayPause = 0.55;
    this.phase = 'aiming';
    this.power = 0;
    this.commit();
  }

  /** 지금 굴러가는 샷을 상대가 쳤는가 */
  private isRemoteShooter(): boolean {
    return this.online && this.rules.currentPlayer !== this.meIndex;
  }

  /** 연결이 끊어졌다 */
  onlineDisconnected(): void {
    if (!this.online || this.phase === 'menu') return;
    this.netStatus = 'lost';
    this.pendingSync = null;
    this.commit();
  }

  /** 게임이 끝난 뒤 다시 하자고 요청한다. 양쪽이 요청하면 호스트가 새 게임을 연다 */
  private requestRematch(): void {
    if (this.phase !== 'gameover' || this.netStatus !== 'connected' || this.rematchMine) return;
    this.rematchMine = true;
    this.net?.({ t: 'rematch' });
    this.maybeRematch();
    this.commit();
  }

  private maybeRematch(): void {
    if (!this.rematchMine || !this.rematchTheirs || this.meIndex !== 0) return;
    const balls = this.startOnline(0, null);
    this.net?.({ t: 'start', v: PROTOCOL_VERSION, balls });
  }

  /** 상대에게서 온 메시지 */
  handleNet(msg: NetMsg): void {
    // 상대가 이미 다음 동작으로 넘어갔다면 아직 반영 못 한 샷 결과부터 맞춘다
    if (this.pendingSync && (msg.t === 'aim' || msg.t === 'shot')) this.applySync(this.pendingSync.data);

    switch (msg.t) {
      case 'start': {
        if (msg.v !== PROTOCOL_VERSION || !validBalls(msg.balls)) return;
        this.startOnline(1, msg.balls);
        return;
      }
      case 'rematch': {
        if (!this.online) return;
        this.rematchTheirs = true;
        this.maybeRematch();
        this.commit();
        return;
      }
      case 'aim':
        this.applyRemoteAim(msg);
        return;
      case 'shot':
        this.applyRemoteShot(msg);
        return;
      case 'sync':
        this.receiveSync(msg.d);
        return;
    }
  }

  private remoteInputOk(m: { a: number; p: number; side: number; top: number; cx: number; cy: number }): boolean {
    return (
      this.online &&
      this.netStatus === 'connected' &&
      this.rules.currentPlayer !== this.meIndex &&
      isNum(m.a) &&
      isNum(m.p) &&
      isNum(m.side) &&
      isNum(m.top) &&
      isNum(m.cx) &&
      isNum(m.cy)
    );
  }

  private applyRemoteAim(m: Extract<NetMsg, { t: 'aim' }>): void {
    if (!this.remoteInputOk(m)) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    const cue = this.cueBall;
    if (!cue.active) return;
    cue.x = clamp(m.cx, BALL_R, TABLE_W - BALL_R);
    cue.y = clamp(m.cy, BALL_R, TABLE_H - BALL_R);
    this.aimAngle = m.a;
    this.power = clamp(m.p, 0, 1);
    this.spin = clampSpin(m.side, m.top);
    if (m.ph === 'placing') {
      this.phase = 'placing';
      this.placeValid = this.spotFree(cue.x, cue.y);
    } else {
      if (this.phase === 'placing') this.rules = { ...this.rules, ballInHand: false };
      this.phase = m.ph === 'pulling' ? 'pulling' : 'aiming';
    }
    this.commit();
  }

  private applyRemoteShot(m: Extract<NetMsg, { t: 'shot' }>): void {
    if (!this.remoteInputOk(m)) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    const cue = this.cueBall;
    cue.x = clamp(m.cx, BALL_R, TABLE_W - BALL_R);
    cue.y = clamp(m.cy, BALL_R, TABLE_H - BALL_R);
    cue.halt();
    this.aimAngle = m.a;
    this.power = clamp(m.p, 0, 1);
    this.spin = clampSpin(m.side, m.top);
    if (this.rules.ballInHand) this.rules = { ...this.rules, ballInHand: false };
    this.releaseShot();
  }

  private receiveSync(d: SyncPayload): void {
    if (!this.online || !this.isRemoteShooter()) return;
    if (!d || !validBalls(d.balls) || !d.rules || !d.ev) return;
    this.pendingSync = { data: d, at: performance.now() };
    this.tryApplySync();
  }

  /** 내 재생이 끝났거나 너무 오래 기다렸다면 상대가 보낸 최종 상태로 맞춘다 */
  private tryApplySync(): void {
    const p = this.pendingSync;
    if (!p) return;
    const playing = this.phase === 'rolling' || this.phase === 'striking';
    const done = this.phase === 'rolling' && !this.physics.isMoving();
    if (done || !playing || performance.now() - p.at > NET_SYNC_WAIT_MS) this.applySync(p.data);
  }

  private applySync(d: SyncPayload): void {
    this.pendingSync = null;
    this.restoreBalls(d.balls);
    this.physics.setBalls(this.balls);
    this.accumulator = 0;
    this.rules = d.rules;
    this.pocketed = d.pocketed;
    this.shots = d.shots;
    this.power = 0;
    this.spin = NO_SPIN;
    this.endReason = d.ev.endReason;
    this.lastAimKey = '';

    if (d.rules.winner !== null || d.phase === 'gameover') {
      this.phase = 'gameover';
      this.showNotice(`${this.nameOf((d.rules.winner ?? d.shooter) as PlayerIndex)} 승리!`, 'win');
      this.commit();
      return;
    }
    if (d.phase === 'placing') {
      this.placeValid = this.spotFree(this.cueBall.x, this.cueBall.y);
      this.phase = 'placing';
    } else {
      this.phase = 'aiming';
    }
    this.showNotice(
      this.describeShot(d.shooter, d.ev, d.rules.currentPlayer),
      d.ev.foul ? 'foul' : d.ev.keepTurn ? 'good' : 'info',
    );
    this.updateAimFromMouse();
    this.commit();
  }

  /** 내 차례에 조준/파워/타점을 상대 화면에 보여 주기 위해 주기적으로 보낸다 */
  private netTick(dt: number): void {
    if (!this.net || !this.online || this.netStatus !== 'connected' || this.isRemoteTurn()) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    this.netAcc += dt;
    if (this.netAcc < NET_AIM_INTERVAL) return;
    this.netAcc = 0;
    const c = this.cueBall;
    const ph = this.phase;
    const key = [ph, this.aimAngle.toFixed(3), this.power.toFixed(2), this.spin.side, this.spin.top, c.x.toFixed(1), c.y.toFixed(1)].join('|');
    if (key === this.lastAimKey) return;
    this.lastAimKey = key;
    this.net({
      t: 'aim',
      ph,
      a: this.aimAngle,
      p: this.power,
      side: this.spin.side,
      top: this.spin.top,
      cx: c.x,
      cy: c.y,
    });
  }

  // ------------------------------------------------- 이어하기 / 회사 모드
  /** 공이 멈춘 지금 상태를 저장한다 (탭을 닫아도 이어할 수 있다) */
  private saveGame(): void {
    if (this.online) return; // 온라인 대결은 이어하기를 지원하지 않는다
    if (this.phase !== 'aiming' && this.phase !== 'placing') return;
    const data: SaveData = {
      v: 1,
      config: this.config,
      rules: this.rules,
      balls: this.balls.map((b) => ({
        id: b.id,
        x: b.x,
        y: b.y,
        active: b.active,
        pocketIndex: b.pocketIndex,
      })),
      pocketed: this.pocketed,
      shots: this.shots,
      aimAngle: this.aimAngle,
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.savedShots = this.shots;
    } catch {
      /* 저장 공간이 없거나 막힌 환경 */
    }
  }

  private clearSave(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      /* ignore */
    }
    this.savedShots = null;
  }

  /** 저장된 게임을 이어서 시작한다 */
  resumeGame(): void {
    const data = readSave();
    if (!data) return;
    this.audio.unlock();
    this.config = data.config;
    this.botRun = null;
    this.botSeq++;

    const fresh = createBalls();
    for (const b of fresh) {
      const s = data.balls.find((x) => x.id === b.id);
      if (!s) continue;
      b.x = s.x;
      b.y = s.y;
      if (!s.active) {
        b.state = 'pocketed';
        b.pocketIndex = s.pocketIndex;
        b.pocketedAt = -10;
        b.halt();
      }
    }
    this.balls = fresh;
    this.physics.setBalls(fresh);

    this.rules = data.rules;
    this.pocketed = data.pocketed;
    this.shots = data.shots;
    this.lastShot = null;
    this.endReason = null;
    this.recorder.reset();
    this.accumulator = 0;
    this.cueAlpha = 0;
    this.guideAlpha = 0;
    this.power = 0;
    this.spin = NO_SPIN;
    this.aimAngle = data.aimAngle;

    const cue = this.cueBall;
    if (!cue.active) {
      const spot = this.findFreeSpot(HEAD_SPOT.x, HEAD_SPOT.y, cue);
      cue.x = spot.x;
      cue.y = spot.y;
      cue.halt();
      cue.state = 'active';
      cue.pocketIndex = -1;
    }
    this.phase = this.rules.ballInHand ? 'placing' : 'aiming';
    this.placeValid = this.spotFree(cue.x, cue.y);
    this.showNotice(`이어서 시작합니다\n${this.nameOf(this.rules.currentPlayer)} 차례`, 'info');
    this.commit();
    this.maybeStartBot();
  }

  /**
   * 화면이 가려지는 동안(보스 키 등) 게임을 멈추고 소리를 끈다.
   * 다시 보이면 멈췄던 자리에서 이어진다.
   */
  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    if (suspended) {
      if (this.phase === 'pulling' && !this.isLocked()) this.cancelShot();
      this.audio.setMuted(true);
    } else {
      this.audio.setMuted(this.muted);
      this.lastTs = 0;
    }
  }

  /** 테이블 그래픽 스킨 (회사 모드는 무채색 차트) */
  setSkin(skin: SkinId): void {
    this.skin = skin;
    this.renderer?.setSkin(skin);
  }

  openMenu(): void {
    this.stopReplay(false);
    this.botRun = null;
    this.botSeq++;
    this.pendingSync = null;
    this.netStatus = 'off';
    this.rematchMine = false;
    this.rematchTheirs = false;
    this.challenge = null;
    this.phase = 'menu';
    this.power = 0;
    this.notice = null;
    this.commit();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audio.setMuted(muted);
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    this.commit();
  }

  toggleMuted(): void {
    this.audio.unlock();
    this.setMuted(!this.muted);
  }

  /** 굵은 포인터(휴대폰·태블릿)에서는 조준과 파워를 분리한다 */
  setTouchControls(enabled: boolean): void {
    if (this.touchMode === enabled) return;
    this.touchMode = enabled;
    if (enabled && this.phase === 'pulling') this.cancelShot();
  }

  /** 파워 바를 누르기 시작 */
  beginTouchPower(): void {
    if (!this.touchMode || this.isLocked()) return;
    if (this.phase !== 'aiming' || !this.cueBall.active) return;
    this.phase = 'pulling';
    this.power = 0;
    this.commit();
  }

  setTouchPower(power: number): void {
    if (!this.touchMode || this.isLocked() || this.phase !== 'pulling') return;
    const next = clamp(power, 0, 1);
    if (next === this.power) return;
    this.power = next;
    this.commit();
  }

  /** 파워 바에서 손을 떼면 발사. 너무 약하면 취소 */
  endTouchPower(): void {
    if (!this.touchMode || this.isLocked()) return;
    this.finishPull();
  }

  /** 큐볼 타점 지정 (단위 원 안으로 제한). 사람 차례에만 가능 */
  setSpin(side: number, top: number): void {
    if (this.isLocked()) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    const next = clampSpin(Math.round(side * 100) / 100, Math.round(top * 100) / 100);
    if (next.side === this.spin.side && next.top === this.spin.top) return;
    this.spin = next;
    this.commit();
  }

  /** 조준을 라디안만큼 돌린다 (터치용 미세 조절) */
  nudgeAim(delta: number): void {
    if (this.isLocked()) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling') return;
    this.aimAngle += delta;
  }

  /** 터치에서 테이블을 키워 공을 크게 본다. 카메라가 큐볼을 따라간다 */
  toggleZoom(): void {
    this.zoomed = !this.zoomed;
    this.commit();
  }

  /** 터치 배치: 드래그로 옮긴 뒤 버튼으로 확정 */
  confirmPlacement(): void {
    if (!this.touchMode || this.isLocked() || this.phase !== 'placing' || !this.placeValid) return;
    this.rules = { ...this.rules, ballInHand: false };
    this.phase = 'aiming';
    this.updateAimFromMouse();
    this.commit();
  }

  private nameOf(p: PlayerIndex): string {
    if (this.config.mode === 'practice') return '연습';
    if (this.config.mode === 'trick') return p === 0 ? '도전' : '실패';
    if (this.config.mode === 'online') return p === this.meIndex ? '나' : '상대';
    if (this.config.mode === 'bot') {
      return p === 0 ? '나' : `BOT (${DIFFICULTY_LABEL[this.config.difficulty]})`;
    }
    return `Player ${p + 1}`;
  }

  /** 연습: 랙을 다시 깔고 처음부터 */
  resetPracticeRack(): void {
    if (this.config.mode !== 'practice' && this.config.mode !== 'trick') return;
    if (this.phase === 'rolling' || this.phase === 'striking' || this.replayPlaying) return;
    this.startGame(this.config);
  }

  /** 전체 리플레이 또는 마지막 샷 다시보기 */
  playReplay(mode: 'all' | 'last' = 'all'): void {
    if (this.replayPlaying || this.online) return;
    if (this.phase === 'rolling' || this.phase === 'striking') return;
    const shots = mode === 'last' ? this.replayLog.sliceLast(1) : this.replayLog.cloneAll();
    if (shots.length === 0) return;

    this.replayBookmark = {
      balls: this.exportBalls(),
      pocketed: [...this.pocketed],
      rules: { ...this.rules, groups: [...this.rules.groups] as RulesState['groups'] },
      phase: this.phase,
      shots: this.shots,
      endReason: this.endReason,
    };
    this.replayQueue = shots;
    this.replayIndex = 0;
    this.replayPlaying = true;
    this.replayPause = 0;
    this.showNotice(
      mode === 'last' ? '마지막 샷 리플레이' : `리플레이 · ${shots.length}샷`,
      'info',
    );
    this.commit();
    this.applyReplayShot(shots[0]!);
  }

  stopReplay(restore = true): void {
    if (!this.replayPlaying && !this.replayBookmark) {
      this.replayPlaying = false;
      this.replayQueue = [];
      return;
    }
    this.replayPlaying = false;
    this.replayQueue = [];
    this.replayIndex = 0;
    this.replayPause = 0;
    if (restore && this.replayBookmark) {
      const b = this.replayBookmark;
      this.restoreBalls(b.balls);
      this.pocketed = [...b.pocketed];
      this.rules = b.rules;
      this.phase = b.phase;
      this.shots = b.shots;
      this.endReason = b.endReason;
      this.power = 0;
      this.spin = NO_SPIN;
    }
    this.replayBookmark = null;
    this.commit();
  }

  /** 연습/트릭: 언제든 큐볼을 집어 다시 배치 */
  pickUpCue(): void {
    if (
      (this.config.mode !== 'practice' && this.config.mode !== 'trick') ||
      this.isLocked()
    ) {
      return;
    }
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    if (this.phase === 'pulling') this.cancelShot();
    const cue = this.cueBall;
    if (!cue.active) {
      const spot = this.findFreeSpot(HEAD_SPOT.x, HEAD_SPOT.y, cue);
      cue.x = spot.x;
      cue.y = spot.y;
      cue.halt();
      cue.state = 'active';
      cue.pocketIndex = -1;
      cue.resetOrientation();
    }
    this.rules = { ...this.rules, ballInHand: true };
    this.placeValid = this.spotFree(cue.x, cue.y);
    this.phase = 'placing';
    this.power = 0;
    this.showNotice('큐볼을 원하는 곳에 놓으세요', 'info');
    this.commit();
  }

  private showNotice(text: string, tone: Notice['tone']): void {
    this.notice = { id: ++this.noticeSeq, text, tone };
  }

  private commit(): void {
    const next = this.buildSnapshot();
    const prev = this.snapshot;
    if (prev) {
      let same = true;
      for (const k of Object.keys(next) as Array<keyof GameSnapshot>) {
        if (prev[k] !== next[k]) {
          same = false;
          break;
        }
      }
      if (same) return;
    }
    this.snapshot = next;
    this.listeners.forEach((l) => l());
  }

  private cachedNames: [string, string] = ['', ''];
  private buildSnapshot(): GameSnapshot {
    const n0 = this.nameOf(0);
    const n1 = this.nameOf(1);
    if (this.cachedNames[0] !== n0 || this.cachedNames[1] !== n1) this.cachedNames = [n0, n1];
    return {
      phase: this.phase,
      power: Math.round(this.power * 100) / 100,
      pocketed: this.pocketed,
      shots: this.shots,
      muted: this.muted,
      config: this.cachedConfig(),
      rules: this.rules,
      playerNames: this.cachedNames,
      botTurn: this.isBotTurn(),
      remoteTurn: this.isRemoteTurn(),
      netStatus: this.netStatus,
      rematchMine: this.rematchMine,
      rematchTheirs: this.rematchTheirs,
      notice: this.notice,
      endReason: this.endReason,
      lastShot: this.lastShot,
      placeValid: this.placeValid,
      zoomed: this.zoomed,
      spin: this.spin,
      resumeShots: this.savedShots,
      challenge: this.challenge
        ? {
            id: this.challenge.id,
            title: this.challenge.title,
            desc: this.challenge.desc,
            maxShots: this.challenge.maxShots,
            targets: this.challenge.targets,
            remaining: this.challenge.targets.filter((id) => !this.pocketed.includes(id)),
          }
        : null,
      replay: {
        canPlayAll: !this.online && this.replayLog.length > 0 && !this.replayPlaying,
        canPlayLast: !this.online && this.replayLog.length > 0 && !this.replayPlaying,
        playing: this.replayPlaying,
        index: this.replayPlaying ? this.replayIndex + 1 : 0,
        total: this.replayPlaying ? this.replayQueue.length : this.replayLog.length,
      },
    };
  }

  private configRef: GameConfig = this.config;
  private cachedConfig(): GameConfig {
    if (
      this.configRef.mode !== this.config.mode ||
      this.configRef.difficulty !== this.config.difficulty ||
      this.configRef.me !== this.config.me ||
      this.configRef.challengeId !== this.config.challengeId
    ) {
      this.configRef = { ...this.config };
    }
    return this.configRef;
  }

  // ----------------------------------------------------------------- input
  private get cueBall(): Ball {
    return this.balls[0];
  }

  private isBotTurn(): boolean {
    return (
      this.config.mode === 'bot' &&
      this.rules.currentPlayer === 1 &&
      this.rules.winner === null &&
      this.phase !== 'menu' &&
      this.phase !== 'gameover'
    );
  }

  private aimDir(): Vec2 {
    return { x: Math.cos(this.aimAngle), y: Math.sin(this.aimAngle) };
  }

  private updateAimFromMouse(): void {
    const c = this.cueBall;
    const dx = this.mouse.x - c.x;
    const dy = this.mouse.y - c.y;
    if (dx * dx + dy * dy > 16) this.aimAngle = Math.atan2(dy, dx);
  }

  private handlePress(w: Vec2): void {
    if (this.touchMode) this.frozenFocus = { x: this.cueBall.x, y: this.cueBall.y };
    if (this.isLocked()) return;
    if (this.phase === 'placing') {
      this.moveCueTo(w.x, w.y);
      if (this.touchMode || !this.placeValid) return;
      this.rules = { ...this.rules, ballInHand: false };
      this.phase = 'aiming';
      this.updateAimFromMouse();
      this.commit();
      return;
    }
    if (this.phase !== 'aiming' || !this.cueBall.active) return;
    this.updateAimFromMouse();
    if (this.touchMode) return;
    this.phase = 'pulling';
    this.pullAnchor = w;
    this.power = 0;
    this.commit();
  }

  private handleMove(w: Vec2): void {
    this.mouse = w;
    if (this.isLocked()) return;
    if (this.touchMode && this.phase === 'pulling') return;
    if (this.phase === 'aiming') {
      this.updateAimFromMouse();
    } else if (this.phase === 'pulling') {
      const d = this.aimDir();
      // 조준 반대 방향(뒤로)으로 당긴 거리
      const pull = -((w.x - this.pullAnchor.x) * d.x + (w.y - this.pullAnchor.y) * d.y);
      this.power = clamp(pull / SHOT.MAX_PULL, 0, 1);
      this.commit();
    } else if (this.phase === 'placing') {
      this.moveCueTo(w.x, w.y);
    }
  }

  private handleRelease(): void {
    this.frozenFocus = null;
    if (this.touchMode || this.isLocked()) return;
    this.finishPull();
  }

  private finishPull(): void {
    if (this.phase !== 'pulling') return;
    if (this.power < SHOT.MIN_POWER) {
      this.cancelShot();
      return;
    }
    this.releaseShot();
  }

  private cancelShot(): void {
    if (this.isLocked() || this.phase !== 'pulling') return;
    this.phase = 'aiming';
    this.power = 0;
    this.updateAimFromMouse();
    this.commit();
  }

  /** 당겼던 큐를 놓아 타격 연출을 시작한다 (사람/봇 공통) */
  private releaseShot(): void {
    // 온라인: 내가 치는 샷이면 상대에게 같은 입력을 보내 같은 장면을 재생하게 한다
    if (this.online && this.net && !this.isRemoteTurn()) {
      const c = this.cueBall;
      this.net({
        t: 'shot',
        a: this.aimAngle,
        p: this.power,
        side: this.spin.side,
        top: this.spin.top,
        cx: c.x,
        cy: c.y,
      });
    }
    this.strikeFromGap = IDLE_GAP + this.power * SHOT.MAX_PULL;
    this.strikeT = 0;
    this.phase = 'striking';
    this.commit();
  }

  // -------------------------------------------------------- cue ball placing
  private spotFree(x: number, y: number): boolean {
    if (!this.table.isFreeCircle(x, y, BALL_R)) return false;
    for (const b of this.balls) {
      if (b === this.cueBall || !b.active) continue;
      if (Math.hypot(b.x - x, b.y - y) < BALL_R * 2 + 0.5) return false;
    }
    return true;
  }

  private moveCueTo(x: number, y: number): void {
    const cue = this.cueBall;
    cue.x = clamp(x, BALL_R, TABLE_W - BALL_R);
    cue.y = clamp(y, BALL_R, TABLE_H - BALL_R);
    cue.halt();
    const next = this.spotFree(cue.x, cue.y);
    if (next !== this.placeValid) {
      this.placeValid = next;
      this.commit();
    }
  }

  /** 기준점에서 가장 가까운 빈자리 (나선 탐색) */
  private findFreeSpot(px: number, py: number, ignore?: Ball): Vec2 {
    const free = (x: number, y: number) =>
      this.table.isFreeCircle(x, y, BALL_R) &&
      this.balls.every(
        (b) => b === ignore || !b.active || Math.hypot(b.x - x, b.y - y) > BALL_R * 2 + 1,
      );
    if (free(px, py)) return { x: px, y: py };
    for (let r = BALL_R * 2.2; r < 600; r += BALL_R * 1.1) {
      for (let a = 0; a < 24; a++) {
        const th = (a / 24) * TAU;
        const x = px + Math.cos(th) * r;
        const y = py + Math.sin(th) * r;
        if (free(x, y)) return { x, y };
      }
    }
    return { x: px, y: py };
  }

  // ------------------------------------------------------------------ loop
  private frame = (ts: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.suspended) {
      this.lastTs = 0;
      return;
    }
    const dt = this.lastTs === 0 ? 1 / 60 : Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    this.update(dt);
    this.draw();
  };

  private update(dt: number): void {
    // 8번 슬로모: 물리·연출 시계를 함께 늦춰 로컬에서만 느낌을 살린다
    let simDt = dt;
    if (this.slowMoLeft > 0 && !this.online) {
      this.slowMoLeft = Math.max(0, this.slowMoLeft - dt);
      simDt = dt * 0.55;
    }

    this.clock += simDt;
    this.updateBot(simDt);
    this.fx.update(simDt, this.balls);
    this.updateCamera(simDt);

    if (this.replayPlaying && this.replayPause > 0 && this.phase === 'aiming') {
      this.replayPause -= simDt;
      if (this.replayPause <= 0) {
        const next = this.replayQueue[this.replayIndex];
        if (next) this.applyReplayShot(next);
        else this.stopReplay(true);
      }
    }

    if (this.phase === 'striking') {
      this.strikeT += simDt;
      if (this.strikeT >= SHOT.STRIKE_DURATION) this.fire();
    }

    // 고정 타임스텝 물리 (렌더 프레임과 분리)
    this.accumulator += simDt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      this.physics.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;

    if (this.phase === 'rolling' && !this.physics.isMoving() && !this.isRemoteShooter()) this.finishShot();
    // 상대가 친 샷: 재생이 끝나면 상대가 보낸 결과로 맞춘다
    if (this.pendingSync) this.tryApplySync();
    this.netTick(dt);

    // 연출 알파 보간
    const showCue =
      (this.phase === 'aiming' || this.phase === 'pulling' || this.phase === 'striking') &&
      this.cueBall.active;
    this.cueAlpha = lerp(this.cueAlpha, showCue ? 1 : 0, 1 - Math.exp(-simDt * (showCue ? 9 : 16)));
    const showGuide = (this.phase === 'aiming' || this.phase === 'pulling') && !this.isRemoteTurn();
    this.guideAlpha = lerp(this.guideAlpha, showGuide ? 1 : 0, 1 - Math.exp(-simDt * 18));

    const idleAim =
      this.phase === 'aiming' && !this.isLocked() && this.fx.rackProgress >= 1 && this.power < 0.01;
    if (idleAim && this.cueBall.active) {
      this.fx.maybeStartChalk(this.cueBall.x, this.cueBall.y, this.aimAngle, true);
    }
  }

  /** 조준 줌 / 브레이크 광각 / 슬로모 펀치를 부드럽게 보간 */
  private updateCamera(dt: number): void {
    const cue = this.cueBall;
    const aiming =
      (this.phase === 'aiming' || this.phase === 'pulling') && cue.active && !this.isRemoteTurn();
    const rolling = this.phase === 'rolling' || this.phase === 'striking';

    if (this.touchMode && this.zoomed) {
      this.camZoomTarget = 2.2;
    } else if (this.breakShot && rolling) {
      this.camZoomTarget = 0.97;
    } else if (this.slowMoLeft > 0) {
      this.camZoomTarget = Math.max(this.camZoomTarget, 1.12);
    } else if (aiming) {
      // 스누커 중계처럼 아주 살짝 줌인 (티 나지 않게)
      this.camZoomTarget = this.touchMode ? 1.03 : 1.07;
    } else if (!rolling) {
      this.camZoomTarget = 1;
    } else if (!this.breakShot && this.slowMoLeft <= 0) {
      this.camZoomTarget = lerp(this.camZoomTarget, 1, 1 - Math.exp(-dt * 2.4));
    }

    this.camZoomCurrent = lerp(this.camZoomCurrent, this.camZoomTarget, 1 - Math.exp(-dt * 4.2));

    if (this.slowMoLeft > 0 && this.camFocusSmooth) {
      // 포켓 쪽 유지
    } else if (aiming || (this.touchMode && this.zoomed)) {
      const target = this.frozenFocus ?? { x: cue.x, y: cue.y };
      if (!this.camFocusSmooth) this.camFocusSmooth = { ...target };
      else {
        this.camFocusSmooth.x = lerp(this.camFocusSmooth.x, target.x, 1 - Math.exp(-dt * 8));
        this.camFocusSmooth.y = lerp(this.camFocusSmooth.y, target.y, 1 - Math.exp(-dt * 8));
      }
    } else if (this.breakShot && rolling) {
      this.camFocusSmooth = { x: TABLE_W * 0.55, y: TABLE_H / 2 };
    } else if (!rolling || Math.abs(this.camZoomCurrent - 1) < 0.02) {
      if (!rolling) this.camFocusSmooth = null;
    }
  }

  private fire(): void {
    const cue = this.cueBall;
    const speed = powerToSpeed(this.power);
    const strikeSpin = this.spin;
    const strikePower = this.power;

    if (!this.replayPlaying) {
      this.replayLog.push({
        balls: this.exportBalls(),
        pocketed: [...this.pocketed],
        angle: this.aimAngle,
        power: strikePower,
        spin: { ...strikeSpin },
      });
    }

    applyShotSpin(cue, this.aimAngle, speed, strikeSpin);
    // 온라인에서 양쪽 재생이 같도록, 타격 시점부터 스텝을 센다 (프레임 타이밍 잔여분 제거)
    this.accumulator = 0;

    this.fx.cueStrike(cue.x, cue.y, this.aimAngle, strikePower, strikeSpin);
    this.breakShot = this.shots === 0 && this.config.mode !== 'trick' && !this.replayPlaying;

    this.activeBefore = this.balls.filter((b) => b.id !== 0 && b.active).map((b) => b.id);
    this.recorder.reset();
    this.audio.playCueStrike(strikePower);
    if (!this.replayPlaying) this.shots++;
    this.phase = 'rolling';
    this.power = 0;
    this.spin = NO_SPIN;
    this.notice = null;
    this.commit();
  }

  // ----------------------------------------------------------------- rules
  private finishShot(): void {
    this.breakShot = false;
    this.slowMoLeft = 0;
    this.camZoomTarget = 1;
    this.audio.playSettle();

    const report: ShotReport = {
      ...this.recorder.report,
      pocketed: [...this.recorder.report.pocketed],
      cushionBallIds: [...this.recorder.report.cushionBallIds],
    };
    this.lastShot = report;

    if (this.replayPlaying) {
      this.advanceReplay();
      return;
    }

    const prevRules = this.rules;
    const practice = this.config.mode === 'practice';
    const trick = this.config.mode === 'trick';
    const ev =
      practice || trick
        ? resolvePracticeShot(prevRules, report, this.activeBefore)
        : resolveShot(prevRules, report, this.activeBefore);
    const shooter = prevRules.currentPlayer;

    if (ev.respot8) this.respotEight();

    this.rules = ev.state;
    this.endReason = ev.endReason;

    // 트릭샷: 타깃 달성 / 샷 초과
    if (trick && this.challenge) {
      const done = challengeTargetsDone(this.challenge, this.pocketed);
      if (done) {
        this.rules = { ...this.rules, winner: 0, ballInHand: false };
        this.endReason = `${this.challenge.title} 성공!`;
        this.phase = 'gameover';
        this.clearSave();
        this.showNotice('트릭샷 성공!', 'win');
        this.commit();
        return;
      }
      if (this.shots >= this.challenge.maxShots) {
        this.rules = { ...this.rules, winner: 1, ballInHand: false };
        this.endReason = `샷 ${this.challenge.maxShots}회를 모두 썼습니다.`;
        this.phase = 'gameover';
        this.clearSave();
        this.showNotice('도전 실패', 'foul');
        this.commit();
        return;
      }
    }

    const cue = this.cueBall;
    if (ev.winner !== null && !trick) {
      this.phase = 'gameover';
      if (!this.online) this.clearSave();
      this.showNotice(
        practice ? '테이블 클리어!' : `${this.nameOf(ev.winner)} 승리!`,
        'win',
      );
      this.sendSync(shooter, ev);
      this.commit();
      return;
    }

    if (ev.foul) {
      // 다음 플레이어가 큐볼을 원하는 곳에 놓는다 (볼 인 핸드) — 연습/트릭은 본인 배치
      if (!cue.active) {
        const spot = this.findFreeSpot(HEAD_SPOT.x, HEAD_SPOT.y, cue);
        cue.x = spot.x;
        cue.y = spot.y;
        cue.halt();
        cue.state = 'active';
        cue.pocketIndex = -1;
        cue.resetOrientation();
      }
      this.placeValid = this.spotFree(cue.x, cue.y);
      this.phase = 'placing';
    } else {
      this.phase = 'aiming';
    }

    this.showNotice(
      practice || trick
        ? this.describePracticeShot(ev)
        : this.describeShot(shooter, ev, ev.state.currentPlayer),
      ev.foul ? 'foul' : ev.keepTurn || practice || trick ? 'good' : 'info',
    );
    this.updateAimFromMouse();
    this.saveGame();
    this.sendSync(shooter, ev);
    this.commit();
    this.maybeStartBot();
  }

  /** 온라인: 내 샷의 최종 결과를 상대에게 보낸다 */
  private sendSync(shooter: PlayerIndex, ev: ShotEval): void {
    if (!this.online || !this.net) return;
    this.net({
      t: 'sync',
      d: {
        balls: this.exportBalls(),
        rules: this.rules,
        pocketed: this.pocketed,
        shots: this.shots,
        phase: this.phase === 'gameover' ? 'gameover' : this.phase === 'placing' ? 'placing' : 'aiming',
        shooter,
        ev: {
          foul: ev.foul,
          reasons: ev.reasons,
          keepTurn: ev.keepTurn,
          assigned: ev.assigned,
          endReason: ev.endReason,
        },
      },
    });
  }

  private describeShot(
    shooter: PlayerIndex,
    ev: Pick<ShotEval, 'foul' | 'reasons' | 'assigned' | 'keepTurn'>,
    next: PlayerIndex,
  ): string {
    const lines: string[] = [];
    if (ev.foul) {
      lines.push(`FOUL · ${ev.reasons[0]}`);
      lines.push(`${this.nameOf(next)} 볼 인 핸드`);
    } else {
      if (ev.assigned) {
        lines.push(
          `${this.nameOf(shooter)}: ${ev.assigned === 'solids' ? '솔리드(1~7)' : '스트라이프(9~15)'} 배정`,
        );
      }
      lines.push(ev.keepTurn ? `${this.nameOf(next)} 한 번 더!` : `${this.nameOf(next)} 차례`);
    }
    return lines.join('\n');
  }

  private describePracticeShot(
    ev: Pick<ShotEval, 'foul' | 'reasons' | 'respot8' | 'pocketedOwn'>,
  ): string {
    if (ev.foul) return `FOUL · ${ev.reasons[0]}\n큐볼을 다시 놓으세요`;
    if (ev.respot8) return '8번 공을 되돌렸습니다\n이어서 연습하세요';
    if (ev.pocketedOwn.length > 0) return '좋은 샷!\n이어서 치세요';
    return '이어서 연습하세요';
  }

  /** 브레이크에서 들어간 8번 공을 풋 스팟에 되돌린다 */
  private respotEight(): void {
    const eight = this.balls.find((b) => b.id === 8);
    if (!eight) return;
    const spot = this.findFreeSpot(FOOT_SPOT.x, FOOT_SPOT.y, eight);
    eight.x = spot.x;
    eight.y = spot.y;
    eight.halt();
    eight.state = 'active';
    eight.pocketIndex = -1;
    this.pocketed = this.pocketed.filter((id) => id !== 8);
  }

  // -------------------------------------------------------------------- bot
  private maybeStartBot(): void {
    if (!this.isBotTurn() || this.botRun) return;
    if (this.phase !== 'aiming' && this.phase !== 'placing') return;

    const id = ++this.botSeq;
    const cue = this.cueBall;
    this.botRun = {
      id,
      stage: 'thinking',
      t: 0,
      plan: null,
      fromX: cue.x,
      fromY: cue.y,
      fromAngle: this.aimAngle,
    };

    const input: BotInput = {
      balls: this.balls
        .filter((b) => b.active)
        .map((b) => ({ id: b.id, x: b.x, y: b.y })),
      ballInHand: this.rules.ballInHand,
      rules: this.rules,
      me: 1,
      difficulty: this.config.difficulty,
      seed: (Math.random() * 2 ** 31) | 0,
    };

    this.botClient
      .plan(input)
      .then((plan) => {
        if (this.botRun?.id === id) this.botRun.plan = plan;
      })
      .catch(() => {
        if (this.botRun?.id === id) this.botRun.plan = this.emergencyPlan();
      });
    this.commit();
  }

  /** 계산에 실패했을 때: 가장 가까운 공을 향해 보통 세기로 친다 */
  private emergencyPlan(): BotPlan {
    const cue = this.cueBall;
    let best: Ball | null = null;
    let bd = Infinity;
    for (const b of this.balls) {
      if (b.id === 0 || !b.active) continue;
      const d = Math.hypot(b.x - cue.x, b.y - cue.y);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    const angle = best ? Math.atan2(best.y - cue.y, best.x - cue.x) : 0;
    return { angle, speed: 900, power: 0.5, spin: NO_SPIN, placement: null, score: 0, evaluated: 0 };
  }

  private updateBot(dt: number): void {
    const r = this.botRun;
    if (!r) return;
    if (!this.isBotTurn()) {
      this.botRun = null;
      return;
    }
    r.t += dt;
    const cue = this.cueBall;

    switch (r.stage) {
      case 'thinking': {
        // 생각 중인 듯 조준선을 살짝 흔든다
        this.aimAngle += Math.sin(this.clock * 2.3) * dt * 0.22;
        const plan = r.plan;
        if (plan && r.t >= BOT_MIN_THINK) {
          r.t = 0;
          r.fromX = cue.x;
          r.fromY = cue.y;
          r.fromAngle = this.aimAngle;
          r.stage = plan.placement && this.phase === 'placing' ? 'placing' : 'aiming';
          if (r.stage === 'aiming' && this.phase === 'placing') this.finishBotPlacement();
        }
        break;
      }
      case 'placing': {
        const plan = r.plan!;
        const k = easeOutCubic(clamp(r.t / BOT_PLACE_TIME, 0, 1));
        cue.x = lerp(r.fromX, plan.placement!.x, k);
        cue.y = lerp(r.fromY, plan.placement!.y, k);
        if (r.t >= BOT_PLACE_TIME) {
          cue.x = plan.placement!.x;
          cue.y = plan.placement!.y;
          this.finishBotPlacement();
          r.stage = 'aiming';
          r.t = 0;
          r.fromAngle = this.aimAngle;
        }
        break;
      }
      case 'aiming': {
        const plan = r.plan!;
        const k = easeOutCubic(clamp(r.t / BOT_AIM_TIME, 0, 1));
        let diff = plan.angle - r.fromAngle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.aimAngle = r.fromAngle + diff * k;
        if (r.t >= BOT_AIM_TIME) {
          this.aimAngle = plan.angle;
          r.stage = 'pulling';
          r.t = 0;
          this.spin = plan.spin;
          this.phase = 'pulling';
          this.power = 0;
          this.commit();
        }
        break;
      }
      case 'pulling': {
        const plan = r.plan!;
        const k = easeOutCubic(clamp(r.t / BOT_PULL_TIME, 0, 1));
        this.power = plan.power * k;
        this.commit();
        if (r.t >= BOT_PULL_TIME + BOT_HOLD_TIME) {
          this.power = plan.power;
          this.botRun = null;
          this.releaseShot();
        }
        break;
      }
    }
  }

  private finishBotPlacement(): void {
    this.rules = { ...this.rules, ballInHand: false };
    this.phase = 'aiming';
    this.commit();
  }

  // ---------------------------------------------------------------- drawing
  private currentGap(): number {
    const bob = Math.sin(this.clock * 2.4) * 0.9;
    switch (this.phase) {
      case 'pulling':
        return IDLE_GAP + this.power * SHOT.MAX_PULL;
      case 'striking': {
        // 백스윙 끝에서 잠깐 멈춘 뒤 가속 포워드
        if (this.strikeT < SHOT.STRIKE_HOLD) return this.strikeFromGap;
        const u = clamp((this.strikeT - SHOT.STRIKE_HOLD) / SHOT.STRIKE_SWING, 0, 1);
        return lerp(this.strikeFromGap, CONTACT_GAP, easeInQuad(u));
      }
      case 'aiming':
        return IDLE_GAP + bob;
      default:
        return IDLE_GAP;
    }
  }

  private draw(): void {
    const r = this.renderer;
    if (!r) return;
    const cue = this.cueBall;

    let guide: GuideResult | null = null;
    if (cue.active && this.guideAlpha > 0.01) {
      // 어려움은 스핀 궤도를 보여주지 않는다. 2인 대전과 쉬움·보통만 미리보기를 본다.
      const previewSpin = this.config.mode !== 'bot' || this.config.difficulty !== 'hard';
      const previewSpeed = powerToSpeed(this.power >= SHOT.MIN_POWER ? this.power : 0.45);
      guide = computeGuide(
        this.table,
        this.balls,
        cue,
        this.aimAngle,
        previewSpin ? this.spin : NO_SPIN,
        previewSpeed,
      );
    }

    const z = this.camZoomCurrent;
    const useFocus = z > 1.015 || z < 0.985;
    const focus = this.camFocusSmooth ?? {
      x: cue.active ? cue.x : TABLE_W / 2,
      y: cue.active ? cue.y : TABLE_H / 2,
    };
    r.setCamera(useFocus ? z : 1, useFocus ? focus : null);

    const cueState: CueState | null =
      cue.active && this.cueAlpha > 0.01
        ? { x: cue.x, y: cue.y, angle: this.aimAngle, gap: this.currentGap(), alpha: this.cueAlpha }
        : null;

    const showBridge =
      this.skin === 'classic' &&
      (this.phase === 'aiming' || this.phase === 'pulling') &&
      !this.touchMode &&
      !this.isLocked();

    r.render({
      balls: this.balls,
      physicsTime: this.physics.time,
      clock: this.clock,
      guide,
      guideAlpha: this.guideAlpha,
      cue: cueState,
      placing:
        this.phase === 'placing' || this.botRun?.stage === 'placing'
          ? { x: cue.x, y: cue.y, valid: this.placeValid || this.isBotTurn() }
          : null,
      effects: this.skin === 'classic' ? this.fx : null,
      showBridge,
      diamondHint: this.skin === 'classic',
    });
  }
}

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '쉬움',
  normal: '보통',
  hard: '어려움',
};
