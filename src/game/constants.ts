/**
 * 월드 단위 규약: 1 unit ≈ 2.54mm (테이블 플레이 영역 1000 x 500 = 100in x 50in).
 * 원점(0,0)은 펠트(플레이 영역)의 좌상단 모서리이며, 쿠션 코(nose)가 이 사각형의 경계다.
 */
export const TABLE_W = 1000;
export const TABLE_H = 500;
export const BALL_R = 13;

/** 쿠션 고무 두께(시각 + 조 길이 계산) */
export const CUSHION_THICK = 30;
/** 쿠션 바깥 나무 레일 두께 */
export const WOOD_THICK = 46;
/** 플레이 영역 바깥 전체 여백(쿠션 + 나무) */
export const FRAME_MARGIN = CUSHION_THICK + WOOD_THICK;

export const VIEW_W = TABLE_W + FRAME_MARGIN * 2;
export const VIEW_H = TABLE_H + FRAME_MARGIN * 2;

export const HEAD_SPOT = { x: TABLE_W * 0.25, y: TABLE_H / 2 } as const;
export const FOOT_SPOT = { x: TABLE_W * 0.75, y: TABLE_H / 2 } as const;

/** 포켓 지오메트리 */
export const POCKET = {
  /** 코너 쿠션 끝(knuckle)이 모서리에서 떨어진 거리 */
  CORNER_GAP: 38,
  /** 사이드 포켓 입구 반폭 */
  SIDE_HALF_GAP: 31,
  /** 조(jaw)가 레일과 이루는 각도(deg) */
  CORNER_JAW_ANGLE: 45,
  SIDE_JAW_ANGLE: 58,
  /** 너클(쿠션 끝 둥근 부분) 반지름 */
  KNUCKLE_R: 3.5,
  /** 코너 포켓 중심 오프셋(대각선 바깥) / 캡처 반지름 */
  CORNER_OFFSET: 11,
  CORNER_CAPTURE_R: 25,
  /** 사이드 포켓 중심 오프셋(바깥) / 캡처 반지름 */
  SIDE_OFFSET: 15,
  SIDE_CAPTURE_R: 23,
} as const;

/**
 * 물리는 고정 타임스텝으로 진행한다. (렌더 프레임과 분리)
 * 같은 입력이면 같은 결과가 나오므로 봇 시뮬레이션과 실제 플레이가 일치하고,
 * 이후 온라인 대전 동기화에도 그대로 쓸 수 있다.
 */
export const FIXED_DT = 1 / 120;
export const MAX_STEPS_PER_FRAME = 12;

export const PHYSICS = {
  /** 스텝당 최소/최대 서브스텝 수 (요구사항: 최소 8회 이상) */
  MIN_SUBSTEPS: 8,
  MAX_SUBSTEPS: 48,
  /** 한 서브스텝에서 공이 이동할 수 있는 최대 거리 (터널링 방지 기준) */
  MAX_STEP_DISTANCE: BALL_R * 0.2,
  MAX_FRAME_DT: 0.05,

  /** 구름 마찰: 등감속(u/s²) + 점성 감쇠(1/s) */
  ROLL_DECEL: 210,
  ROLL_DAMPING: 0.1,
  /**
   * 미끄럼 마찰 μ·g (u/s²). 접촉점 속도(공 표면이 천에 닿는 점)가 0이 아니면
   * 이 가속도로 속도와 스핀이 서로 맞춰질 때까지 미끄러진다.
   */
  SLIDE_FRICTION: 620,
  /** 접촉점 속도가 이 이하이면 "구르는 중"으로 본다 (u/s) */
  SLIP_EPS: 6,
  /** 사이드 스핀(수직축 회전)이 천 마찰로 줄어드는 비율 (rad/s²) */
  SPIN_DECAY: 22,
  /**
   * 사이드 스핀이 진행 방향을 휘게 하는 정도.
   * dθ/dt = -SWERVE · wz (오른쪽 타점은 진행 방향의 오른쪽으로 휜다).
   * 0.011 이면 회전 총량이 커서 공이 큰 원호를 그리다 되돌아온다(루프). 0.005 는 중간 속도에서 뚜렷하게 휘고 되돌아오지 않는다.
   */
  SWERVE: 0.005,
  /** 쿠션 접선 마찰 (스핀이 없을 때의 기존 감쇠) */
  CUSHION_FRICTION: 0.16,
  /** 사이드 스핀이 쿠션을 미끄러질 때 쓰는 더 큰 마찰. 반사각을 분명히 꺾는다 */
  CUSHION_SPIN_FRICTION: 0.6,
  CUSHION_SLIP_K: 0.2,
  /** 공-공 마찰계수 (스로우와 스핀 전달) */
  BALL_FRICTION: 0.04,
  /** 이 속도 이하이면 완전 정지 (vx = vy = 0) */
  STOP_SPEED: 7,

  BALL_RESTITUTION: 0.95,
  /** 쿠션 반발: 고속일수록 에너지 손실이 커진다 */
  RAIL_RESTITUTION_BASE: 0.86,
  RAIL_RESTITUTION_MIN: 0.66,
  RAIL_RESTITUTION_SPEED_FALLOFF: 12000,
  /** 조(jaw)/너클은 딱딱해서 반발이 작다 */
  JAW_RESTITUTION: 0.55,
  /** 위치 보정 잔여 허용치 */
  POSITION_SLOP: 0.005,

  /** 이 속도 이상 충돌일 때만 이벤트(사운드) 발생 */
  MIN_EVENT_SPEED: 14,
} as const;

/** 타점(스핀) → 큐볼 초기 회전 매핑 */
export const SPIN = {
  /** top = +1 (최대 팔로우) 일 때 구름 회전 대비 배율 증가량 */
  FOLLOW: 1.2,
  /** top = -1 (최대 드로우) 일 때 구름 회전 대비 배율 감소량 (역회전) */
  DRAW: 3.6,
  /** side = ±1 일 때 사이드 스핀 크기 (v/R 배수) */
  SIDE: 1.7,
} as const;

export const SHOT = {
  MAX_SPEED: 2500,
  MIN_SPEED: 60,
  POWER_EXPONENT: 1.4,
  /** 파워 100%에 해당하는 큐 후퇴 거리(월드 단위) */
  MAX_PULL: 170,
  /** 이 파워 미만이면 샷 취소로 간주 */
  MIN_POWER: 0.03,
  /** 백스윙 끝에서 잠깐 멈추는 시간 */
  STRIKE_HOLD: 0.045,
  /** 포워드 스트로크 시간 */
  STRIKE_SWING: 0.09,
  /** hold + swing */
  STRIKE_DURATION: 0.135,
} as const;

/** 번호별 공 색상 (1~7 솔리드, 8 블랙, 9~15 스트라이프 = 1~7과 동색) */
export const BALL_COLORS: Record<number, string> = {
  0: '#f6f3ea',
  1: '#f2c10c',
  2: '#1352b8',
  3: '#d3262b',
  4: '#5a2a8c',
  5: '#f2780c',
  6: '#0c7c42',
  7: '#7c1d24',
  8: '#141414',
};

export function ballColor(id: number): string {
  if (id <= 8) return BALL_COLORS[id];
  return BALL_COLORS[id - 8];
}
