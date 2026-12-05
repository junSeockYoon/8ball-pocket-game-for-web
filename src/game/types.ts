import type { Difficulty } from './bot/types';
import type { PlayerIndex, RulesState } from './Rules';

export type GamePhase =
  | 'menu'
  | 'aiming'
  | 'pulling'
  | 'striking'
  | 'rolling'
  | 'placing'
  | 'gameover';

export type GameMode = 'bot' | 'local' | 'online' | 'practice' | 'trick';

export interface GameConfig {
  mode: GameMode;
  difficulty: Difficulty;
  /** 온라인 대결에서 내 플레이어 번호 (호스트 0, 참가자 1) */
  me?: PlayerIndex;
  /** 트릭샷 챌린지 id (daily-… 포함) */
  challengeId?: string;
}

/** UI용 트릭샷 진행 정보 */
export interface ChallengeStatus {
  id: string;
  title: string;
  desc: string;
  maxShots: number;
  targets: number[];
  /** 아직 안 넣은 타깃 */
  remaining: number[];
}

export interface ReplayStatus {
  /** 전체 리플레이 가능 여부 */
  canPlayAll: boolean;
  /** 마지막 샷만 다시보기 가능 */
  canPlayLast: boolean;
  /** 지금 재생 중 */
  playing: boolean;
  index: number;
  total: number;
}

export interface Notice {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'foul' | 'win';
}

/** React UI가 구독하는 불변 스냅샷 */
export interface GameSnapshot {
  phase: GamePhase;
  /** 0..1 */
  power: number;
  /** 포켓에 들어간 공 번호(큐볼 제외, 들어간 순서) */
  pocketed: number[];
  shots: number;
  muted: boolean;
  config: GameConfig;
  rules: RulesState;
  playerNames: [string, string];
  /** 현재 차례가 봇이며 샷을 준비 중인가 */
  botTurn: boolean;
  /** 온라인 대결에서 상대(또는 끊긴 연결) 때문에 내가 조작할 수 없는 차례인가 */
  remoteTurn: boolean;
  /** 온라인 연결 상태 (온라인 대결이 아니면 off) */
  netStatus: 'off' | 'connected' | 'lost';
  /** 재대결 요청 여부 */
  rematchMine: boolean;
  rematchTheirs: boolean;
  notice: Notice | null;
  endReason: string | null;
  lastShot: ShotReport | null;
  /** 볼 인 핸드에서 현재 큐볼 위치에 놓을 수 있는가 */
  placeValid: boolean;
  /** 터치에서 테이블을 확대해서 보고 있는가 */
  zoomed: boolean;
  /** 큐볼 타점 (side: 좌/우, top: 위/아래, 단위 원 안) */
  spin: { side: number; top: number };
  /** 이어할 수 있는 저장본이 있으면 그 샷 수 (없으면 null) */
  resumeShots: number | null;
  /** 트릭샷 챌린지 (해당 모드일 때만) */
  challenge: ChallengeStatus | null;
  /** 리플레이 상태 */
  replay: ReplayStatus;
}

/** 한 번의 샷에서 발생한 사건 기록 — 룰 판정의 입력 */
export interface ShotReport {
  /** 큐볼이 처음 접촉한 공 번호 (접촉 없으면 null) */
  firstContact: number | null;
  /** 이번 샷에서 포켓에 들어간 공 번호 (큐볼 = 0 포함, 들어간 순서) */
  pocketed: number[];
  /** 쿠션/조에 닿은 총 횟수 */
  cushionHits: number;
  /** 쿠션에 한 번이라도 닿은 공 번호(중복 없음, 큐볼 포함) */
  cushionBallIds: number[];
  /** 큐볼의 첫 접촉 이후 쿠션에 닿았거나 포켓에 공이 들어갔는가 */
  cushionAfterContact: boolean;
}
