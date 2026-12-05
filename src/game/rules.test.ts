import { describe, expect, it } from 'vitest';
import { initialRules, resolvePracticeShot, resolveShot, RulesState } from './Rules';
import { emptyReport } from './ShotRecorder';
import type { ShotReport } from './types';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

function report(p: Partial<ShotReport>): ShotReport {
  return { ...emptyReport(), cushionAfterContact: true, ...p };
}

function open(): RulesState {
  return { ...initialRules(), isBreak: false };
}

function assigned(p0: 'solids' | 'stripes' = 'solids'): RulesState {
  return {
    ...open(),
    groups: p0 === 'solids' ? ['solids', 'stripes'] : ['stripes', 'solids'],
  };
}

describe('resolveShot', () => {
  it('브레이크: 공이 들어가면 그룹 배정 없이 턴 유지', () => {
    const ev = resolveShot(initialRules(), report({ firstContact: 1, pocketed: [3] }), ALL);
    expect(ev.foul).toBe(false);
    expect(ev.keepTurn).toBe(true);
    expect(ev.assigned).toBeNull();
    expect(ev.state.groups).toEqual([null, null]);
    expect(ev.state.isBreak).toBe(false);
  });

  it('브레이크: 아무것도 안 들어가고 쿠션 4개 미만이면 파울', () => {
    const ev = resolveShot(
      initialRules(),
      report({ firstContact: 1, cushionBallIds: [0, 1, 2] }),
      ALL,
    );
    expect(ev.foul).toBe(true);
    expect(ev.state.currentPlayer).toBe(1);
    expect(ev.state.ballInHand).toBe(true);
  });

  it('브레이크: 4개 이상 쿠션에 닿으면 적법, 턴은 넘어간다', () => {
    const ev = resolveShot(
      initialRules(),
      report({ firstContact: 1, cushionBallIds: [0, 1, 2, 3, 4] }),
      ALL,
    );
    expect(ev.foul).toBe(false);
    expect(ev.keepTurn).toBe(false);
    expect(ev.state.currentPlayer).toBe(1);
    expect(ev.state.ballInHand).toBe(false);
  });

  it('브레이크 중 8번이 들어가면 되돌리고 패배하지 않는다', () => {
    const ev = resolveShot(initialRules(), report({ firstContact: 1, pocketed: [8] }), ALL);
    expect(ev.respot8).toBe(true);
    expect(ev.winner).toBeNull();
  });

  it('오픈 테이블에서 처음 들어간 공으로 그룹이 자동 배정된다', () => {
    const ev = resolveShot(open(), report({ firstContact: 10, pocketed: [10] }), ALL);
    expect(ev.assigned).toBe('stripes');
    expect(ev.state.groups).toEqual(['stripes', 'solids']);
    expect(ev.keepTurn).toBe(true);
  });

  it('자기 그룹을 넣으면 턴 유지, 못 넣으면 교체', () => {
    const keep = resolveShot(assigned(), report({ firstContact: 2, pocketed: [2] }), ALL);
    expect(keep.state.currentPlayer).toBe(0);
    const miss = resolveShot(assigned(), report({ firstContact: 2 }), ALL);
    expect(miss.foul).toBe(false);
    expect(miss.state.currentPlayer).toBe(1);
    expect(miss.state.ballInHand).toBe(false);
  });

  it('상대 그룹만 넣으면 턴이 넘어간다', () => {
    const ev = resolveShot(assigned(), report({ firstContact: 2, pocketed: [10] }), ALL);
    expect(ev.keepTurn).toBe(false);
    expect(ev.state.currentPlayer).toBe(1);
  });

  it('스크래치: 파울 + 상대에게 볼 인 핸드', () => {
    const ev = resolveShot(assigned(), report({ firstContact: 2, pocketed: [0] }), ALL);
    expect(ev.scratch).toBe(true);
    expect(ev.foul).toBe(true);
    expect(ev.state.currentPlayer).toBe(1);
    expect(ev.state.ballInHand).toBe(true);
  });

  it('스크래치와 함께 자기 공이 들어가도 턴은 넘어간다', () => {
    const ev = resolveShot(assigned(), report({ firstContact: 2, pocketed: [2, 0] }), ALL);
    expect(ev.keepTurn).toBe(false);
    expect(ev.state.ballInHand).toBe(true);
  });

  it('파울: 접촉 없음 / 상대 그룹 먼저 맞힘 / 쿠션 없음', () => {
    expect(resolveShot(assigned(), report({ firstContact: null }), ALL).foul).toBe(true);
    expect(resolveShot(assigned(), report({ firstContact: 9 }), ALL).foul).toBe(true);
    expect(
      resolveShot(assigned(), report({ firstContact: 2, cushionAfterContact: false }), ALL).foul,
    ).toBe(true);
  });

  it('8번 공: 그룹을 다 넣은 뒤 정상적으로 넣으면 승리', () => {
    const left = [8, 9, 10]; // 솔리드는 모두 소진
    const ev = resolveShot(assigned(), report({ firstContact: 8, pocketed: [8] }), left);
    expect(ev.winner).toBe(0);
  });

  it('8번 공: 그룹이 남았는데 넣으면 즉시 패배', () => {
    const ev = resolveShot(assigned(), report({ firstContact: 2, pocketed: [8] }), ALL);
    expect(ev.winner).toBe(1);
  });

  it('8번 공과 큐볼이 동시에 빠지면 즉시 패배', () => {
    const left = [8, 9];
    const ev = resolveShot(assigned(), report({ firstContact: 8, pocketed: [8, 0] }), left);
    expect(ev.winner).toBe(1);
  });

  it('오픈 테이블에서 8번을 넣으면 패배', () => {
    const ev = resolveShot(open(), report({ firstContact: 1, pocketed: [8] }), ALL);
    expect(ev.winner).toBe(1);
  });

  it('자기 그룹 마지막 공과 8번을 한 샷에 넣으면 패배', () => {
    const left = [1, 8, 9];
    const ev = resolveShot(assigned(), report({ firstContact: 1, pocketed: [1, 8] }), left);
    expect(ev.winner).toBe(1);
  });

  it('그룹을 모두 넣은 뒤에는 8번 공을 먼저 맞혀야 한다', () => {
    const left = [8, 9];
    const ev = resolveShot(assigned(), report({ firstContact: 9 }), left);
    expect(ev.foul).toBe(true);
  });
});

describe('resolvePracticeShot', () => {
  it('미스해도 턴을 유지하고 그룹을 배정하지 않는다', () => {
    const ev = resolvePracticeShot(
      open(),
      report({ firstContact: 1, cushionBallIds: [0, 1] }),
      ALL,
    );
    expect(ev.foul).toBe(false);
    expect(ev.state.currentPlayer).toBe(0);
    expect(ev.assigned).toBeNull();
    expect(ev.state.groups).toEqual([null, null]);
  });

  it('일찍 8번이 들어가면 패배 없이 리스팟', () => {
    const ev = resolvePracticeShot(open(), report({ firstContact: 1, pocketed: [8] }), ALL);
    expect(ev.winner).toBeNull();
    expect(ev.respot8).toBe(true);
    expect(ev.state.currentPlayer).toBe(0);
  });

  it('목적구를 모두 넣고 8번까지 넣으면 클리어', () => {
    const left = [8];
    const ev = resolvePracticeShot(open(), report({ firstContact: 8, pocketed: [8] }), left);
    expect(ev.winner).toBe(0);
    expect(ev.respot8).toBe(false);
    expect(ev.endReason).toMatch(/목적구/);
  });

  it('스크래치는 파울 + 볼 인 핸드', () => {
    const ev = resolvePracticeShot(
      open(),
      report({ firstContact: 1, pocketed: [0], cushionBallIds: [0, 1] }),
      ALL,
    );
    expect(ev.foul).toBe(true);
    expect(ev.state.ballInHand).toBe(true);
    expect(ev.state.currentPlayer).toBe(0);
  });
});
