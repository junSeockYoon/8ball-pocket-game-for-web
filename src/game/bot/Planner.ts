import { BALL_R, SHOT, TABLE_H, TABLE_W, FOOT_SPOT } from '../constants';
import { clamp, createRng, TAU } from '../math';
import { ballsOfGroup, Group, PlayerIndex, resolveShot, RulesState } from '../Rules';
import { NO_SPIN, speedToPower, type Spin } from '../shot';
import { Pocket, Table } from '../Table';
import { simulateShot } from './Simulator';
import type { BotBall, BotInput, BotPlan, Difficulty } from './types';

const table = new Table();
const R = BALL_R;

interface DifficultyParams {
  /** 시뮬레이션할 기하 후보 수 */
  candidates: number;
  speedMults: number[];
  /** 조준/파워 오차 (표준편차) */
  angleSigma: number;
  speedSigma: number;
  /** 최선이 아닌 샷을 고를 확률 */
  mistake: number;
  /** 볼 인 핸드에서 끝까지 평가할 위치 수 / 후보 풀 크기 */
  spots: number;
  spotPool: number;
  /** 샷 이후의 큐볼 위치(포지션 플레이)와 수비를 고려하는 정도 */
  positional: number;
  /** 포지션 플레이용으로 재평가할 타점(top) 후보와 대상 샷 수 */
  spinTops: number[];
  spinTopShots: number;
  budgetMs: number;
}

const DIFFICULTY: Record<Difficulty, DifficultyParams> = {
  easy: {
    candidates: 5,
    speedMults: [1.2, 1.7],
    angleSigma: 0.03,
    speedSigma: 0.15,
    mistake: 0.25,
    spots: 1,
    spotPool: 5,
    positional: 0,
    spinTops: [],
    spinTopShots: 0,
    budgetMs: 800,
  },
  normal: {
    candidates: 12,
    speedMults: [1.0, 1.3, 1.8],
    angleSigma: 0.011,
    speedSigma: 0.06,
    mistake: 0.06,
    spots: 2,
    spotPool: 3,
    positional: 0.6,
    spinTops: [-0.45, 0.45],
    spinTopShots: 2,
    budgetMs: 1800,
  },
  hard: {
    candidates: 22,
    speedMults: [0.95, 1.2, 1.55, 2.0],
    angleSigma: 0.0025,
    speedSigma: 0.02,
    mistake: 0,
    spots: 3,
    spotPool: 1,
    positional: 1,
    spinTops: [-0.6, 0.6, -0.3, 0.3],
    spinTopShots: 3,
    budgetMs: 3200,
  },
};

interface Ctx {
  rules: RulesState;
  me: PlayerIndex;
  rng: () => number;
  d: DifficultyParams;
  evaluated: number;
}

interface Choice {
  angle: number;
  speed: number;
  spin: Spin;
  score: number;
}

// ------------------------------------------------------------------ geometry
function distPointSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const l2 = abx * abx + aby * aby;
  let t = l2 > 0 ? ((px - ax) * abx + (py - ay) * aby) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function lineBlocked(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  balls: readonly BotBall[],
  excludeId: number,
  minDist: number,
): boolean {
  for (const b of balls) {
    if (b.id === excludeId) continue;
    if (distPointSeg(b.x, b.y, ax, ay, bx, by) < minDist) return true;
  }
  return false;
}

function pocketOutward(p: Pocket): { x: number; y: number } {
  const sy = p.y < TABLE_H / 2 ? -1 : 1;
  if (p.kind === 'side') return { x: 0, y: sy };
  const sx = p.x < TABLE_W / 2 ? -1 : 1;
  return { x: sx * Math.SQRT1_2, y: sy * Math.SQRT1_2 };
}

interface Cand {
  angle: number;
  dCue: number;
  dObj: number;
  cosCut: number;
  quality: number;
  targetId: number;
}

/** "고스트 볼" 방식으로 가능한 포켓 샷들을 기하학적으로 찾는다 */
function geometricShots(
  cue: { x: number; y: number },
  objects: readonly BotBall[],
  targets: readonly number[],
): Cand[] {
  const out: Cand[] = [];
  const minClear = 2 * R - 0.8;

  for (const id of targets) {
    const t = objects.find((b) => b.id === id);
    if (!t) continue;

    for (const p of table.pockets) {
      let dx = p.x - t.x;
      let dy = p.y - t.y;
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;

      const outward = pocketOutward(p);
      const mouth = dx * outward.x + dy * outward.y;
      if (mouth < 0.3) continue;

      const hit = table.raycastCircle(t.x, t.y, dx, dy, R);
      if (!hit || hit.kind !== 'pocket' || hit.pocketIndex !== p.index) continue;
      const dObj = hit.t;
      if (lineBlocked(t.x, t.y, t.x + dx * dObj, t.y + dy * dObj, objects, id, minClear)) continue;

      const gx = t.x - dx * 2 * R;
      const gy = t.y - dy * 2 * R;
      if (gx < R - 1 || gx > TABLE_W - R + 1 || gy < R - 1 || gy > TABLE_H - R + 1) continue;

      const cx = gx - cue.x;
      const cy = gy - cue.y;
      const dCue = Math.hypot(cx, cy);
      if (dCue < 2) continue;
      const ax = cx / dCue;
      const ay = cy / dCue;
      const cosCut = ax * dx + ay * dy;
      if (cosCut < 0.22) continue;

      if (lineBlocked(cue.x, cue.y, gx, gy, objects, id, minClear)) continue;
      const wall = table.raycastCircle(cue.x, cue.y, ax, ay, R);
      if (wall && wall.t < dCue - 1) continue;

      out.push({
        angle: Math.atan2(ay, ax),
        dCue,
        dObj,
        cosCut,
        quality: (cosCut * (0.5 + 0.5 * mouth)) / (1 + (dCue + dObj) / 900),
        targetId: id,
      });
    }
  }
  return out;
}

function legalTargets(group: Group | null, ids: readonly number[]): number[] {
  if (group === null) return ids.filter((id) => id !== 8);
  const mine = ballsOfGroup(group).filter((id) => ids.includes(id));
  if (mine.length > 0) return mine;
  return ids.includes(8) ? [8] : [];
}

/** 포켓에 넣기 위해 필요한 큐볼 초기 속도 추정 (감속 a 가정) */
function estimateSpeed(c: Cand): number {
  const a = 300;
  const vObj = Math.sqrt(2 * a * c.dObj) + 45;
  const vImpact = vObj / Math.max(0.35, 0.97 * c.cosCut);
  return Math.sqrt(vImpact * vImpact + 2 * a * c.dCue);
}

// ---------------------------------------------------------------- evaluation
function evaluate(
  ctx: Ctx,
  all: readonly BotBall[],
  ids: readonly number[],
  angle: number,
  speed: number,
  spin: Spin = NO_SPIN,
): number {
  ctx.evaluated++;
  const sim = simulateShot(table, all, angle, speed, spin);
  const ev = resolveShot(ctx.rules, sim.report, ids);

  if (ev.winner !== null) return ev.winner === ctx.me ? 100000 : -100000;

  let s = 0;
  if (ev.foul) s -= ev.scratch ? 900 : 650;

  const own = ev.pocketedOwn.length;
  const opp = ev.pocketedOpp.length;
  const openAny =
    ctx.rules.groups[ctx.me] === null && !ev.foul ? sim.report.pocketed.filter((id) => id !== 0 && id !== 8).length : 0;
  s += (own + (ctx.rules.isBreak ? openAny : 0)) * 420;
  s -= opp * 260;
  if (ev.keepTurn) s += 260;

  const cue = sim.balls.find((b) => b.id === 0);
  if (cue && ctx.d.positional > 0 && !ev.foul) {
    const objs = sim.balls.filter((b) => b.id !== 0);
    const objIds = objs.map((b) => b.id);
    if (ev.keepTurn) {
      const targets = legalTargets(ev.state.groups[ctx.me], objIds);
      const geo = geometricShots(cue, objs, targets);
      let best = 0;
      for (const g of geo) if (g.quality > best) best = g.quality;
      s += (Math.min(geo.length, 5) * 30 + best * 260) * ctx.d.positional;
    } else {
      // 수비: 상대가 쉬운 샷을 갖지 못하도록
      const oppIdx = (1 - ctx.me) as PlayerIndex;
      const targets = legalTargets(ev.state.groups[oppIdx], objIds);
      const geo = geometricShots(cue, objs, targets);
      let best = 0;
      for (const g of geo) if (g.quality > best) best = g.quality;
      s -= (best * 220 + Math.min(geo.length, 5) * 20) * ctx.d.positional;
    }
  }
  return s;
}

// -------------------------------------------------------------------- search
function bestShot(
  ctx: Ctx,
  cue: BotBall,
  objects: readonly BotBall[],
  deadline: number,
): Choice | null {
  const all = [cue, ...objects];
  const ids = objects.map((b) => b.id);
  const targets = legalTargets(ctx.rules.groups[ctx.me], ids);
  if (targets.length === 0) return null;

  const geo = geometricShots(cue, objects, targets)
    .sort((a, b) => b.quality - a.quality)
    .slice(0, ctx.d.candidates);

  const shots: Array<{ angle: number; speed: number }> = [];
  for (const g of geo) {
    const v0 = estimateSpeed(g);
    for (const m of ctx.d.speedMults) {
      shots.push({ angle: g.angle, speed: clamp(v0 * m + 40, SHOT.MIN_SPEED + 40, SHOT.MAX_SPEED) });
    }
  }

  // 포켓 샷이 없거나 적을 때를 위한 안전한 직접 타격 (파울 방지)
  const nearest = targets
    .map((id) => objects.find((b) => b.id === id)!)
    .sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))
    .slice(0, 3);
  const fallback: Array<{ angle: number; speed: number }> = [];
  for (const t of nearest) {
    const base = Math.atan2(t.y - cue.y, t.x - cue.x);
    for (const off of [0, -0.16, 0.16]) {
      for (const sp of [520, 1150]) fallback.push({ angle: base + off, speed: sp });
    }
  }
  const queue = shots.length >= 3 ? [...shots, ...fallback] : [...fallback, ...shots];

  const scored: Choice[] = [];
  for (const s of queue) {
    if (scored.length > 0 && performance.now() > deadline) break;
    scored.push({
      angle: s.angle,
      speed: s.speed,
      spin: NO_SPIN,
      score: evaluate(ctx, all, ids, s.angle, s.speed),
    });
  }
  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);

  // 상위 샷들은 팔로우/드로우를 달리해 큐볼 위치(포지션)를 개선할 수 있는지 재평가
  const top = scored.slice(0, ctx.d.spinTopShots);
  for (const base of top) {
    for (const t of ctx.d.spinTops) {
      if (performance.now() > deadline) break;
      const spin = { side: 0, top: t };
      const score = evaluate(ctx, all, ids, base.angle, base.speed, spin);
      if (score > scored[0].score + 1) scored.unshift({ ...base, spin, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  if (scored.length > 1 && ctx.rng() < ctx.d.mistake) {
    return scored[Math.min(scored.length - 1, 1 + Math.floor(ctx.rng() * 2))];
  }
  return scored[0];
}

function candidateSpots(objects: readonly BotBall[]): Array<{ x: number; y: number }> {
  const spots: Array<{ x: number; y: number }> = [];
  for (let x = 40; x <= TABLE_W - 40; x += 60) {
    for (let y = 40; y <= TABLE_H - 40; y += 55) {
      if (!table.isFreeCircle(x, y, R + 2)) continue;
      if (objects.some((b) => Math.hypot(b.x - x, b.y - y) < 2 * R + 4)) continue;
      spots.push({ x, y });
    }
  }
  return spots;
}

function gauss(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * u2);
}

function finalize(
  ctx: Ctx,
  choice: Choice,
  placement: { x: number; y: number } | null,
  evaluated: number,
): BotPlan {
  const angle = choice.angle + gauss(ctx.rng) * ctx.d.angleSigma;
  const speed = clamp(
    choice.speed * (1 + gauss(ctx.rng) * ctx.d.speedSigma),
    SHOT.MIN_SPEED,
    SHOT.MAX_SPEED,
  );
  return {
    angle,
    speed,
    power: speedToPower(speed),
    spin: choice.spin,
    placement,
    score: choice.score,
    evaluated,
  };
}

function planBreak(ctx: Ctx, cue: BotBall, objects: readonly BotBall[]): BotPlan {
  const apex = objects.reduce((m, b) => (b.x < m.x ? b : m), objects[0]);
  const base = apex ? Math.atan2(apex.y - cue.y, apex.x - cue.x) : 0;
  const all = [cue, ...objects];
  const ids = objects.map((b) => b.id);

  const variants: Array<{ angle: number; speed: number }> = [];
  if (ctx.d.positional === 0) {
    variants.push({ angle: base, speed: SHOT.MAX_SPEED * 0.82 });
  } else {
    for (const off of [-0.012, 0, 0.012]) {
      for (const sp of [SHOT.MAX_SPEED * 0.93, SHOT.MAX_SPEED]) {
        variants.push({ angle: base + off, speed: sp });
      }
    }
  }
  let best: Choice = { angle: base, speed: SHOT.MAX_SPEED * 0.9, spin: NO_SPIN, score: -Infinity };
  for (const v of variants) {
    const score = evaluate(ctx, all, ids, v.angle, v.speed);
    if (score > best.score) best = { ...v, spin: NO_SPIN, score };
  }
  return finalize(ctx, best, null, ctx.evaluated);
}

function fallbackPlan(ctx: Ctx, from: { x: number; y: number }, objects: readonly BotBall[]): BotPlan {
  const t = objects[0] ?? { x: FOOT_SPOT.x, y: FOOT_SPOT.y };
  const angle = Math.atan2(t.y - from.y, t.x - from.x);
  return finalize(ctx, { angle, speed: 700, spin: NO_SPIN, score: -Infinity }, null, ctx.evaluated);
}

/**
 * 봇의 한 수를 계산한다. (순수 함수 — Web Worker 에서 실행)
 *
 * 1) 고스트볼 기하로 가능한 포켓 샷 후보를 만들고
 * 2) 후보마다 파워를 달리해 실제 물리 엔진으로 끝까지 시뮬레이션한 뒤
 * 3) 룰 판정(파울/승패/턴 유지)과 큐볼 위치를 점수화해 가장 좋은 샷을 고른다.
 * 4) 난이도에 따라 조준/파워 오차와 실수 확률을 적용한다.
 */
export function planShot(input: BotInput): BotPlan {
  const d = DIFFICULTY[input.difficulty];
  const rng = createRng(input.seed);
  const ctx: Ctx = {
    rules: { ...input.rules, currentPlayer: input.me },
    me: input.me,
    rng,
    d,
    evaluated: 0,
  };
  const start = performance.now();
  const deadline = start + (input.timeBudgetMs ?? d.budgetMs);

  const objects = input.balls.filter((b) => b.id !== 0);
  const cue = input.balls.find((b) => b.id === 0) ?? null;

  if (input.rules.isBreak && cue) return planBreak(ctx, cue, objects);

  // ---- 볼 인 핸드: 큐볼을 놓을 최적 위치를 먼저 고른다
  if (input.ballInHand || !cue) {
    const ids = objects.map((b) => b.id);
    const targets = legalTargets(ctx.rules.groups[ctx.me], ids);
    const spots = candidateSpots(objects)
      .map((s) => {
        const geo = geometricShots(s, objects, targets);
        let best = 0;
        for (const g of geo) if (g.quality > best) best = g.quality;
        return { s, value: best + Math.min(geo.length, 5) * 0.06 + rng() * 0.02 };
      })
      .sort((a, b) => b.value - a.value);

    const pool = spots.slice(0, Math.max(d.spots, d.spotPool));
    const chosen: Array<{ x: number; y: number }> = [];
    if (d.spotPool > 1) {
      // 쉬움: 상위 후보 중 무작위 하나
      const pick = pool[Math.floor(rng() * Math.min(d.spotPool, pool.length))];
      if (pick) chosen.push(pick.s);
    } else {
      for (let i = 0; i < Math.min(d.spots, pool.length); i++) chosen.push(pool[i].s);
    }
    if (chosen.length === 0) chosen.push({ x: TABLE_W * 0.3, y: TABLE_H / 2 });

    let best: { choice: Choice; spot: { x: number; y: number } } | null = null;
    for (let i = 0; i < chosen.length; i++) {
      const spot = chosen[i];
      const remaining = Math.max(60, (deadline - performance.now()) / (chosen.length - i));
      const choice = bestShot(ctx, { id: 0, x: spot.x, y: spot.y }, objects, performance.now() + remaining);
      if (choice && (!best || choice.score > best.choice.score)) best = { choice, spot };
    }
    if (best) return finalize(ctx, best.choice, best.spot, ctx.evaluated);
    const spot = chosen[0];
    const plan = fallbackPlan(ctx, spot, objects);
    plan.placement = spot;
    return plan;
  }

  const choice = bestShot(ctx, cue, objects, deadline);
  if (choice) return finalize(ctx, choice, null, ctx.evaluated);
  return fallbackPlan(ctx, cue, objects);
}
