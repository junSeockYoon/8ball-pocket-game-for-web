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
import { computeGuide, GuideResult } from './Guide';
import { InputController } from './InputController';
import { clamp, easeInQuad, easeOutCubic, lerp, TAU, Vec2 } from './math';
import { PhysicsEngine } from './PhysicsEngine';
import { createBalls } from './Rack';
import { CueState, Renderer, SkinId } from './Renderer';
import { initialRules, PlayerIndex, resolveShot, RulesState, ShotEval } from './Rules';
import { applyShotSpin, clampSpin, NO_SPIN, powerToSpeed, type Spin } from './shot';
import { ShotRecorder } from './ShotRecorder';
import { Table } from './Table';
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

  // 봇
  private botRun: BotRun | null = null;
  private botSeq = 0;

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
      },
      onPocket: (ball, pocket, speed) => {
        rec.onPocket?.(ball, pocket, speed);
        this.audio.playPocket(speed);
        if (!ball.isCue) this.pocketed = [...this.pocketed, ball.id];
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
    this.audio.unlock();
    this.config = config;
    this.botRun = null;
    this.botSeq++;
    this.balls = createBalls();
    this.physics.setBalls(this.balls);
    this.rules = initialRules();
    this.phase = 'aiming';
    this.power = 0;
    this.spin = NO_SPIN;
    this.pocketed = [];
    this.shots = 0;
    this.lastShot = null;
    this.endReason = null;
    this.recorder.reset();
    this.accumulator = 0;
    this.cueAlpha = 0;
    this.guideAlpha = 0;
    this.updateAimFromMouse();
    this.saveGame();
    this.showNotice(`브레이크 샷!\n${this.nameOf(0)} 차례`, 'info');
    this.commit();
    this.maybeStartBot();
  }

  restart(): void {
    this.startGame(this.config);
  }

  // ------------------------------------------------- 이어하기 / 회사 모드
  /** 공이 멈춘 지금 상태를 저장한다 (탭을 닫아도 이어할 수 있다) */
  private saveGame(): void {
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
      if (this.phase === 'pulling' && !this.isBotTurn()) this.cancelShot();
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
    this.botRun = null;
    this.botSeq++;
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
    if (!this.touchMode || this.isBotTurn()) return;
    if (this.phase !== 'aiming' || !this.cueBall.active) return;
    this.phase = 'pulling';
    this.power = 0;
    this.commit();
  }

  setTouchPower(power: number): void {
    if (!this.touchMode || this.isBotTurn() || this.phase !== 'pulling') return;
    const next = clamp(power, 0, 1);
    if (next === this.power) return;
    this.power = next;
    this.commit();
  }

  /** 파워 바에서 손을 떼면 발사. 너무 약하면 취소 */
  endTouchPower(): void {
    if (!this.touchMode || this.isBotTurn()) return;
    this.finishPull();
  }

  /** 큐볼 타점 지정 (단위 원 안으로 제한). 사람 차례에만 가능 */
  setSpin(side: number, top: number): void {
    if (this.isBotTurn()) return;
    if (this.phase !== 'aiming' && this.phase !== 'pulling' && this.phase !== 'placing') return;
    const next = clampSpin(Math.round(side * 100) / 100, Math.round(top * 100) / 100);
    if (next.side === this.spin.side && next.top === this.spin.top) return;
    this.spin = next;
    this.commit();
  }

  /** 조준을 라디안만큼 돌린다 (터치용 미세 조절) */
  nudgeAim(delta: number): void {
    if (this.isBotTurn()) return;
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
    if (!this.touchMode || this.isBotTurn() || this.phase !== 'placing' || !this.placeValid) return;
    this.rules = { ...this.rules, ballInHand: false };
    this.phase = 'aiming';
    this.updateAimFromMouse();
    this.commit();
  }

  private nameOf(p: PlayerIndex): string {
    if (this.config.mode === 'bot') {
      return p === 0 ? '나' : `BOT (${DIFFICULTY_LABEL[this.config.difficulty]})`;
    }
    return `Player ${p + 1}`;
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
      notice: this.notice,
      endReason: this.endReason,
      lastShot: this.lastShot,
      placeValid: this.placeValid,
      zoomed: this.zoomed,
      spin: this.spin,
      resumeShots: this.savedShots,
    };
  }

  private configRef: GameConfig = this.config;
  private cachedConfig(): GameConfig {
    if (
      this.configRef.mode !== this.config.mode ||
      this.configRef.difficulty !== this.config.difficulty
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
    if (this.isBotTurn()) return;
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
    if (this.isBotTurn()) return;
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
    if (this.touchMode || this.isBotTurn()) return;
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
    if (this.isBotTurn() || this.phase !== 'pulling') return;
    this.phase = 'aiming';
    this.power = 0;
    this.updateAimFromMouse();
    this.commit();
  }

  /** 당겼던 큐를 놓아 타격 연출을 시작한다 (사람/봇 공통) */
  private releaseShot(): void {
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
    this.clock += dt;

    this.updateBot(dt);

    if (this.phase === 'striking') {
      this.strikeT += dt;
      if (this.strikeT >= SHOT.STRIKE_DURATION) this.fire();
    }

    // 고정 타임스텝 물리 (렌더 프레임과 분리)
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      this.physics.step(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;

    if (this.phase === 'rolling' && !this.physics.isMoving()) this.finishShot();

    // 연출 알파 보간
    const showCue =
      (this.phase === 'aiming' || this.phase === 'pulling' || this.phase === 'striking') &&
      this.cueBall.active;
    this.cueAlpha = lerp(this.cueAlpha, showCue ? 1 : 0, 1 - Math.exp(-dt * (showCue ? 9 : 16)));
    const showGuide = this.phase === 'aiming' || this.phase === 'pulling';
    this.guideAlpha = lerp(this.guideAlpha, showGuide ? 1 : 0, 1 - Math.exp(-dt * 18));
  }

  private fire(): void {
    const cue = this.cueBall;
    const speed = powerToSpeed(this.power);
    applyShotSpin(cue, this.aimAngle, speed, this.spin);

    this.activeBefore = this.balls.filter((b) => b.id !== 0 && b.active).map((b) => b.id);
    this.recorder.reset();
    this.audio.playCueStrike(this.power);
    this.shots++;
    this.phase = 'rolling';
    this.power = 0;
    this.spin = NO_SPIN;
    this.notice = null;
    this.commit();
  }

  // ----------------------------------------------------------------- rules
  private finishShot(): void {
    const report: ShotReport = {
      ...this.recorder.report,
      pocketed: [...this.recorder.report.pocketed],
      cushionBallIds: [...this.recorder.report.cushionBallIds],
    };
    this.lastShot = report;

    const prevRules = this.rules;
    const ev = resolveShot(prevRules, report, this.activeBefore);
    const shooter = prevRules.currentPlayer;

    if (ev.respot8) this.respotEight();

    this.rules = ev.state;
    this.endReason = ev.endReason;

    const cue = this.cueBall;
    if (ev.winner !== null) {
      this.phase = 'gameover';
      this.clearSave();
      this.showNotice(`${this.nameOf(ev.winner)} 승리!`, 'win');
      this.commit();
      return;
    }

    if (ev.foul) {
      // 다음 플레이어가 큐볼을 원하는 곳에 놓는다 (볼 인 핸드)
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

    this.showNotice(this.describeShot(shooter, ev), ev.foul ? 'foul' : ev.keepTurn ? 'good' : 'info');
    this.updateAimFromMouse();
    this.saveGame();
    this.commit();
    this.maybeStartBot();
  }

  private describeShot(shooter: PlayerIndex, ev: ShotEval): string {
    const lines: string[] = [];
    const next = ev.state.currentPlayer;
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
        const t = clamp(this.strikeT / SHOT.STRIKE_DURATION, 0, 1);
        return lerp(this.strikeFromGap, CONTACT_GAP, easeInQuad(t));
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
    const zoom = this.touchMode && this.zoomed;
    const focus = this.frozenFocus ?? {
      x: cue.active ? cue.x : TABLE_W / 2,
      y: cue.active ? cue.y : TABLE_H / 2,
    };
    r.setCamera(zoom ? 2.2 : 1, zoom ? focus : null);

    const cueState: CueState | null =
      cue.active && this.cueAlpha > 0.01
        ? { x: cue.x, y: cue.y, angle: this.aimAngle, gap: this.currentGap(), alpha: this.cueAlpha }
        : null;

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
    });
  }
}

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: '쉬움',
  normal: '보통',
  hard: '어려움',
};
