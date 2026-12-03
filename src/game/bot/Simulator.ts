import { Ball } from '../Ball';
import { FIXED_DT } from '../constants';
import { PhysicsEngine } from '../PhysicsEngine';
import { applyShotSpin, NO_SPIN, type Spin } from '../shot';
import { ShotRecorder } from '../ShotRecorder';
import type { Table } from '../Table';
import type { ShotReport } from '../types';
import type { BotBall } from './types';

export interface SimResult {
  report: ShotReport;
  /** 샷이 끝난 뒤 테이블에 남은 공들 */
  balls: BotBall[];
  /** 시뮬레이션한 시간(초) */
  seconds: number;
}

/**
 * 화면 없이 한 번의 샷을 끝까지 시뮬레이션한다.
 * 실제 게임과 같은 PhysicsEngine / FIXED_DT / ShotRecorder 를 쓰므로 결과가 일치한다.
 */
export function simulateShot(
  table: Table,
  balls: readonly BotBall[],
  angle: number,
  speed: number,
  spin: Spin = NO_SPIN,
  maxSeconds = 14,
): SimResult {
  const bs: Ball[] = balls.map((b) => {
    const ball = new Ball(b.id, b.x, b.y, () => 0.5);
    ball.trackRoll = false;
    return ball;
  });
  const cue = bs.find((b) => b.id === 0);
  const recorder = new ShotRecorder();
  const physics = new PhysicsEngine(table, bs, recorder.events);

  if (cue) applyShotSpin(cue, angle, speed, spin);

  const maxSteps = Math.ceil(maxSeconds / FIXED_DT);
  let steps = 0;
  while (steps < maxSteps) {
    physics.step(FIXED_DT);
    steps++;
    if (!physics.isMoving()) break;
  }

  return {
    report: recorder.report,
    balls: bs.filter((b) => b.active).map((b) => ({ id: b.id, x: b.x, y: b.y })),
    seconds: steps * FIXED_DT,
  };
}
