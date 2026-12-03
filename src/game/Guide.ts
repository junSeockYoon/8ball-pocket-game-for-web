import { Ball } from './Ball';
import { BALL_R } from './constants';
import { clamp } from './math';
import { Table } from './Table';

export interface GuideResult {
  /** 큐볼 중심 */
  startX: number;
  startY: number;
  /** 점선이 끝나는 지점 (고스트볼 중심 / 쿠션 접점의 공 중심) */
  endX: number;
  endY: number;
  hit: 'ball' | 'cushion' | 'pocket' | 'none';
  target: Ball | null;
  /** 목적구가 튕겨 나갈 방향선(단위벡터 * 길이) */
  targetLineX: number;
  targetLineY: number;
  /** 큐볼이 충돌 후 꺾여 나갈 방향선 */
  cueLineX: number;
  cueLineY: number;
  /** 쿠션에 맞을 때 반사 방향(단위벡터) */
  bounceX: number;
  bounceY: number;
}

const TARGET_LINE_LEN = 150;
const CUE_LINE_LEN = 110;

/**
 * 큐볼에서 `angle` 방향으로 쏘았을 때의 예측.
 * 가장 먼저 만나는 대상이 공이면 고스트볼 + 목적구 방향선, 쿠션이면 반사 방향을 돌려준다.
 */
export function computeGuide(
  table: Table,
  balls: Ball[],
  cue: Ball,
  angle: number,
): GuideResult {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const res: GuideResult = {
    startX: cue.x,
    startY: cue.y,
    endX: cue.x,
    endY: cue.y,
    hit: 'none',
    target: null,
    targetLineX: 0,
    targetLineY: 0,
    cueLineX: 0,
    cueLineY: 0,
    bounceX: 0,
    bounceY: 0,
  };

  const wall = table.raycastCircle(cue.x, cue.y, dx, dy, BALL_R);
  const wallT = wall ? wall.t : 4000;

  let ballT = Infinity;
  let target: Ball | null = null;
  const minD = BALL_R * 2;
  for (const b of balls) {
    if (b === cue || !b.active) continue;
    const ox = cue.x - b.x;
    const oy = cue.y - b.y;
    const bb = ox * dx + oy * dy;
    const cc = ox * ox + oy * oy - minD * minD;
    if (cc < 0) continue;
    const disc = bb * bb - cc;
    if (disc < 0) continue;
    const t = -bb - Math.sqrt(disc);
    if (t < 0 || t >= ballT) continue;
    ballT = t;
    target = b;
  }

  if (target && ballT <= wallT) {
    const gx = cue.x + dx * ballT;
    const gy = cue.y + dy * ballT;
    res.hit = 'ball';
    res.target = target;
    res.endX = gx;
    res.endY = gy;

    let nx = target.x - gx;
    let ny = target.y - gy;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    // 입사 속도의 법선 성분(목적구가 가져가는 몫)과 접선 성분(큐볼이 남기는 몫)
    const along = clamp(dx * nx + dy * ny, 0, 1);
    res.targetLineX = nx * TARGET_LINE_LEN * (0.35 + 0.65 * along);
    res.targetLineY = ny * TARGET_LINE_LEN * (0.35 + 0.65 * along);

    const tx = dx - (dx * nx + dy * ny) * nx;
    const ty = dy - (dx * nx + dy * ny) * ny;
    const tl = Math.hypot(tx, ty);
    if (tl > 1e-3) {
      res.cueLineX = (tx / tl) * CUE_LINE_LEN * tl;
      res.cueLineY = (ty / tl) * CUE_LINE_LEN * tl;
    }
  } else if (wall) {
    res.endX = cue.x + dx * wall.t;
    res.endY = cue.y + dy * wall.t;
    res.hit = wall.kind === 'pocket' ? 'pocket' : 'cushion';
    const dot = dx * wall.nx + dy * wall.ny;
    res.bounceX = dx - 2 * dot * wall.nx;
    res.bounceY = dy - 2 * dot * wall.ny;
  } else {
    res.endX = cue.x + dx * 1500;
    res.endY = cue.y + dy * 1500;
  }
  return res;
}
