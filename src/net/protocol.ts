import type { Group, PlayerIndex, RulesState } from '../game/Rules';

/** 호환되지 않는 버전끼리 붙지 않도록 올린다 */
export const PROTOCOL_VERSION = 1;

/** 공 하나의 정지 상태 */
export interface BallPos {
  id: number;
  x: number;
  y: number;
  active: boolean;
  pocketIndex: number;
}

/** 샷이 끝난 뒤 샷을 친 쪽이 보내는 결과 (이 값이 항상 정답이다) */
export interface SyncPayload {
  balls: BallPos[];
  rules: RulesState;
  pocketed: number[];
  shots: number;
  phase: 'aiming' | 'placing' | 'gameover';
  shooter: PlayerIndex;
  ev: {
    foul: boolean;
    reasons: string[];
    keepTurn: boolean;
    assigned: Group | null;
    endReason: string | null;
  };
}

/**
 * 온라인 대결 메시지.
 * 샷을 친 쪽이 물리의 기준이다: 상대는 같은 입력으로 장면을 재생하고,
 * 샷이 끝나면 `sync` 로 받은 최종 상태로 맞춘다.
 */
export type NetMsg =
  | { t: 'start'; v: number; balls: BallPos[] }
  | {
      t: 'aim';
      ph: 'aiming' | 'pulling' | 'placing';
      a: number;
      p: number;
      side: number;
      top: number;
      cx: number;
      cy: number;
    }
  | { t: 'shot'; a: number; p: number; side: number; top: number; cx: number; cy: number }
  | { t: 'sync'; d: SyncPayload }
  | { t: 'rematch' };

export function isNetMsg(x: unknown): x is NetMsg {
  return typeof x === 'object' && x !== null && typeof (x as { t?: unknown }).t === 'string';
}

export const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** 공 16개의 위치가 정상 값인가 */
export function validBalls(b: unknown): b is BallPos[] {
  if (!Array.isArray(b) || b.length !== 16) return false;
  const seen = new Set<number>();
  for (const s of b as BallPos[]) {
    if (!s || !Number.isInteger(s.id) || s.id < 0 || s.id > 15 || seen.has(s.id)) return false;
    if (!isNum(s.x) || !isNum(s.y) || typeof s.active !== 'boolean' || !isNum(s.pocketIndex)) return false;
    seen.add(s.id);
  }
  return true;
}
