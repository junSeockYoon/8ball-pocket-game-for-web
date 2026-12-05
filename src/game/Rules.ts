import type { ShotReport } from './types';

export type Group = 'solids' | 'stripes';
export type PlayerIndex = 0 | 1;

export const SOLIDS = [1, 2, 3, 4, 5, 6, 7] as const;
export const STRIPES = [9, 10, 11, 12, 13, 14, 15] as const;

export function groupOf(id: number): Group | null {
  if (id >= 1 && id <= 7) return 'solids';
  if (id >= 9 && id <= 15) return 'stripes';
  return null;
}

export function ballsOfGroup(g: Group): readonly number[] {
  return g === 'solids' ? SOLIDS : STRIPES;
}

export function otherGroup(g: Group): Group {
  return g === 'solids' ? 'stripes' : 'solids';
}

export interface RulesState {
  /** 지금 샷을 칠(또는 큐볼을 놓을) 플레이어 */
  currentPlayer: PlayerIndex;
  /** 플레이어별 그룹. null 이면 아직 미정(오픈 테이블) */
  groups: [Group | null, Group | null];
  /** 현재 플레이어가 큐볼을 원하는 곳에 놓을 수 있는가 (파울 직후) */
  ballInHand: boolean;
  /** 게임의 첫 샷(브레이크)인가 */
  isBreak: boolean;
  winner: PlayerIndex | null;
}

export function initialRules(): RulesState {
  return {
    currentPlayer: 0,
    groups: [null, null],
    ballInHand: false,
    isBreak: true,
    winner: null,
  };
}

export interface ShotEval {
  /** 샷 이후의 룰 상태 */
  state: RulesState;
  foul: boolean;
  reasons: string[];
  scratch: boolean;
  /** 현재 플레이어가 턴을 유지하는가 */
  keepTurn: boolean;
  /** 이번 샷으로 현재 플레이어에게 배정된 그룹 (배정이 일어났을 때만) */
  assigned: Group | null;
  /** 브레이크에서 8번이 들어가 풋 스팟에 되돌려야 하는가 */
  respot8: boolean;
  winner: PlayerIndex | null;
  endReason: string | null;
  /** 이번 샷에서 들어간 공 (8번/큐볼 제외) 중 자기 그룹 / 상대 그룹 */
  pocketedOwn: number[];
  pocketedOpp: number[];
}

/** 브레이크가 적법하려면 목적구가 포켓에 들어가거나, 최소 4개가 쿠션에 닿아야 한다 */
const BREAK_MIN_CUSHION_BALLS = 4;

/**
 * 한 번의 샷 결과를 표준 8-Ball 룰로 판정한다. (순수 함수 — 봇 시뮬레이션과 UI가 공유)
 *
 * @param activeBefore 샷 직전 테이블 위에 있던 목적구 번호들 (큐볼 제외)
 */
export function resolveShot(
  state: RulesState,
  report: ShotReport,
  activeBefore: readonly number[],
): ShotEval {
  const me = state.currentPlayer;
  const opp = (1 - me) as PlayerIndex;
  const myGroup = state.groups[me];

  const pocketedObj = report.pocketed.filter((id) => id !== 0);
  const scratch = report.pocketed.includes(0);
  const eightDown = pocketedObj.includes(8);

  // 8번 공을 쳐야 하는 상태인가 (자기 그룹을 샷 직전에 모두 넣었는가)
  const cleared =
    myGroup !== null && ballsOfGroup(myGroup).every((id) => !activeBefore.includes(id));

  const reasons: string[] = [];
  if (scratch) reasons.push('스크래치 (큐볼이 포켓에 빠짐)');

  const fc = report.firstContact;
  if (fc === null) {
    reasons.push('어떤 공도 맞히지 못함');
  } else if (myGroup === null) {
    if (fc === 8) reasons.push('오픈 테이블에서 8번 공을 먼저 맞힘');
  } else if (!cleared) {
    if (fc === 8) reasons.push('자기 그룹을 다 넣기 전에 8번 공을 먼저 맞힘');
    else if (groupOf(fc) !== myGroup) reasons.push('상대 그룹 공을 먼저 맞힘');
  } else if (fc !== 8) {
    reasons.push('8번 공을 먼저 맞혀야 함');
  }

  if (fc !== null && pocketedObj.length === 0 && !report.cushionAfterContact) {
    reasons.push('접촉 후 어떤 공도 쿠션에 닿지 않음');
  }

  if (state.isBreak) {
    const cushionObjs = report.cushionBallIds.filter((id) => id !== 0).length;
    const legalBreak = pocketedObj.some((id) => id !== 8) || cushionObjs >= BREAK_MIN_CUSHION_BALLS;
    if (!legalBreak) reasons.push('브레이크 실패 (공 4개 이상이 쿠션에 닿아야 함)');
  }

  const foul = reasons.length > 0;

  // ---- 8번 공 / 승패
  let winner: PlayerIndex | null = null;
  let endReason: string | null = null;
  let respot8 = false;

  if (eightDown) {
    if (state.isBreak) {
      respot8 = true; // 브레이크 중 8번 입수는 승패 없이 되돌린다
    } else if (scratch) {
      winner = opp;
      endReason = '8번 공과 큐볼이 동시에 포켓에 빠졌습니다.';
    } else if (!cleared) {
      winner = opp;
      endReason = '자기 그룹을 모두 넣기 전에 8번 공을 넣었습니다.';
    } else if (foul) {
      winner = opp;
      endReason = '파울과 함께 8번 공을 넣었습니다.';
    } else {
      winner = me;
      endReason = '8번 공을 넣어 승리했습니다.';
    }
  }

  // ---- 그룹 배정 (브레이크 이후 처음으로 정상 포켓된 공)
  const objNo8 = pocketedObj.filter((id) => id !== 8);
  const groups: [Group | null, Group | null] = [state.groups[0], state.groups[1]];
  let assigned: Group | null = null;
  if (winner === null && !foul && myGroup === null && !state.isBreak && objNo8.length > 0) {
    assigned = groupOf(objNo8[0]);
    if (assigned) {
      groups[me] = assigned;
      groups[opp] = otherGroup(assigned);
    }
  }

  const myNow = groups[me];
  const pocketedOwn = myNow ? objNo8.filter((id) => groupOf(id) === myNow) : [];
  const pocketedOpp = myNow ? objNo8.filter((id) => groupOf(id) !== myNow) : [];

  const keepTurn =
    winner === null &&
    !foul &&
    (state.isBreak ? objNo8.length > 0 : pocketedOwn.length > 0);

  const next: RulesState =
    winner !== null
      ? { currentPlayer: me, groups, ballInHand: false, isBreak: false, winner }
      : {
          currentPlayer: keepTurn ? me : opp,
          groups,
          ballInHand: foul,
          isBreak: false,
          winner: null,
        };

  return {
    state: next,
    foul,
    reasons,
    scratch,
    keepTurn,
    assigned,
    respot8,
    winner,
    endReason,
    pocketedOwn,
    pocketedOpp,
  };
}

/**
 * 연습 모드 판정.
 * - 그룹/턴 교대 없음 (항상 플레이어 0)
 * - 파울은 스크래치·무접촉·노쿠션만 (타구 감각용)
 * - 8번이 일찍 들어가면 리스팟 (패배 없음)
 * - 목적구 1~15를 모두 넣으면 클리어
 */
export function resolvePracticeShot(
  state: RulesState,
  report: ShotReport,
  activeBefore: readonly number[],
): ShotEval {
  const pocketedObj = report.pocketed.filter((id) => id !== 0);
  const scratch = report.pocketed.includes(0);
  const eightDown = pocketedObj.includes(8);
  const objNo8 = pocketedObj.filter((id) => id !== 8);

  const reasons: string[] = [];
  if (scratch) reasons.push('스크래치 (큐볼이 포켓에 빠짐)');
  if (report.firstContact === null) reasons.push('어떤 공도 맞히지 못함');
  if (report.firstContact !== null && pocketedObj.length === 0 && !report.cushionAfterContact) {
    reasons.push('접촉 후 어떤 공도 쿠션에 닿지 않음');
  }
  if (state.isBreak) {
    const cushionObjs = report.cushionBallIds.filter((id) => id !== 0).length;
    const legalBreak = pocketedObj.some((id) => id !== 8) || cushionObjs >= BREAK_MIN_CUSHION_BALLS;
    if (!legalBreak) reasons.push('브레이크 실패 (공 4개 이상이 쿠션에 닿아야 함)');
  }

  const foul = reasons.length > 0;
  const remainingAfter = activeBefore.filter((id) => !pocketedObj.includes(id));
  const clearedTable = remainingAfter.length === 0 && eightDown && !scratch && !foul;

  let winner: PlayerIndex | null = null;
  let endReason: string | null = null;
  let respot8 = false;

  if (eightDown && !clearedTable) {
    respot8 = true;
  }
  if (clearedTable) {
    winner = 0;
    endReason = '모든 목적구를 넣었습니다.';
  }

  const keepTurn = winner === null && !foul && (objNo8.length > 0 || (eightDown && clearedTable));
  // 연습: 파울이 아니면 항상 이어서 침 (미스포켓도 연습이므로 턴 유지)
  const alwaysContinue = winner === null && !foul;

  const next: RulesState =
    winner !== null
      ? {
          currentPlayer: 0,
          groups: [null, null],
          ballInHand: false,
          isBreak: false,
          winner,
        }
      : {
          currentPlayer: 0,
          groups: [null, null],
          ballInHand: foul,
          isBreak: false,
          winner: null,
        };

  return {
    state: next,
    foul,
    reasons,
    scratch,
    keepTurn: alwaysContinue || keepTurn,
    assigned: null,
    respot8,
    winner,
    endReason,
    pocketedOwn: objNo8,
    pocketedOpp: [],
  };
}
