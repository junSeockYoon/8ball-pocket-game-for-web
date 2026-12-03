import type { Ball } from './Ball';
import { BALL_R, SHOT, SPIN } from './constants';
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

/**
 * 큐볼의 타점. 큐볼을 정면에서 본 단위 원 위의 좌표.
 * side: -1(왼쪽) .. +1(오른쪽), top: -1(아래, 드로우) .. +1(위, 팔로우).
 */
export interface Spin {
  side: number;
  top: number;
}

export const NO_SPIN: Spin = { side: 0, top: 0 };

/** 타점을 단위 원 안으로 제한 */
export function clampSpin(side: number, top: number): Spin {
  const len = Math.hypot(side, top);
  if (len > 1) return { side: side / len, top: top / len };
  return { side, top };
}

/**
 * 큐볼에 초기 속도와 스핀을 준다. 사람 / 봇 / 시뮬레이터가 공유한다.
 * top = 0 이면 미끄럼 없이 구르는 상태로 출발한다.
 */
export function applyShotSpin(cue: Ball, angle: number, speed: number, spin: Spin): void {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  cue.vx = dx * speed;
  cue.vy = dy * speed;

  const { side, top } = clampSpin(spin.side, spin.top);
  const k = top >= 0 ? 1 + SPIN.FOLLOW * top : 1 + SPIN.DRAW * top;
  const w = (k * speed) / BALL_R;
  cue.wx = -dy * w;
  cue.wy = dx * w;
  // 오른쪽 타점(+side) → 위에서 볼 때 시계 방향 (z 가 화면 쪽이므로 음수)
  cue.wz = (-side * SPIN.SIDE * speed) / BALL_R;
}
