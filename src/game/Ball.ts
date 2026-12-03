import { BALL_R } from './constants';

export type BallState = 'active' | 'pocketed';

export class Ball {
  readonly id: number;
  readonly radius = BALL_R;

  x: number;
  y: number;
  vx = 0;
  vy = 0;

  /**
   * 각속도(rad/s), 테이블 좌표계 (x 오른쪽, y 아래, z 화면 쪽).
   * 미끄럼 없이 구를 때는 wy = vx/R, wx = -vy/R. wz 는 사이드 스핀(수직축 회전).
   */
  wx = 0;
  wy = 0;
  wz = 0;

  state: BallState = 'active';
  pocketIndex = -1;
  /** 포켓에 들어간 시각(엔진 clock, 초) — 낙하 애니메이션용 */
  pocketedAt = 0;

  /** 공 로컬 좌표 → 화면(view) 좌표 회전행렬 (row-major 3x3). 구르기 표현에 사용 */
  readonly orient = new Float64Array(9);
  /** orient가 바뀔 때마다 증가 (스프라이트 캐시 무효화용) */
  orientVersion = 0;
  /** false 이면 회전행렬 갱신을 건너뛴다 (봇 시뮬레이션용) */
  trackRoll = true;
  private rollCounter = 0;

  constructor(id: number, x: number, y: number, rand: () => number = Math.random) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.resetOrientation(rand);
  }

  get isCue(): boolean {
    return this.id === 0;
  }
  get isEight(): boolean {
    return this.id === 8;
  }
  get isSolid(): boolean {
    return this.id >= 1 && this.id <= 7;
  }
  get isStripe(): boolean {
    return this.id >= 9 && this.id <= 15;
  }
  get active(): boolean {
    return this.state === 'active';
  }
  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }
  /** 이동 중이거나, 제자리에서 스핀으로 미끄러지는 중인가 */
  get moving(): boolean {
    return this.vx !== 0 || this.vy !== 0 || this.wx !== 0 || this.wy !== 0;
  }

  /** 속도와 스핀을 모두 0으로 */
  halt(): void {
    this.vx = 0;
    this.vy = 0;
    this.wx = 0;
    this.wy = 0;
    this.wz = 0;
  }

  /** 번호가 정면을 향하도록 하되 약간의 무작위 회전을 준다 */
  resetOrientation(rand: () => number = Math.random): void {
    const phi = rand() * Math.PI * 2;
    const tilt = (rand() - 0.5) * 0.7;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    // M = Rx(tilt) * Rz(phi)
    const m = this.orient;
    m[0] = cp;
    m[1] = -sp;
    m[2] = 0;
    m[3] = ct * sp;
    m[4] = ct * cp;
    m[5] = -st;
    m[6] = st * sp;
    m[7] = st * cp;
    m[8] = ct;
    this.orientVersion++;
  }

  /**
   * 각속도 (wx, wy, wz) 로 dt 초 동안 회전한 만큼 회전행렬을 갱신한다.
   * 미끄럼 없이 구를 때는 구의 정면 극점이 이동 방향을 향해 돌아간다.
   */
  spinBy(dt: number): void {
    const w = Math.hypot(this.wx, this.wy, this.wz);
    if (w < 1e-9) return;
    const theta = w * dt;
    const kx = this.wx / w;
    const ky = this.wy / w;
    const kz = this.wz / w;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const t = 1 - c;

    // R = c I + s [k]x + t k k^T
    const r00 = c + t * kx * kx;
    const r01 = t * kx * ky - s * kz;
    const r02 = t * kx * kz + s * ky;
    const r10 = t * kx * ky + s * kz;
    const r11 = c + t * ky * ky;
    const r12 = t * ky * kz - s * kx;
    const r20 = t * kx * kz - s * ky;
    const r21 = t * ky * kz + s * kx;
    const r22 = c + t * kz * kz;

    const m = this.orient;
    const m0 = m[0], m1 = m[1], m2 = m[2];
    const m3 = m[3], m4 = m[4], m5 = m[5];
    const m6 = m[6], m7 = m[7], m8 = m[8];

    m[0] = r00 * m0 + r01 * m3 + r02 * m6;
    m[1] = r00 * m1 + r01 * m4 + r02 * m7;
    m[2] = r00 * m2 + r01 * m5 + r02 * m8;
    m[3] = r10 * m0 + r11 * m3 + r12 * m6;
    m[4] = r10 * m1 + r11 * m4 + r12 * m7;
    m[5] = r10 * m2 + r11 * m5 + r12 * m8;
    m[6] = r20 * m0 + r21 * m3 + r22 * m6;
    m[7] = r20 * m1 + r21 * m4 + r22 * m7;
    m[8] = r20 * m2 + r21 * m5 + r22 * m8;

    this.orientVersion++;
    if (++this.rollCounter >= 512) {
      this.rollCounter = 0;
      this.orthonormalize();
    }
  }

  /** 부동소수 오차 누적 방지 (열 단위 Gram-Schmidt) */
  private orthonormalize(): void {
    const m = this.orient;
    // 열 벡터 c0, c1, c2
    let c0x = m[0], c0y = m[3], c0z = m[6];
    let l = Math.hypot(c0x, c0y, c0z);
    c0x /= l; c0y /= l; c0z /= l;

    let c1x = m[1], c1y = m[4], c1z = m[7];
    const d = c1x * c0x + c1y * c0y + c1z * c0z;
    c1x -= d * c0x; c1y -= d * c0y; c1z -= d * c0z;
    l = Math.hypot(c1x, c1y, c1z);
    c1x /= l; c1y /= l; c1z /= l;

    const c2x = c0y * c1z - c0z * c1y;
    const c2y = c0z * c1x - c0x * c1z;
    const c2z = c0x * c1y - c0y * c1x;

    m[0] = c0x; m[3] = c0y; m[6] = c0z;
    m[1] = c1x; m[4] = c1y; m[7] = c1z;
    m[2] = c2x; m[5] = c2y; m[8] = c2z;
  }
}
