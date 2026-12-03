import { Ball } from './Ball';
import { BALL_R, FOOT_SPOT, HEAD_SPOT } from './constants';
import { shuffle } from './math';

/** 랙 안에서 서로 닿되 겹치지는 않도록 하는 미세 간격 */
const RACK_GAP = 0.25;

/**
 * 표준 8-Ball 삼각 랙.
 * - 8번은 3번째 줄 정중앙
 * - 맨 뒤 줄의 양쪽 끝은 솔리드 1개 + 스트라이프 1개(좌우는 무작위)
 * - 나머지는 무작위
 */
export function createBalls(rand: () => number = Math.random): Ball[] {
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rand);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rand);

  const cornerSolid = solids.pop()!;
  const cornerStripe = stripes.pop()!;
  const [cornerA, cornerB] =
    rand() < 0.5 ? [cornerSolid, cornerStripe] : [cornerStripe, cornerSolid];
  const rest = shuffle([...solids, ...stripes], rand);

  // 행(row) r 에는 r+1 개의 공이 있다. 슬롯 순서: (r, c)
  const layout: number[] = [];
  let ri = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c <= r; c++) {
      if (r === 2 && c === 1) layout.push(8);
      else if (r === 4 && c === 0) layout.push(cornerA);
      else if (r === 4 && c === 4) layout.push(cornerB);
      else layout.push(rest[ri++]);
    }
  }

  const d = BALL_R * 2 + RACK_GAP;
  const dx = (d * Math.sqrt(3)) / 2;
  const balls: Ball[] = [new Ball(0, HEAD_SPOT.x, HEAD_SPOT.y, rand)];

  let idx = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c <= r; c++) {
      const x = FOOT_SPOT.x + r * dx;
      const y = FOOT_SPOT.y + (c - r / 2) * d;
      balls.push(new Ball(layout[idx++], x, y, rand));
    }
  }
  return balls;
}
