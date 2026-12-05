import type { BallPos } from '../net/protocol';
import type { Spin } from './shot';

/** 리플레이용 한 샷 입력 + 타격 직전 테이블 */
export interface ReplayShot {
  balls: BallPos[];
  pocketed: number[];
  angle: number;
  power: number;
  spin: Spin;
}

/** 게임/연습/트릭 중 샷 입력을 쌓아 두었다가 그대로 다시 재생한다 */
export class ReplayLog {
  private shots: ReplayShot[] = [];

  clear(): void {
    this.shots = [];
  }

  get length(): number {
    return this.shots.length;
  }

  get all(): readonly ReplayShot[] {
    return this.shots;
  }

  get last(): ReplayShot | null {
    return this.shots.length ? this.shots[this.shots.length - 1]! : null;
  }

  push(shot: ReplayShot): void {
    this.shots.push({
      balls: shot.balls.map((b) => ({ ...b })),
      pocketed: [...shot.pocketed],
      angle: shot.angle,
      power: shot.power,
      spin: { ...shot.spin },
    });
  }

  /** 끝에서 n개만 (마지막 샷 다시보기) */
  sliceLast(n: number): ReplayShot[] {
    return this.shots.slice(Math.max(0, this.shots.length - n)).map((s) => ({
      balls: s.balls.map((b) => ({ ...b })),
      pocketed: [...s.pocketed],
      angle: s.angle,
      power: s.power,
      spin: { ...s.spin },
    }));
  }

  cloneAll(): ReplayShot[] {
    return this.sliceLast(this.shots.length);
  }
}
