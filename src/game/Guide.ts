import { Ball } from './Ball';
import { BALL_R, PHYSICS, SPIN } from './constants';
import { clamp } from './math';
import { deflectCushion } from './PhysicsEngine';
import type { Spin } from './shot';
import { Table } from './Table';

export interface GuidePoint {
  x: number;
  y: number;
}

export interface GuideResult {
  /** 큐볼 중심 */
  startX: number;
  startY: number;
  /** 점선이 끝나는 지점 (고스트볼 중심 / 쿠션 접점의 공 중심) */
  endX: number;
  endY: number;
  /** 큐볼이 지나갈 점들 (사이드 스핀이면 휘어 있다) */
  path: GuidePoint[];
  hit: 'ball' | 'cushion' | 'pocket' | 'none';
  target: Ball | null;
  /** 목적구가 튕겨 나갈 방향선(단위벡터 * 길이) */
  targetLineX: number;
  targetLineY: number;
  /** 큐볼이 충돌 후 꺾여 나갈 방향선 */
  cueLineX: number;
  cueLineY: number;
  /** 쿠션에 맞은 뒤 이어지는 궤적 */
  bouncePath: GuidePoint[];
}

const TARGET_LINE_LEN = 150;
const CUE_LINE_LEN = 110;
const BOUNCE_LEN = 150;
const STEP = 12;

/**
 * 큐볼에서 `angle` 방향으로 쏘았을 때의 예측.
 * side 스핀이 있으면 실제 물리와 같은 비율로 휘는 궤도를 따라가고,
 * 쿠션 반사각에도 그 스핀을 반영한다.
 */
export function computeGuide(
  table: Table,
  balls: Ball[],
  cue: Ball,
  angle: number,
  spin: Spin = { side: 0, top: 0 },
  speed = 900,
): GuideResult {
  const res: GuideResult = {
    startX: cue.x,
    startY: cue.y,
    endX: cue.x,
    endY: cue.y,
    path: [{ x: cue.x, y: cue.y }],
    hit: 'none',
    target: null,
    targetLineX: 0,
    targetLineY: 0,
    cueLineX: 0,
    cueLineY: 0,
    bouncePath: [],
  };

  const curved = Math.abs(spin.side) >= 0.03;
  if (!curved) {
    traceStraight(table, balls, cue, angle, res);
    return res;
  }

  const v = Math.max(speed, 200);
  let vx = Math.cos(angle) * v;
  let vy = Math.sin(angle) * v;
  let wz = (-clamp(spin.side, -1, 1) * SPIN.SIDE * v) / BALL_R;
  let x = cue.x;
  let y = cue.y;

  for (let n = 0; n < 160; n++) {
    const sp = Math.hypot(vx, vy);
    if (sp <= PHYSICS.STOP_SPEED) break;

    const dt = STEP / sp;
    const turned = turn(vx, vy, wz, dt);
    vx = turned.vx;
    vy = turned.vy;
    wz = turned.wz;
    const ns = sp - (PHYSICS.ROLL_DECEL + PHYSICS.ROLL_DAMPING * sp) * dt;
    if (ns <= PHYSICS.STOP_SPEED) break;
    vx *= ns / sp;
    vy *= ns / sp;

    const dirx = vx / ns;
    const diry = vy / ns;
    const hit = firstHit(table, balls, cue, x, y, dirx, diry, STEP);
    if (hit) {
      finishHit(table, res, hit, x, y, vx, vy, wz, ns);
      return res;
    }
    x += dirx * STEP;
    y += diry * STEP;
    res.path.push({ x, y });
  }

  res.endX = x;
  res.endY = y;
  return res;
}

function turn(
  vx: number,
  vy: number,
  wz: number,
  dt: number,
): { vx: number; vy: number; wz: number } {
  const dth = -PHYSICS.SWERVE * wz * dt;
  const c = Math.cos(dth);
  const s = Math.sin(dth);
  const decay = PHYSICS.SPIN_DECAY * dt;
  const nextWz = Math.abs(wz) <= decay ? 0 : wz - Math.sign(wz) * decay;
  return { vx: c * vx - s * vy, vy: s * vx + c * vy, wz: nextWz };
}

interface Hit {
  t: number;
  nx: number;
  ny: number;
  kind: 'ball' | 'cushion' | 'pocket';
  target: Ball | null;
}

function firstHit(
  table: Table,
  balls: Ball[],
  cue: Ball,
  x: number,
  y: number,
  dx: number,
  dy: number,
  maxT: number,
): Hit | null {
  const wall = table.raycastCircle(x, y, dx, dy, BALL_R, maxT);
  let best: Hit | null = wall
    ? {
        t: wall.t,
        nx: wall.nx,
        ny: wall.ny,
        kind: wall.kind === 'pocket' ? 'pocket' : 'cushion',
        target: null,
      }
    : null;

  const minD = BALL_R * 2;
  for (const b of balls) {
    if (b === cue || !b.active) continue;
    const ox = x - b.x;
    const oy = y - b.y;
    const bb = ox * dx + oy * dy;
    const cc = ox * ox + oy * oy - minD * minD;
    if (cc < 0) continue;
    const disc = bb * bb - cc;
    if (disc < 0) continue;
    const t = -bb - Math.sqrt(disc);
    if (t < 0 || t > maxT) continue;
    if (best && t >= best.t) continue;
    const gx = x + dx * t;
    const gy = y + dy * t;
    let nx = b.x - gx;
    let ny = b.y - gy;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    best = { t, nx, ny, kind: 'ball', target: b };
  }
  return best;
}

function finishHit(
  table: Table,
  res: GuideResult,
  hit: Hit,
  x: number,
  y: number,
  vx: number,
  vy: number,
  wz: number,
  speed: number,
): void {
  const endX = x + (vx / speed) * hit.t;
  const endY = y + (vy / speed) * hit.t;
  res.endX = endX;
  res.endY = endY;
  res.path.push({ x: endX, y: endY });
  res.hit = hit.kind;

  if (hit.kind === 'ball' && hit.target) {
    res.target = hit.target;
    const dx = vx / speed;
    const dy = vy / speed;
    const along = clamp(dx * hit.nx + dy * hit.ny, 0, 1);
    res.targetLineX = hit.nx * TARGET_LINE_LEN * (0.35 + 0.65 * along);
    res.targetLineY = hit.ny * TARGET_LINE_LEN * (0.35 + 0.65 * along);
    const tx = dx - along * hit.nx;
    const ty = dy - along * hit.ny;
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-3) {
      res.cueLineX = (tx / tl) * CUE_LINE_LEN * tl;
      res.cueLineY = (ty / tl) * CUE_LINE_LEN * tl;
    }
    return;
  }

  if (hit.kind !== 'cushion') return;

  const vn = vx * hit.nx + vy * hit.ny;
  const impact = Math.max(0, -vn);
  const e = Math.max(
    PHYSICS.RAIL_RESTITUTION_MIN,
    PHYSICS.RAIL_RESTITUTION_BASE - impact / PHYSICS.RAIL_RESTITUTION_SPEED_FALLOFF,
  );
  const def = deflectCushion(vx, vy, wz, hit.nx, hit.ny, e);
  res.bouncePath = traceFree(table, endX, endY, def.vx, def.vy, def.wz, BOUNCE_LEN);
}

/** 충돌 검사 없이(단, 테이블 밖으로 나가기 직전까지) 짧은 궤적을 잇는다 */
function traceFree(
  table: Table,
  x: number,
  y: number,
  vx: number,
  vy: number,
  wz: number,
  maxDist: number,
): GuidePoint[] {
  const path: GuidePoint[] = [{ x, y }];
  let travelled = 0;
  while (travelled < maxDist) {
    const sp = Math.hypot(vx, vy);
    if (sp <= PHYSICS.STOP_SPEED) break;
    const dist = Math.min(STEP, maxDist - travelled);
    const dt = dist / sp;
    const turned = turn(vx, vy, wz, dt);
    vx = turned.vx;
    vy = turned.vy;
    wz = turned.wz;
    const ns = Math.max(PHYSICS.STOP_SPEED, sp - PHYSICS.ROLL_DECEL * dt);
    const dirx = vx / sp;
    const diry = vy / sp;
    // 막 튕겨 나온 지점은 쿠션에 붙어 있으므로, 같은 면을 다시 맞았다고 보지 않는다
    const wall = table.raycastCircle(x + dirx * 2, y + diry * 2, dirx, diry, BALL_R, dist);
    const step = wall ? Math.min(dist, wall.t + 2) : dist;
    x += dirx * step;
    y += diry * step;
    path.push({ x, y });
    if (wall) break;
    vx *= ns / sp;
    vy *= ns / sp;
    travelled += step;
  }
  return path;
}

function traceStraight(
  table: Table,
  balls: Ball[],
  cue: Ball,
  angle: number,
  res: GuideResult,
): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const hit = firstHit(table, balls, cue, cue.x, cue.y, dx, dy, 4000);
  if (!hit) {
    res.endX = cue.x + dx * 1500;
    res.endY = cue.y + dy * 1500;
    res.path.push({ x: res.endX, y: res.endY });
    return;
  }
  finishHit(table, res, hit, cue.x, cue.y, dx * 900, dy * 900, 0, 900);
}
