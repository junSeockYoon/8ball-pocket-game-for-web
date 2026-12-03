import type { PlayerIndex, RulesState } from '../Rules';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface BotBall {
  id: number;
  x: number;
  y: number;
}

/** 워커로 보내는 직렬화 가능한 입력 */
export interface BotInput {
  /** 테이블 위의 활성 공들 (큐볼 포함 가능) */
  balls: BotBall[];
  /** true 면 큐볼을 원하는 곳에 놓고 칠 수 있다 */
  ballInHand: boolean;
  rules: RulesState;
  /** 봇이 몇 번째 플레이어인가 */
  me: PlayerIndex;
  difficulty: Difficulty;
  seed: number;
  /** 탐색 제한 시간(ms) — 생략하면 난이도 기본값 */
  timeBudgetMs?: number;
}

export interface BotPlan {
  /** 샷 방향(라디안) — 난이도별 오차가 이미 반영됨 */
  angle: number;
  speed: number;
  /** 0..1 (GameEngine 의 파워) */
  power: number;
  /** 큐볼 타점 (포지션 플레이용 팔로우/드로우) */
  spin: { side: number; top: number };
  /** 볼 인 핸드일 때 큐볼을 놓을 위치 */
  placement: { x: number; y: number } | null;
  /** 디버그: 선택한 샷의 평가 점수 / 시뮬레이션 횟수 */
  score: number;
  evaluated: number;
}
