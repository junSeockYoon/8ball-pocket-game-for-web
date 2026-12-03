import { SHOT } from './constants';
import { clamp } from './math';

/** 파워(0..1) ↔ 큐볼 초기 속도(u/s) 변환. 사람/봇/시뮬레이터가 공유한다. */
export function powerToSpeed(power: number): number {
  const p = Math.pow(clamp(power, 0, 1), SHOT.POWER_EXPONENT);
  return SHOT.MIN_SPEED + (SHOT.MAX_SPEED - SHOT.MIN_SPEED) * p;
}

export function speedToPower(speed: number): number {
  const t = clamp((speed - SHOT.MIN_SPEED) / (SHOT.MAX_SPEED - SHOT.MIN_SPEED), 0, 1);
  return Math.pow(t, 1 / SHOT.POWER_EXPONENT);
}
