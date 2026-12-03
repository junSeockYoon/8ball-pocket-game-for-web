import { Ball } from './Ball';
import { BALL_R, PHYSICS } from './constants';

/**
 * 쿠션 반사 + 사이드 스핀에 의한 접선 마찰.
 * 물리 엔진과 조준선이 같은 각도로 튕기도록 한곳에서 계산한다.
 */
export function deflectCushion(
  vx: number,
  vy: number,
  wz: number,
  nx: number,
  ny: number,
  e: number,
): { vx: number; vy: number; wz: number } {
  const vn = vx * nx + vy * ny;
  if (vn >= 0) return { vx, vy, wz };
  const impact = -vn;
  vx -= (1 + e) * vn * nx;
  vy -= (1 + e) * vn * ny;

  const tx = -ny;
  const ty = nx;
  const vt = vx * tx + vy * ty;
  const slip = PHYSICS.CUSHION_SLIP_K * vt - BALL_R * wz;
  if (Math.abs(slip) > 1e-6) {
    const sgn = slip > 0 ? 1 : -1;
    const jn = (1 + e) * impact;
    // 스핀이 미끄럼의 대부분이면 마찰을 키워 반사각이 더 꺾이게 한다.
    // 스핀이 없으면 예전과 같은 마찰이라 기존 샷 감각은 유지된다.
    const spinShare = Math.min(1, Math.abs(BALL_R * wz) / Math.abs(slip));
    const mu =
      PHYSICS.CUSHION_FRICTION +
      (PHYSICS.CUSHION_SPIN_FRICTION - PHYSICS.CUSHION_FRICTION) * spinShare;
    const jt = Math.min(mu * jn, Math.abs(slip) / (PHYSICS.CUSHION_SLIP_K + 2.5));
    vx -= tx * sgn * jt;
    vy -= ty * sgn * jt;
    wz += (2.5 * sgn * jt) / BALL_R;
  }
  return { vx, vy, wz };
}
import { clamp } from './math';
import { Pocket, Table } from './Table';

export interface PhysicsEvents {
  /** 공-공 충돌 (speed = 접촉 법선 방향 상대속도) */
  onBallCollision?(a: Ball, b: Ball, speed: number): void;
  /** 쿠션/조/너클 충돌 */
  onCushion?(ball: Ball, speed: number, kind: 'rail' | 'jaw' | 'knuckle'): void;
  /** 포켓 입수 */
  onPocket?(ball: Ball, pocket: Pocket, speed: number): void;
}

/**
 * 당구 특화 2D 물리 엔진.
 *
 * - 서브스텝: 매 프레임을 최소 {@link PHYSICS.MIN_SUBSTEPS}회, 공 속도에 따라 더 잘게 나눈다.
 * - 공-공: 접촉 시점(TOI)을 역산해 정확한 법선으로 충돌 처리 → 운동량 보존 + 반발계수,
 *   이후 잔여 겹침은 위치 보정으로 제거.
 * - 쿠션: 선분(레일·조) + 둥근 너클과의 원-선분 충돌.
 * - 마찰: 등감속 + 점성 감쇠, 임계 속도 이하에서는 vx = vy = 0 으로 완전 정지.
 */
export class PhysicsEngine {
  /** 누적 시뮬레이션 시간(초) */
  time = 0;
  /** 마지막 step 에서 사용한 서브스텝 수 (디버그/테스트용) */
  lastSubsteps = 0;

  constructor(
    private readonly table: Table,
    private balls: Ball[],
    private readonly events: PhysicsEvents = {},
  ) {}

  setBalls(balls: Ball[]): void {
    this.balls = balls;
  }

  /** 움직이는 활성 공이 하나라도 있는가 */
  isMoving(): boolean {
    for (const b of this.balls) if (b.active && b.moving) return true;
    return false;
  }

  step(frameDt: number): void {
    const dt = clamp(frameDt, 0, PHYSICS.MAX_FRAME_DT);

    let maxSpeed = 0;
    for (const b of this.balls) {
      if (b.active) {
        const s = b.speed;
        if (s > maxSpeed) maxSpeed = s;
      }
    }

    if (maxSpeed === 0 && !this.isMoving()) {
      this.lastSubsteps = 0;
      this.time += dt;
      return;
    }

    const n = clamp(
      Math.ceil((maxSpeed * dt) / PHYSICS.MAX_STEP_DISTANCE),
      PHYSICS.MIN_SUBSTEPS,
      PHYSICS.MAX_SUBSTEPS,
    );
    const h = dt / n;
    this.lastSubsteps = n;
    for (let i = 0; i < n; i++) {
      this.substep(h);
      this.time += h;
    }
  }

  private substep(h: number): void {
    const balls = this.balls;

    // 1) 마찰 + 이동
    for (const b of balls) {
      if (!b.active || !b.moving) continue;
      this.applyTableFriction(b, h);
    }

    // 2) 공-공 충돌 (밀집 구간에서의 연쇄 전달을 위해 2회 반복)
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (!a.active) continue;
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (!b.active) continue;
          if (!a.moving && !b.moving) continue;
          this.collideBalls(a, b, h);
        }
      }
    }

    // 3) 쿠션 / 조 / 너클
    for (const b of balls) {
      if (!b.active) continue;
      this.collideCushions(b);
    }

    // 4) 포켓 판정 (+ 정지한 공의 포켓 가장자리 낙하)
    for (const b of balls) {
      if (!b.active) continue;
      this.checkPocket(b);
    }
  }

  /**
   * 천과의 마찰.
   * - 접촉점 속도 u = v + ω×r 이 0이 아니면 미끄럼 마찰(일정 가속도)로 u 가 0이 될 때까지
   *   속도와 스핀을 함께 조정한다 (팔로우/드로우가 나타나는 원인).
   * - u ≈ 0 이면 순수 구름: 구름 저항으로 감속하며 스핀은 속도에 맞춰 따라간다.
   */
  private applyTableFriction(b: Ball, h: number): void {
    const R = b.radius;
    const ux = b.vx - R * b.wy;
    const uy = b.vy + R * b.wx;
    const us = Math.hypot(ux, uy);

    // 사이드 스핀은 천 마찰로 서서히 줄어든다
    if (b.wz !== 0) {
      const d = PHYSICS.SPIN_DECAY * h;
      b.wz = Math.abs(b.wz) <= d ? 0 : b.wz - Math.sign(b.wz) * d;
    }

    if (us > PHYSICS.SLIP_EPS) {
      const a = PHYSICS.SLIDE_FRICTION;
      const dec = 3.5 * a * h;
      const f = Math.min(1, us / dec);
      const ax = ux / us;
      const ay = uy / us;
      b.vx -= a * ax * h * f;
      b.vy -= a * ay * h * f;
      b.wx -= (2.5 * a * ay * h * f) / R;
      b.wy += (2.5 * a * ax * h * f) / R;
    } else {
      const s = Math.hypot(b.vx, b.vy);
      const ns = s - (PHYSICS.ROLL_DECEL + PHYSICS.ROLL_DAMPING * s) * h;
      if (ns <= PHYSICS.STOP_SPEED) {
        b.halt();
        return;
      }
      const k = ns / s;
      b.vx *= k;
      b.vy *= k;
      b.wy = b.vx / R;
      b.wx = -b.vy / R;
    }

    // 미끄럼 중 속도가 임계 이하로 떨어진 경우에도 정지 처리 (스핀이 남아 있으면 계속 미끄러진다)
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0 && sp <= PHYSICS.STOP_SPEED && Math.hypot(b.wx, b.wy) * R <= PHYSICS.STOP_SPEED) {
      b.halt();
      return;
    }

    // 사이드 스핀: 천이 공을 옆으로 밀어 경로가 호를 그린다
    if (b.wz !== 0 && sp > PHYSICS.STOP_SPEED) {
      const dth = -PHYSICS.SWERVE * b.wz * h;
      const c = Math.cos(dth);
      const sn = Math.sin(dth);
      const vx = b.vx;
      b.vx = c * vx - sn * b.vy;
      b.vy = sn * vx + c * b.vy;
      if (us <= PHYSICS.SLIP_EPS) {
        b.wy = b.vx / R;
        b.wx = -b.vy / R;
      }
    }

    const dx = b.vx * h;
    const dy = b.vy * h;
    b.x += dx;
    b.y += dy;
    if (b.trackRoll) b.spinBy(h);
  }

  private collideBalls(a: Ball, b: Ball, h: number): void {
    const minD = a.radius + b.radius;
    let dx = a.x - b.x;
    let dy = a.y - b.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= minD * minD) return;

    const rvx = a.vx - b.vx;
    const rvy = a.vy - b.vy;
    const dv = dx * rvx + dy * rvy; // d · v  (< 0 이면 접근 중)

    if (dv < 0) {
      // 접촉 시점(τ 이전)을 역산: |d - v τ| = 2R
      const vv = rvx * rvx + rvy * rvy;
      const disc = dv * dv - vv * (d2 - minD * minD);
      let tau = (dv + Math.sqrt(Math.max(0, disc))) / vv;
      tau = clamp(tau, 0, h);

      let cx = dx - rvx * tau;
      let cy = dy - rvy * tau;
      const cl = Math.hypot(cx, cy) || minD;
      cx /= cl;
      cy /= cl;

      const vn = rvx * cx + rvy * cy; // < 0
      if (vn < 0) {
        // 동일 질량 탄성 충돌: 법선 방향 속도를 (1+e)/2 만큼 교환
        const j = (-(1 + PHYSICS.BALL_RESTITUTION) * vn) / 2;
        a.vx += j * cx;
        a.vy += j * cy;
        b.vx -= j * cx;
        b.vy -= j * cy;

        // 접촉면 마찰: 상대 접선 속도(+사이드 스핀)에 의한 스로우와 스핀 전달
        const tx = -cy;
        const ty = cx;
        const slip = rvx * tx + rvy * ty - a.radius * (a.wz + b.wz);
        let fx = 0;
        let fy = 0;
        if (Math.abs(slip) > 1e-6) {
          const sgn = slip > 0 ? 1 : -1;
          const jt = Math.min(PHYSICS.BALL_FRICTION * j, Math.abs(slip) / 7);
          fx = -sgn * jt * tx;
          fy = -sgn * jt * ty;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
          const dw = (2.5 * sgn * jt) / a.radius;
          a.wz += dw;
          b.wz += dw;
        }

        // 접촉 시점부터 새 속도로 τ 만큼 진행했던 것으로 위치를 재구성
        a.x += (j * cx + fx) * tau;
        a.y += (j * cy + fy) * tau;
        b.x -= (j * cx + fx) * tau;
        b.y -= (j * cy + fy) * tau;

        this.events.onBallCollision?.(a, b, -vn);
      }
      dx = a.x - b.x;
      dy = a.y - b.y;
    }

    // 위치 보정: 남은 겹침을 양쪽에 균등 분배
    const dist = Math.hypot(dx, dy);
    const overlap = minD - dist;
    if (overlap > PHYSICS.POSITION_SLOP) {
      let nx: number;
      let ny: number;
      if (dist > 1e-9) {
        nx = dx / dist;
        ny = dy / dist;
      } else {
        nx = 1;
        ny = 0;
      }
      const corr = overlap / 2 + 1e-4;
      a.x += nx * corr;
      a.y += ny * corr;
      b.x -= nx * corr;
      b.y -= ny * corr;
    }
  }

  private collideCushions(ball: Ball): void {
    const table = this.table;
    const r = ball.radius;

    for (const s of table.segments) {
      const abx = s.ux * s.len;
      const aby = s.uy * s.len;
      let t = ((ball.x - s.ax) * abx + (ball.y - s.ay) * aby) / (s.len * s.len);
      t = clamp(t, 0, 1);
      const px = s.ax + abx * t;
      const py = s.ay + aby * t;
      this.resolveCircleContact(ball, px, py, r, s.restitution, s.kind, s.kind === 'rail');
    }

    for (const k of table.knuckles) {
      this.resolveCircleContact(ball, k.x, k.y, r + k.radius, k.restitution, 'knuckle', false);
    }
  }

  /** 공 중심과 접점(px,py) 사이 거리가 rho 미만이면 반사 + 위치 보정 */
  private resolveCircleContact(
    ball: Ball,
    px: number,
    py: number,
    rho: number,
    baseE: number,
    kind: 'rail' | 'jaw' | 'knuckle',
    speedDependent: boolean,
  ): void {
    const dx = ball.x - px;
    const dy = ball.y - py;
    const d2 = dx * dx + dy * dy;
    if (d2 >= rho * rho) return;

    const d = Math.sqrt(d2);
    if (d < 1e-9) return;
    const nx = dx / d;
    const ny = dy / d;
    const pen = rho - d;
    const vn = ball.vx * nx + ball.vy * ny;

    if (vn < 0) {
      const impact = -vn;
      const e = speedDependent
        ? Math.max(
            PHYSICS.RAIL_RESTITUTION_MIN,
            baseE - impact / PHYSICS.RAIL_RESTITUTION_SPEED_FALLOFF,
          )
        : baseE;
      const def = deflectCushion(ball.vx, ball.vy, ball.wz, nx, ny, e);
      ball.vx = def.vx;
      ball.vy = def.vy;
      ball.wz = def.wz;

      // 접촉 시점부터 반사 후 속도로 진행했다고 보고 위치 재구성 (= 침투 깊이 * (1+e))
      const push = pen * (1 + e);
      ball.x += nx * push;
      ball.y += ny * push;

      this.events.onCushion?.(ball, -vn, kind);
    } else {
      ball.x += nx * pen;
      ball.y += ny * pen;
    }
  }

  private checkPocket(ball: Ball): void {
    const table = this.table;
    let idx = table.pocketAt(ball.x, ball.y);

    // 포켓 입구에 걸쳐 멈춘 공은 중력으로 빠진다
    if (idx < 0 && !ball.moving) idx = table.pocketAt(ball.x, ball.y, BALL_R * 0.9);

    // 안전장치: 테이블 밖으로 벗어난 공은 가장 가까운 포켓으로 처리
    if (idx < 0) {
      const m = BALL_R * 0.5;
      if (
        ball.x < -m ||
        ball.x > table.width + m ||
        ball.y < -m ||
        ball.y > table.height + m
      ) {
        idx = table.nearestPocket(ball.x, ball.y).index;
      }
    }
    if (idx < 0) return;

    const speed = ball.speed;
    ball.state = 'pocketed';
    ball.pocketIndex = idx;
    ball.pocketedAt = this.time;
    ball.halt();
    this.events.onPocket?.(ball, table.pockets[idx], speed);
  }
}
