import { describe, expect, it } from 'vitest';
import { Ball } from './Ball';
import { BALL_R, FOOT_SPOT, HEAD_SPOT, PHYSICS, TABLE_H, TABLE_W } from './constants';
import { createRng } from './math';
import { PhysicsEngine } from './PhysicsEngine';
import { createBalls } from './Rack';
import { computeGuide } from './Guide';
import { applyShotSpin, NO_SPIN, type Spin } from './shot';
import { Table } from './Table';

const FRAME = 1 / 60;

function simulate(engine: PhysicsEngine, seconds: number, onFrame?: () => void): void {
  const frames = Math.round(seconds / FRAME);
  for (let i = 0; i < frames; i++) {
    engine.step(FRAME);
    onFrame?.();
  }
}

function launch(ball: Ball, angle: number, speed: number): void {
  applyShotSpin(ball, angle, speed, NO_SPIN);
}

describe('PhysicsEngine', () => {
  const table = new Table();

  it('프레임당 최소 8회 서브스텝으로 쪼갠다', () => {
    const cue = new Ball(0, 200, 250);
    const engine = new PhysicsEngine(table, [cue]);
    launch(cue, 0, 100);
    engine.step(FRAME);
    expect(engine.lastSubsteps).toBeGreaterThanOrEqual(PHYSICS.MIN_SUBSTEPS);
    launch(cue, 0, 2500);
    engine.step(FRAME);
    expect(engine.lastSubsteps).toBeGreaterThan(PHYSICS.MIN_SUBSTEPS);
  });

  it('최고속 공도 쿠션을 통과(터널링)하지 않는다', () => {
    for (let a = 0; a < 40; a++) {
      const cue = new Ball(0, 300 + a * 10, 250);
      const engine = new PhysicsEngine(table, [cue]);
      // 포켓 입구를 피하는 각도들
      launch(cue, 0.25 + a * 0.071, 2500);
      let escaped = false;
      simulate(engine, 12, () => {
        const out = cue.x < -1 || cue.x > TABLE_W + 1 || cue.y < -1 || cue.y > TABLE_H + 1;
        // 포켓 입구에 막 들어서는 공(곧 포켓 처리됨)은 제외 — 그 외에는 레일 밖으로 나가면 안 된다
        const nearPocket = table.pockets.some((p) => Math.hypot(cue.x - p.x, cue.y - p.y) < 40);
        if (cue.active && out && !nearPocket) escaped = true;
      });
      expect(escaped).toBe(false);
    }
  });

  it('정면 충돌에서 운동량이 보존되고(e<1이라 에너지는 감소) 겹치지 않는다', () => {
    const a = new Ball(0, 300, 250);
    const b = new Ball(1, 500, 250);
    const engine = new PhysicsEngine(table, [a, b]);
    a.vx = 600;
    // 충돌이 일어나는 프레임 직전/직후의 운동량 비교 (마찰은 한 프레임 분량만 개입)
    let p0 = a.vx + b.vx;
    for (let i = 0; i < 120 && b.vx === 0; i++) {
      p0 = a.vx + b.vx;
      engine.step(FRAME);
    }
    const p1 = a.vx + b.vx;
    expect(b.vx).toBeGreaterThan(0);
    expect(p1).toBeGreaterThan(p0 * 0.97);
    expect(p1).toBeLessThanOrEqual(p0);
    expect(b.vx).toBeGreaterThan(a.vx);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(BALL_R * 2 - 0.05);
  });

  it('겹쳐 생성된 공은 위치 보정으로 분리된다', () => {
    const a = new Ball(0, 400, 250);
    const b = new Ball(1, 408, 250);
    const engine = new PhysicsEngine(table, [a, b]);
    a.vx = 30; // 한쪽이 움직이면 보정 루프가 동작
    engine.step(FRAME);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(BALL_R * 2 - 0.05);
  });

  it('속도가 임계값 이하가 되면 vx = vy = 0 으로 완전 정지한다', () => {
    const cue = new Ball(0, 200, 250);
    const engine = new PhysicsEngine(table, [cue]);
    launch(cue, 0.4, 700);
    simulate(engine, 20);
    expect(cue.vx).toBe(0);
    expect(cue.vy).toBe(0);
    expect(engine.isMoving()).toBe(false);
  });

  it('쿠션 반사: 입사각 = 반사각 (손실 감안)', () => {
    const cue = new Ball(0, 500, 250);
    const engine = new PhysicsEngine(table, [cue]);
    // 아래쪽 쿠션(y=H)을 45°로 때린다
    launch(cue, Math.PI / 4, 1000);
    let bounced = false;
    let before = { vx: cue.vx, vy: cue.vy };
    for (let i = 0; i < 300 && !bounced; i++) {
      before = { vx: cue.vx, vy: cue.vy };
      engine.step(FRAME);
      if (cue.vy < 0) bounced = true;
    }
    expect(bounced).toBe(true);
    // 법선 성분은 반발계수(0.66~0.86)만큼, 접선 성분은 거의 보존
    const eN = -cue.vy / before.vy;
    expect(eN).toBeGreaterThan(0.6);
    expect(eN).toBeLessThan(0.9);
    expect(cue.vx / before.vx).toBeGreaterThan(0.9);
    expect(cue.vx / before.vx).toBeLessThan(1.02);
  });

  it('코너 포켓 대각선 샷은 포켓에 들어간다', () => {
    const cue = new Ball(0, 200, 200);
    const engine = new PhysicsEngine(table, [cue]);
    launch(cue, Math.atan2(-200, -200), 700);
    simulate(engine, 3);
    expect(cue.state).toBe('pocketed');
    expect(cue.pocketIndex).toBe(0);
  });

  it('사이드 포켓 직선 샷은 포켓에 들어간다', () => {
    const cue = new Ball(0, 500, 300);
    const engine = new PhysicsEngine(table, [cue]);
    launch(cue, -Math.PI / 2, 600);
    simulate(engine, 3);
    expect(cue.state).toBe('pocketed');
    expect(cue.pocketIndex).toBe(1);
  });

  it('브레이크 샷 후 어떤 공도 테이블 밖으로 사라지거나 겹치지 않는다', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rand = createRng(seed);
      const balls = createBalls(rand);
      const engine = new PhysicsEngine(table, balls);
      const cue = balls[0];
      const aim = (rand() - 0.5) * 0.04;
      launch(cue, aim, 2500);
      let escaped = false;
      simulate(engine, 40, () => {
        for (const b of balls) {
          if (!b.active) continue;
          if (b.x < -BALL_R || b.x > TABLE_W + BALL_R || b.y < -BALL_R || b.y > TABLE_H + BALL_R) {
            escaped = true;
          }
        }
      });
      expect(escaped).toBe(false);
      expect(engine.isMoving()).toBe(false);
      const act = balls.filter((b) => b.active);
      for (let i = 0; i < act.length; i++) {
        for (let j = i + 1; j < act.length; j++) {
          const d = Math.hypot(act[i].x - act[j].x, act[i].y - act[j].y);
          expect(d).toBeGreaterThan(BALL_R * 2 - 0.5);
        }
      }
    }
  });

  describe('스핀', () => {
    function straightShot(top: number): { final: number; contact: number } {
      // 큐볼 스핀은 천 마찰로 줄어들므로 가까운 거리에서 맞춘다
      const cue = new Ball(0, 200, 250);
      const obj = new Ball(1, 300, 250);
      const engine = new PhysicsEngine(table, [cue, obj]);
      const spin: Spin = { side: 0, top };
      applyShotSpin(cue, 0, 400, spin);
      let contact = NaN;
      for (let i = 0; i < 60 * 20; i++) {
        engine.step(FRAME);
        if (Number.isNaN(contact) && obj.vx > 0) contact = cue.x;
        if (!engine.isMoving()) break;
      }
      expect(engine.isMoving()).toBe(false);
      return { final: cue.x, contact };
    }

    it('드로우는 맞은 뒤 뒤로, 팔로우는 앞으로 나아간다', () => {
      const draw = straightShot(-1);
      const mid = straightShot(0);
      const follow = straightShot(1);
      expect(draw.final).toBeLessThan(draw.contact - 20);
      expect(follow.final).toBeGreaterThan(follow.contact + 20);
      expect(draw.final).toBeLessThan(mid.final);
      expect(mid.final).toBeLessThan(follow.final);
    });

    it('top = 0 이면 처음부터 미끄럼 없이 구른다 (접촉점 속도 0)', () => {
      const cue = new Ball(0, 250, 250);
      applyShotSpin(cue, 0.7, 800, NO_SPIN);
      const ux = cue.vx - BALL_R * cue.wy;
      const uy = cue.vy + BALL_R * cue.wx;
      expect(Math.hypot(ux, uy)).toBeLessThan(1e-6);
    });

    it('사이드 스핀은 맞기 전부터 경로를 휘게 한다', () => {
      const run = (side: number) => {
        const cue = new Ball(0, 150, 250);
        const engine = new PhysicsEngine(table, [cue]);
        applyShotSpin(cue, 0, 800, { side, top: 0 });
        for (let i = 0; i < 120 && cue.x < 620; i++) engine.step(FRAME);
        return cue.y - 250;
      };
      const right = run(1);
      const left = run(-1);
      // 오른쪽 타점은 진행 방향의 오른쪽(화면 아래)으로 수십 유닛은 휘어야 한다
      expect(right).toBeGreaterThan(25);
      expect(left).toBeLessThan(-25);
      expect(Math.abs(right + left)).toBeLessThan(8);
    });

    it('조준선이 사이드 스핀의 휘는 궤도를 따라간다', () => {
      const cue = new Ball(0, 150, 250);
      const g = computeGuide(table, [cue], cue, 0, { side: 1, top: 0 }, 800);
      expect(g.path.length).toBeGreaterThan(6);
      const mid = g.path[Math.floor(g.path.length / 3)];
      expect(mid.y).toBeGreaterThan(cue.y + 4);
      const straight = computeGuide(table, [cue], cue, 0, NO_SPIN, 800);
      expect(straight.path).toHaveLength(2);
    });

    it('사이드 스핀은 쿠션에서 반사 방향을 비튼다 (좌/우 대칭)', () => {
      const bounce = (side: number): number => {
        const cue = new Ball(0, 300, 250);
        const engine = new PhysicsEngine(table, [cue]);
        applyShotSpin(cue, Math.PI / 2, 900, { side, top: 0 });
        let vx = 0;
        for (let i = 0; i < 300; i++) {
          engine.step(FRAME);
          if (cue.vy < 0) {
            vx = cue.vx;
            break;
          }
        }
        return vx;
      };
      const right = bounce(1);
      const left = bounce(-1);
      const none = bounce(0);
      expect(Math.abs(none)).toBeLessThan(1);
      expect(Math.abs(right)).toBeGreaterThan(15);
      expect(right * left).toBeLessThan(0);
      expect(Math.abs(right + left)).toBeLessThan(5);
    });

    it('스핀이 있어도 모든 공은 결국 완전히 정지한다', () => {
      const cue = new Ball(0, 250, 250);
      const engine = new PhysicsEngine(table, [cue]);
      applyShotSpin(cue, 0.3, 1800, { side: 0.8, top: -0.8 });
      simulate(engine, 30);
      expect(engine.isMoving()).toBe(false);
      expect(cue.wz).toBe(0);
    });
  });

  it('랙 구성: 15개, 8번 중앙, 뒷줄 양끝은 솔리드/스트라이프', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const balls = createBalls(createRng(seed));
      expect(balls).toHaveLength(16);
      const ids = balls.map((b) => b.id).sort((x, y) => x - y);
      expect(ids).toEqual(Array.from({ length: 16 }, (_, i) => i));
      const eight = balls.find((b) => b.id === 8)!;
      expect(eight.x).toBeCloseTo(FOOT_SPOT.x + 2 * ((BALL_R * 2 + 0.25) * Math.sqrt(3)) / 2, 5);
      expect(eight.y).toBeCloseTo(FOOT_SPOT.y, 5);
      const back = balls.slice(1).filter((b) => b.x > FOOT_SPOT.x + 4 * 20);
      expect(back).toHaveLength(5);
      const corners = [back.reduce((m, b) => (b.y < m.y ? b : m)), back.reduce((m, b) => (b.y > m.y ? b : m))];
      expect(corners.filter((c) => c.isSolid)).toHaveLength(1);
      expect(corners.filter((c) => c.isStripe)).toHaveLength(1);
    }
    expect(createBalls()[0].x).toBe(HEAD_SPOT.x);
  });
});

