import { BALL_R, HEAD_SPOT, TABLE_H, TABLE_W } from './constants';
import type { BallPos } from '../net/protocol';

/** 트릭샷 한 판 */
export interface TrickChallenge {
  id: string;
  title: string;
  desc: string;
  /** 허용 샷 수 */
  maxShots: number;
  /** 반드시 넣어야 하는 공 (모두) */
  targets: number[];
  /** 테이블 위 공 배치 (여기에 없는 목적구는 이미 빠진 상태) */
  balls: Array<{ id: number; x: number; y: number }>;
}

const CX = TABLE_W / 2;
const CY = TABLE_H / 2;
const R = BALL_R;

/**
 * 손으로 짠 트릭샷 세트.
 * 좌표는 펠트 좌상단 기준 월드 유닛.
 */
export const TRICK_CHALLENGES: TrickChallenge[] = [
  {
    id: 'straight-8',
    title: '스트레이트 8',
    desc: '한 방으로 8번을 넣으세요',
    maxShots: 1,
    targets: [8],
    balls: [
      { id: 0, x: HEAD_SPOT.x, y: CY },
      { id: 8, x: TABLE_W * 0.72, y: CY },
    ],
  },
  {
    id: 'combo-1-9',
    title: '콤보 1→9',
    desc: '1번으로 9번을 콤보로 넣으세요 (한 샷)',
    maxShots: 1,
    targets: [9],
    balls: [
      { id: 0, x: TABLE_W * 0.22, y: CY },
      { id: 1, x: TABLE_W * 0.48, y: CY },
      { id: 9, x: TABLE_W * 0.62, y: CY },
    ],
  },
  {
    id: 'bank-3',
    title: '뱅크 3',
    desc: '쿠션을 한 번 이상 맞은 뒤 3번을 넣으세요',
    maxShots: 1,
    targets: [3],
    balls: [
      { id: 0, x: TABLE_W * 0.28, y: TABLE_H * 0.72 },
      { id: 3, x: TABLE_W * 0.28, y: TABLE_H * 0.28 },
    ],
  },
  {
    id: 'rail-cut-2',
    title: '레일 컷',
    desc: '쿠션 근처 2번을 얇게 잘라 넣으세요',
    maxShots: 1,
    targets: [2],
    balls: [
      { id: 0, x: TABLE_W * 0.35, y: CY },
      { id: 2, x: TABLE_W * 0.78, y: R * 2.4 },
    ],
  },
  {
    id: 'double-pocket',
    title: '투 볼 클리어',
    desc: '두 샷 안에 4번과 12번을 모두 넣으세요',
    maxShots: 2,
    targets: [4, 12],
    balls: [
      { id: 0, x: HEAD_SPOT.x, y: CY },
      { id: 4, x: TABLE_W * 0.55, y: TABLE_H * 0.32 },
      { id: 12, x: TABLE_W * 0.62, y: TABLE_H * 0.68 },
      { id: 8, x: TABLE_W * 0.82, y: CY },
    ],
  },
  {
    id: 'kiss-7',
    title: '키스 샷',
    desc: '붙어 있는 공을 이용해 7번을 넣으세요',
    maxShots: 1,
    targets: [7],
    balls: [
      { id: 0, x: TABLE_W * 0.3, y: CY },
      { id: 5, x: TABLE_W * 0.55, y: CY },
      { id: 7, x: TABLE_W * 0.55 + R * 2.05, y: CY },
    ],
  },
  {
    id: 'long-green',
    title: '롱 그린',
    desc: '테이블을 가로질러 6번을 넣으세요',
    maxShots: 1,
    targets: [6],
    balls: [
      { id: 0, x: TABLE_W * 0.12, y: TABLE_H * 0.78 },
      { id: 6, x: TABLE_W * 0.86, y: TABLE_H * 0.22 },
    ],
  },
  {
    id: 'cluster-breakout',
    title: '클러스터 탈출',
    desc: '세 샷 안에 1·2·3번을 모두 치워 보세요',
    maxShots: 3,
    targets: [1, 2, 3],
    balls: [
      { id: 0, x: HEAD_SPOT.x, y: CY },
      { id: 1, x: CX + R * 0.2, y: CY },
      { id: 2, x: CX + R * 2.1, y: CY - R * 1.15 },
      { id: 3, x: CX + R * 2.1, y: CY + R * 1.15 },
      { id: 8, x: TABLE_W * 0.78, y: CY },
    ],
  },
];

export function getChallenge(id: string): TrickChallenge | null {
  return TRICK_CHALLENGES.find((c) => c.id === id) ?? null;
}

/** YYYY-MM-DD 기준 오늘의 트릭샷 */
export function dailyChallenge(date = new Date()): TrickChallenge {
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const base = TRICK_CHALLENGES[Math.abs(h) % TRICK_CHALLENGES.length];
  return {
    ...base,
    id: `daily-${key}`,
    title: `오늘의 트릭 · ${base.title}`,
    desc: `${base.desc} (${key})`,
  };
}

/** 챌린지 배치 → BallPos[16] + 이미 빠진 목적구 목록 */
export function challengeLayout(c: TrickChallenge): { balls: BallPos[]; pocketed: number[] } {
  const on = new Map(c.balls.map((b) => [b.id, b]));
  const balls: BallPos[] = [];
  const pocketed: number[] = [];
  for (let id = 0; id <= 15; id++) {
    const p = on.get(id);
    if (p) {
      balls.push({ id, x: p.x, y: p.y, active: true, pocketIndex: -1 });
    } else if (id === 0) {
      balls.push({ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, active: true, pocketIndex: -1 });
    } else {
      balls.push({ id, x: HEAD_SPOT.x, y: HEAD_SPOT.y, active: false, pocketIndex: 0 });
      pocketed.push(id);
    }
  }
  return { balls, pocketed };
}

export function challengeTargetsDone(c: TrickChallenge, pocketed: readonly number[]): boolean {
  return c.targets.every((id) => pocketed.includes(id));
}
