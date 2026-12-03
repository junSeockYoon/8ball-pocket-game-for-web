import { beforeAll, describe, expect, it } from 'vitest';
import { GameEngine } from './GameEngine';
import { PROTOCOL_VERSION, type NetMsg } from '../net/protocol';

/* eslint-disable @typescript-eslint/no-explicit-any */

beforeAll(() => {
  (globalThis as any).window ??= {};
});

/** 두 엔진을 메시지 큐로 연결한다 (실제 네트워크 대신 JSON 왕복으로 직렬화 오류까지 확인) */
function pair() {
  const a = new GameEngine();
  const b = new GameEngine();
  const toA: NetMsg[] = [];
  const toB: NetMsg[] = [];
  a.setNetSender((m) => toB.push(JSON.parse(JSON.stringify(m))));
  b.setNetSender((m) => toA.push(JSON.parse(JSON.stringify(m))));

  const flush = () => {
    while (toA.length || toB.length) {
      while (toB.length) b.handleNet(toB.shift()!);
      while (toA.length) a.handleNet(toA.shift()!);
    }
  };

  const layout = a.startOnline(0, null);
  b.handleNet({ t: 'start', v: PROTOCOL_VERSION, balls: layout });
  flush();
  return { a, b, flush };
}

const snap = (e: GameEngine) => e.getSnapshot();
const ballsOf = (e: GameEngine) => (e as any).balls as Array<{ id: number; x: number; y: number; active: boolean }>;

/** 두 엔진을 같은 프레임 간격으로 돌린다 */
function run(a: GameEngine, b: GameEngine, flush: () => void, until: () => boolean, maxFrames = 6000) {
  for (let i = 0; i < maxFrames && !until(); i++) {
    (a as any).update(1 / 60);
    (b as any).update(1 / 60);
    flush();
  }
}

describe('온라인 대결 동기화', () => {
  it('시작 시 두 쪽의 공 배치와 역할이 같다', () => {
    const { a, b } = pair();
    expect(snap(a).config).toMatchObject({ mode: 'online', me: 0 });
    expect(snap(b).config).toMatchObject({ mode: 'online', me: 1 });
    expect(snap(a).phase).toBe('aiming');
    expect(snap(b).phase).toBe('aiming');
    expect(snap(a).remoteTurn).toBe(false);
    expect(snap(b).remoteTurn).toBe(true);
    const pa = ballsOf(a);
    const pb = ballsOf(b);
    for (const ba of pa) {
      const bb = pb.find((x) => x.id === ba.id)!;
      expect(bb.x).toBeCloseTo(ba.x, 9);
      expect(bb.y).toBeCloseTo(ba.y, 9);
    }
    expect(snap(a).playerNames).toEqual(['나', '상대']);
    expect(snap(b).playerNames).toEqual(['상대', '나']);
  });

  it('조준과 파워가 상대 화면에 전달된다', () => {
    const { a, b, flush } = pair();
    (a as any).aimAngle = 0.3;
    (a as any).spin = { side: 0.4, top: -0.2 };
    (a as any).power = 0.5;
    (a as any).phase = 'pulling';
    (a as any).update(0.1);
    flush();
    expect(snap(b).phase).toBe('pulling');
    expect(snap(b).power).toBeCloseTo(0.5, 2);
    expect(snap(b).spin).toEqual({ side: 0.4, top: -0.2 });
    expect((b as any).aimAngle).toBeCloseTo(0.3, 6);
  });

  it('상대 차례에는 입력이 막힌다', () => {
    const { b } = pair();
    (b as any).handlePress({ x: 500, y: 300 });
    expect(snap(b).phase).toBe('aiming');
    b.setSpin(0.5, 0.5);
    expect(snap(b).spin).toEqual({ side: 0, top: 0 });
  });

  it('여러 샷을 쳐도 양쪽 재생이 일치하고 결과 상태가 같다', () => {
    const { a, b, flush } = pair();
    let maxDiff = 0;
    const orig = (b as any).applySync.bind(b);
    (b as any).applySync = (d: any) => {
      // 상대가 보낸 결과와 내가 재생한 결과의 차이 (두 엔진이 같은 입력이면 거의 0)
      for (const s of d.balls) {
        const mine = ballsOf(b).find((x) => x.id === s.id)!;
        if (mine.active && s.active) maxDiff = Math.max(maxDiff, Math.hypot(mine.x - s.x, mine.y - s.y));
        else if (mine.active !== s.active && !(s.active && (s.id === 0 || s.id === 8))) maxDiff = Math.max(maxDiff, 999);
      }
      orig(d);
    };
    const orig2 = (a as any).applySync.bind(a);
    (a as any).applySync = (d: any) => {
      for (const s of d.balls) {
        const mine = ballsOf(a).find((x) => x.id === s.id)!;
        if (mine.active && s.active) maxDiff = Math.max(maxDiff, Math.hypot(mine.x - s.x, mine.y - s.y));
        else if (mine.active !== s.active && !(s.active && (s.id === 0 || s.id === 8))) maxDiff = Math.max(maxDiff, 999);
      }
      orig2(d);
    };

    let shooterTurns = 0;
    for (let n = 0; n < 8; n++) {
      if (snap(a).phase === 'gameover') break;
      const shooter = snap(a).rules.currentPlayer === 0 ? a : b;
      const other = shooter === a ? b : a;

      // 공 인 핸드면 먼저 배치를 확정한다
      if (snap(shooter).phase === 'placing') {
        (shooter as any).update(0.1);
        flush();
        (shooter as any).rules = { ...(shooter as any).rules, ballInHand: false };
        (shooter as any).phase = 'aiming';
        (shooter as any).update(0.1);
        flush();
      }
      expect(snap(shooter).remoteTurn).toBe(false);
      expect(snap(other).remoteTurn).toBe(true);

      (shooter as any).aimAngle = 0.15 + n * 0.37;
      (shooter as any).power = 0.55 + (n % 3) * 0.15;
      (shooter as any).spin = n % 2 ? { side: 0.5, top: 0.3 } : { side: 0, top: 0 };
      (shooter as any).phase = 'pulling';
      (shooter as any).update(0.1);
      flush();
      (shooter as any).releaseShot();
      flush();
      expect(snap(other).phase).toBe('striking');

      run(a, b, flush, () => {
        const pa = snap(a).phase;
        const pb = snap(b).phase;
        return pa !== 'rolling' && pa !== 'striking' && pb !== 'rolling' && pb !== 'striking';
      });
      shooterTurns++;

      const ra = snap(a).rules;
      const rb = snap(b).rules;
      expect(rb).toEqual(ra);
      expect(snap(b).phase).toBe(snap(a).phase);
      expect(snap(b).pocketed).toEqual(snap(a).pocketed);
      for (const ba of ballsOf(a)) {
        const bb = ballsOf(b).find((x) => x.id === ba.id)!;
        expect(bb.active).toBe(ba.active);
        expect(bb.x).toBeCloseTo(ba.x, 9);
        expect(bb.y).toBeCloseTo(ba.y, 9);
      }
      expect(snap(a).remoteTurn).toBe(ra.currentPlayer !== 0);
      expect(snap(b).remoteTurn).toBe(ra.currentPlayer !== 1);
    }
    expect(shooterTurns).toBeGreaterThan(2);
    expect(maxDiff).toBeLessThan(1e-6);
  });

  it('끊기면 입력이 막히고 연결 끊김 상태가 된다', () => {
    const { a } = pair();
    a.onlineDisconnected();
    expect(snap(a).netStatus).toBe('lost');
    expect(snap(a).remoteTurn).toBe(true);
    (a as any).handlePress({ x: 500, y: 300 });
    expect(snap(a).phase).toBe('aiming');
  });

  it('잘못된 메시지는 무시한다', () => {
    const { a, b, flush } = pair();
    b.handleNet({ t: 'aim', ph: 'aiming', a: NaN, p: 0.5, side: 0, top: 0, cx: 1, cy: 1 } as any);
    b.handleNet({ t: 'sync', d: { balls: [], rules: {}, ev: {} } } as any);
    b.handleNet({ t: 'start', v: 999, balls: [] } as any);
    flush();
    expect(snap(b).phase).toBe('aiming');
    expect(snap(a).rules).toEqual(snap(b).rules);
  });

  it('게임이 끝난 뒤 양쪽이 재대결을 누르면 호스트가 새 게임을 연다', () => {
    const { a, b, flush } = pair();
    // 강제로 게임 종료 상태로 만든다
    for (const e of [a, b]) {
      (e as any).rules = { ...(e as any).rules, winner: 0 };
      (e as any).phase = 'gameover';
    }
    b.restart();
    flush();
    expect(snap(b).rematchMine).toBe(true);
    expect(snap(a).rematchTheirs).toBe(true);
    expect(snap(a).phase).toBe('gameover');
    a.restart();
    flush();
    expect(snap(a).phase).toBe('aiming');
    expect(snap(b).phase).toBe('aiming');
    expect(snap(a).rules.winner).toBeNull();
    expect(snap(b).rules.winner).toBeNull();
    expect(snap(b).config.me).toBe(1);
  });
});
