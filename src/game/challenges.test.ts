import { describe, expect, it } from 'vitest';
import {
  challengeLayout,
  challengeTargetsDone,
  dailyChallenge,
  getChallenge,
  TRICK_CHALLENGES,
} from './challenges';

describe('challenges', () => {
  it('모든 챌린지에 큐볼과 타깃이 있다', () => {
    for (const c of TRICK_CHALLENGES) {
      expect(c.balls.some((b) => b.id === 0)).toBe(true);
      expect(c.targets.length).toBeGreaterThan(0);
      for (const t of c.targets) {
        expect(c.balls.some((b) => b.id === t)).toBe(true);
      }
      const { balls, pocketed } = challengeLayout(c);
      expect(balls).toHaveLength(16);
      expect(balls.filter((b) => b.active).length).toBe(c.balls.length);
      expect(pocketed).not.toContain(0);
      expect(challengeTargetsDone(c, [...pocketed, ...c.targets])).toBe(true);
    }
  });

  it('getChallenge / dailyChallenge', () => {
    expect(getChallenge('straight-8')?.title).toMatch(/8/);
    expect(getChallenge('nope')).toBeNull();
    const d = dailyChallenge(new Date('2026-12-05T12:00:00'));
    expect(d.id.startsWith('daily-')).toBe(true);
    expect(d.maxShots).toBeGreaterThan(0);
  });
});
