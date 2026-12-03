import { describe, expect, it } from 'vitest';
import { FOOT_SPOT, HEAD_SPOT } from '../constants';
import { createRng } from '../math';
import { createBalls } from '../Rack';
import { initialRules, resolveShot, RulesState } from '../Rules';
import { Table } from '../Table';
import { planShot } from './Planner';
import { simulateShot } from './Simulator';
import type { BotBall, Difficulty } from './types';

const table = new Table();

interface GameLog {
  turns: number;
  winner: number | null;
  fouls: number;
  pocketed: number;
  planMs: number[];
  simMs: number;
}

function playGame(d0: Difficulty, d1: Difficulty, seed: number, maxTurns = 120): GameLog {
  const rand = createRng(seed);
  let balls: BotBall[] = createBalls(rand).map((b) => ({ id: b.id, x: b.x, y: b.y }));
  let rules: RulesState = initialRules();
  const log: GameLog = { turns: 0, winner: null, fouls: 0, pocketed: 0, planMs: [], simMs: 0 };

  for (; log.turns < maxTurns; log.turns++) {
    const me = rules.currentPlayer;
    const t0 = performance.now();
    const plan = planShot({
      balls,
      ballInHand: rules.ballInHand,
      rules,
      me,
      difficulty: me === 0 ? d0 : d1,
      seed: Math.floor(rand() * 1e9),
    });
    log.planMs.push(performance.now() - t0);

    let start = balls.filter((b) => b.id !== 0);
    const cueOld = balls.find((b) => b.id === 0);
    const cuePos = plan.placement ?? cueOld ?? { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
    start = [{ id: 0, x: cuePos.x, y: cuePos.y }, ...start];

    const ids = start.filter((b) => b.id !== 0).map((b) => b.id);
    const s0 = performance.now();
    const sim = simulateShot(table, start, plan.angle, plan.speed);
    log.simMs += performance.now() - s0;
    const ev = resolveShot(rules, sim.report, ids);
    log.pocketed += sim.report.pocketed.filter((id) => id !== 0).length;
    if (ev.foul) log.fouls++;

    balls = sim.balls;
    if (ev.respot8) balls.push({ id: 8, x: FOOT_SPOT.x, y: FOOT_SPOT.y });
    rules = ev.state;
    if (ev.winner !== null) {
      log.winner = ev.winner;
      break;
    }
    if (!balls.some((b) => b.id === 0)) balls.unshift({ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y });
  }
  return log;
}

describe('bot', () => {
  it('볼 인 핸드 / 브레이크 / 8번 공까지 풀게임을 끝낸다 (hard vs hard)', () => {
    let finished = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const g = playGame('hard', 'hard', seed);
      if (g.winner !== null) finished++;
      // 한 수 계산은 항상 예산(3.2초) 근처 안에서 끝나야 한다
      expect(Math.max(...g.planMs)).toBeLessThan(6000);
    }
    expect(finished).toBeGreaterThanOrEqual(2);
  }, 300_000);

  it('난이도: hard 가 easy 보다 잘 넣는다', () => {
    let hard = 0;
    let easy = 0;
    for (let seed = 11; seed <= 16; seed++) {
      hard += playGame('hard', 'hard', seed, 14).pocketed;
      easy += playGame('easy', 'easy', seed, 14).pocketed;
    }
    expect(hard).toBeGreaterThan(easy);
  }, 300_000);

  it('한 수 계산이 제한 시간 안에 끝난다', () => {
    const balls: BotBall[] = createBalls(createRng(5)).map((b) => ({ id: b.id, x: b.x, y: b.y }));
    const t0 = performance.now();
    const plan = planShot({
      balls,
      ballInHand: false,
      rules: { ...initialRules(), isBreak: false },
      me: 1,
      difficulty: 'hard',
      seed: 1,
    });
    expect(performance.now() - t0).toBeLessThan(6000);
    expect(plan.power).toBeGreaterThan(0);
  });
});
