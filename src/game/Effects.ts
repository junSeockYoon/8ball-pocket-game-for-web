import { BALL_R, PHYSICS, TABLE_H, TABLE_W } from './constants';
import { clamp, createRng, lerp } from './math';
import type { Ball } from './Ball';
import type { Spin } from './shot';

/** 천장 램프가 비추는 펠트 중심 (약간 헤드 쪽) */
export const LAMP = { x: TABLE_W * 0.48, y: TABLE_H * 0.48 } as const;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  a: number;
}

interface TipMark {
  x: number;
  y: number;
  /** 샷 방향(라디안) — 자국이 맞은 쪽 반구에 붙음 */
  angle: number;
  side: number;
  top: number;
  life: number;
}

interface SkidPoint {
  x: number;
  y: number;
  life: number;
  w: number;
}

interface CushionPulse {
  x: number;
  y: number;
  nx: number;
  ny: number;
  life: number;
  power: number;
}

/**
 * 당구장 연출용 이펙트(분필·스키드·쿠션 압축·랙 인트로).
 * 물리와 분리되어 있어 온라인 결정론을 해치지 않는다.
 */
export class Effects {
  private particles: Particle[] = [];
  private tipMarks: TipMark[] = [];
  private skids: SkidPoint[] = [];
  private cushions: CushionPulse[] = [];
  private skidAcc = 0;
  private chalkT = -1;
  private chalkCue = { x: 0, y: 0, angle: 0 };
  private rackT = 1;
  private rng = createRng(0x51a7);

  /** 새 게임 / 브레이크 직전 — 삼각대 들어올림 */
  startRackIntro(): void {
    this.rackT = 0;
    this.particles.length = 0;
    this.skids.length = 0;
    this.cushions.length = 0;
    this.tipMarks.length = 0;
    this.chalkT = -1;
  }

  get rackProgress(): number {
    return this.rackT;
  }

  /** 트릭샷 등 랙 연출을 건너뛴다 */
  skipRack(): void {
    this.rackT = 1;
  }

  /** 조준 대기 중 가끔 초크 제스처 */
  maybeStartChalk(cueX: number, cueY: number, angle: number, idle: boolean): void {
    if (!idle || this.chalkT >= 0 || this.rackT < 1) return;
    if (this.rng() > 0.0016) return;
    this.chalkT = 0;
    this.chalkCue = { x: cueX, y: cueY, angle };
  }

  get chalk(): { t: number; x: number; y: number; angle: number } | null {
    if (this.chalkT < 0) return null;
    return { t: this.chalkT, ...this.chalkCue };
  }

  /** 큐 팁이 큐볼에 닿는 순간 */
  cueStrike(x: number, y: number, angle: number, power: number, spin: Spin): void {
    this.chalkT = -1;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const n = 5 + Math.floor(power * 8);
    for (let i = 0; i < n; i++) {
      const spread = (this.rng() - 0.5) * 0.85;
      const spd = 28 + this.rng() * (55 + power * 100);
      const bx = -dx + Math.cos(angle + Math.PI / 2) * spread;
      const by = -dy + Math.sin(angle + Math.PI / 2) * spread;
      const bl = Math.hypot(bx, by) || 1;
      this.particles.push({
        x: x - dx * (BALL_R - 1),
        y: y - dy * (BALL_R - 1),
        vx: (bx / bl) * spd,
        vy: (by / bl) * spd,
        life: 0,
        max: 0.14 + this.rng() * 0.18,
        size: 0.8 + this.rng() * 1.6,
        a: 0.32 + this.rng() * 0.28,
      });
    }
    this.tipMarks.push({
      x,
      y,
      angle,
      side: spin.side,
      top: spin.top,
      life: 1.5,
    });
  }

  cushionHit(x: number, y: number, speed: number, nx = 0, ny = 0): void {
    const power = clamp(speed / 1400, 0.15, 1);
    if (power < 0.32) return;
    let nnx = nx;
    let nny = ny;
    if (nnx === 0 && nny === 0) {
      // 가장 가까운 쿠션 법선 추정
      const dl = x;
      const dr = TABLE_W - x;
      const dt = y;
      const db = TABLE_H - y;
      const m = Math.min(dl, dr, dt, db);
      if (m === dl) {
        nnx = 1;
        nny = 0;
      } else if (m === dr) {
        nnx = -1;
        nny = 0;
      } else if (m === dt) {
        nnx = 0;
        nny = 1;
      } else {
        nnx = 0;
        nny = -1;
      }
    }
    this.cushions.push({ x, y, nx: nnx, ny: nny, life: 0.18 + power * 0.14, power: power * 0.75 });
  }

  update(dt: number, balls: Ball[]): void {
    if (this.rackT < 1) this.rackT = Math.min(1, this.rackT + dt / 0.75);

    if (this.chalkT >= 0) {
      this.chalkT += dt;
      if (this.chalkT > 0.7) this.chalkT = -1;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-dt * 4.5);
      p.vy *= Math.exp(-dt * 4.5);
      p.vy += 28 * dt;
      if (p.life >= p.max) this.particles.splice(i, 1);
    }

    for (let i = this.tipMarks.length - 1; i >= 0; i--) {
      const m = this.tipMarks[i];
      m.life -= dt;
      // 큐볼을 따라가지 않고 맞은 자리에 남겼다가 페이드 (실제로는 공이 움직임)
      if (m.life <= 0) this.tipMarks.splice(i, 1);
    }
    // 팁 자국은 큐볼에 붙어 있어야 하므로 매 프레임 위치 갱신
    const cue = balls.find((b) => b.isCue && b.active);
    if (cue) {
      for (const m of this.tipMarks) {
        m.x = cue.x;
        m.y = cue.y;
      }
    }

    for (let i = this.cushions.length - 1; i >= 0; i--) {
      this.cushions[i].life -= dt;
      if (this.cushions[i].life <= 0) this.cushions.splice(i, 1);
    }

    for (let i = this.skids.length - 1; i >= 0; i--) {
      this.skids[i].life -= dt;
      if (this.skids[i].life <= 0) this.skids.splice(i, 1);
    }

    this.skidAcc += dt;
    if (this.skidAcc >= 1 / 45) {
      this.skidAcc = 0;
      this.sampleSkids(balls);
    }
  }

  private sampleSkids(balls: Ball[]): void {
    if (this.skids.length > 280) this.skids.splice(0, this.skids.length - 220);
    const R = BALL_R;
    for (const b of balls) {
      if (!b.active) continue;
      const ux = b.vx - R * b.wy;
      const uy = b.vy + R * b.wx;
      const us = Math.hypot(ux, uy);
      if (us < PHYSICS.SLIP_EPS * 2.6) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < 70) continue;
      this.skids.push({
        x: b.x,
        y: b.y,
        life: 0.32 + clamp(us / 1100, 0, 0.35),
        w: 1.6 + clamp(us / 900, 0, 2.2),
      });
    }
  }

  drawUnderBalls(ctx: CanvasRenderingContext2D): void {
    // 스키드 자국
    for (const s of this.skids) {
      const a = clamp(s.life / 0.7, 0, 1);
      ctx.fillStyle = `rgba(8, 22, 40, ${0.09 * a})`;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.w * 0.5, s.w * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 쿠션 압축 펄스
    for (const c of this.cushions) {
      const t = clamp(c.life / 0.28, 0, 1);
      const push = (1 - t) * 3.2 * c.power;
      ctx.save();
      ctx.translate(c.x + c.nx * push * 0.3, c.y + c.ny * push * 0.3);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20 + c.power * 12);
      g.addColorStop(0, `rgba(180, 220, 255, ${0.18 * t})`);
      g.addColorStop(0.45, `rgba(20, 60, 100, ${0.12 * t})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16 + push, 10 + push * 0.35, Math.atan2(c.ny, c.nx), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  drawOverBalls(ctx: CanvasRenderingContext2D, rotated: boolean): void {
    // 팁 자국 (큐볼 표면)
    for (const m of this.tipMarks) {
      const fade = clamp(m.life / 1.5, 0, 1);
      const hitAng = m.angle + Math.PI; // 맞은 쪽 = 큐가 온 방향
      const ox = Math.cos(hitAng) * BALL_R * 0.55 + Math.cos(hitAng + Math.PI / 2) * m.side * BALL_R * 0.42;
      const oy = Math.sin(hitAng) * BALL_R * 0.55 + Math.sin(hitAng + Math.PI / 2) * m.side * BALL_R * 0.42;
      // top 스핀은 화면 y 쪽 오프셋 (회전 모드에서는 좌표계가 같음 — 월드 기준)
      const tx = ox - Math.sin(hitAng) * m.top * BALL_R * 0.35;
      const ty = oy + Math.cos(hitAng) * m.top * BALL_R * 0.35;
      ctx.save();
      ctx.globalAlpha = 0.32 * fade;
      ctx.fillStyle = '#4a7eb8';
      ctx.beginPath();
      ctx.arc(m.x + tx, m.y + ty, 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.12 * fade;
      ctx.beginPath();
      ctx.arc(m.x + tx, m.y + ty, 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 분필 가루
    for (const p of this.particles) {
      const u = p.life / p.max;
      const a = p.a * (1 - u) * (1 - u);
      ctx.fillStyle = `rgba(170, 205, 240, ${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.7 + u * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    // 초크 제스처: 팁 근처 가루
    const chalk = this.chalk;
    if (chalk) {
      const t = chalk.t;
      const pulse = t < 0.28 ? t / 0.28 : clamp(1 - (t - 0.28) / 0.42, 0, 1);
      const tipX = chalk.x - Math.cos(chalk.angle) * (BALL_R + 10);
      const tipY = chalk.y - Math.sin(chalk.angle) * (BALL_R + 10);
      ctx.save();
      ctx.globalAlpha = 0.28 * pulse;
      ctx.fillStyle = '#6a9fd4';
      for (let i = 0; i < 4; i++) {
        const a = chalk.angle + Math.PI + (i - 1.5) * 0.3;
        const r = 3 + i + pulse * 2;
        ctx.beginPath();
        ctx.arc(tipX + Math.cos(a) * r * 0.35, tipY + Math.sin(a) * r * 0.35, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    void rotated;
  }

  /** 삼각 랙 실루엣 — progress 0=덮음, 1=사라짐 */
  drawRack(ctx: CanvasRenderingContext2D, footX: number, footY: number): void {
    const p = this.rackT;
    if (p >= 1) return;
    const lift = easeRack(p) * 70;
    const alpha = (1 - smooth(p)) * 0.85;
    const d = BALL_R * 2 + 0.25;
    const dx = (d * Math.sqrt(3)) / 2;
    // 삼각형 꼭짓점 (랙 외곽)
    const tip = { x: footX - BALL_R * 1.15, y: footY };
    const left = { x: footX + 4 * dx + BALL_R * 1.1, y: footY - 2.5 * d - BALL_R * 0.4 };
    const right = { x: footX + 4 * dx + BALL_R * 1.1, y: footY + 2.5 * d + BALL_R * 0.4 };

    ctx.save();
    ctx.translate(0, -lift);
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#2a1a0e';
    ctx.fillStyle = 'rgba(58, 36, 18, 0.55)';
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(left.x, left.y);
    ctx.lineTo(right.x, right.y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 안쪽 홈
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(220, 180, 120, 0.35)';
    ctx.stroke();
    ctx.restore();
  }
}

function easeRack(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function smooth(t: number): number {
  return clamp((t - 0.15) / 0.75, 0, 1);
}

/** 브리지 손 실루엣 (큐 팁 근처) */
export function drawBridgeHand(
  ctx: CanvasRenderingContext2D,
  cueX: number,
  cueY: number,
  angle: number,
  gap: number,
  alpha: number,
): void {
  if (alpha < 0.02) return;
  const tipDist = gap + 18;
  const bx = cueX - Math.cos(angle) * tipDist;
  const by = cueY - Math.sin(angle) * tipDist;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(angle + Math.PI);
  ctx.globalAlpha = 0.12 * alpha;
  ctx.fillStyle = '#c4a07a';
  // 손등
  ctx.beginPath();
  ctx.ellipse(8, 10, 15, 10, -0.25, 0, Math.PI * 2);
  ctx.fill();
  // 엄지·검지로 만든 브리지 고리
  ctx.strokeStyle = '#b89068';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 7.5, 0.4, Math.PI * 1.7);
  ctx.stroke();
  ctx.globalAlpha = 0.07 * alpha;
  ctx.beginPath();
  ctx.ellipse(14, 16, 10, 7, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 천장 램프 원뿔 — 월드 좌표 위에 어두운 홀 + 밝은 원 */
export function drawLampOverlay(
  ctx: CanvasRenderingContext2D,
  skin: 'classic' | 'chart',
): void {
  if (skin !== 'classic') return;
  const cx = LAMP.x;
  const cy = LAMP.y;
  // 주변 암부 (과하면 탁해져서 약하게)
  const vig = ctx.createRadialGradient(cx, cy, TABLE_W * 0.22, cx, cy, TABLE_W * 0.74);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.55, 'rgba(0,4,12,0.04)');
  vig.addColorStop(0.85, 'rgba(0,2,8,0.16)');
  vig.addColorStop(1, 'rgba(0,0,4,0.28)');
  ctx.fillStyle = vig;
  ctx.fillRect(-40, -40, TABLE_W + 80, TABLE_H + 80);

  // 램프 하이라이트 원반
  const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, TABLE_W * 0.36);
  glow.addColorStop(0, 'rgba(255, 236, 200, 0.06)');
  glow.addColorStop(0.45, 'rgba(255, 220, 160, 0.02)');
  glow.addColorStop(1, 'rgba(255, 200, 120, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, TABLE_W, TABLE_H);
}

/** 다이아몬드 뱅크 힌트 — 쿠션 맞을 때 가까운 다이아몬드 강조 */
export function drawDiamondHints(
  ctx: CanvasRenderingContext2D,
  endX: number,
  endY: number,
  alpha: number,
): void {
  if (alpha < 0.05) return;
  const off = 30 + (76 - 30) / 2; // CUSHION + half wood-ish — visual only on rail
  const pts: Array<[number, number]> = [];
  for (let i = 1; i <= 7; i++) {
    if (i === 4) continue;
    const x = (TABLE_W * i) / 8;
    pts.push([x, -off], [x, TABLE_H + off]);
  }
  for (let j = 1; j <= 3; j++) {
    const y = (TABLE_H * j) / 4;
    pts.push([-off, y], [TABLE_W + off, y]);
  }
  let best = pts[0];
  let bd = Infinity;
  for (const p of pts) {
    const d = (p[0] - endX) ** 2 + (p[1] - endY) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  ctx.save();
  ctx.globalAlpha = 0.28 * alpha;
  ctx.strokeStyle = 'rgba(255, 230, 160, 0.75)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 6]);
  ctx.beginPath();
  ctx.moveTo(endX, endY);
  ctx.lineTo(best[0], best[1]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255, 230, 160, 0.7)';
  ctx.beginPath();
  ctx.arc(best[0], best[1], 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function tipMarkFade(life: number): number {
  return lerp(0, 1, clamp(life / 1.5, 0, 1));
}
