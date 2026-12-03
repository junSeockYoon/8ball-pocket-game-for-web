import {
  BALL_R,
  CUSHION_THICK,
  PHYSICS,
  POCKET,
  TABLE_H,
  TABLE_W,
} from './constants';

/** 충돌용 선분 (쿠션 면 또는 포켓 조) */
export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** 정규화된 선분 방향 */
  ux: number;
  uy: number;
  len: number;
  kind: 'rail' | 'jaw';
  restitution: number;
}

/** 쿠션 끝의 둥근 모서리 */
export interface Knuckle {
  x: number;
  y: number;
  radius: number;
  restitution: number;
}

export interface Pocket {
  index: number;
  x: number;
  y: number;
  /** 공 중심이 이 반경 안으로 들어오면 포켓 입수 */
  radius: number;
  kind: 'corner' | 'side';
}

/** 렌더링용 쿠션 고무 레일 폴리곤 정보 */
export interface RailShape {
  /** 쿠션 코(nose) 양 끝 */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** 바깥 가장자리까지 연장된 조 끝점 */
  jax: number;
  jay: number;
  jbx: number;
  jby: number;
  /** 테이블 바깥쪽 법선 */
  ox: number;
  oy: number;
}

export interface RayHit {
  t: number;
  nx: number;
  ny: number;
  kind: 'rail' | 'jaw' | 'knuckle' | 'pocket';
  /** kind === 'pocket' 일 때 포켓 인덱스 */
  pocketIndex?: number;
}

export class Table {
  readonly width = TABLE_W;
  readonly height = TABLE_H;
  readonly segments: Segment[] = [];
  readonly knuckles: Knuckle[] = [];
  readonly pockets: Pocket[] = [];
  readonly rails: RailShape[] = [];

  constructor() {
    this.build();
  }

  private build(): void {
    const W = this.width;
    const H = this.height;
    const CG = POCKET.CORNER_GAP;
    const SG = POCKET.SIDE_HALF_GAP;
    const cA = POCKET.CORNER_JAW_ANGLE;
    const sA = POCKET.SIDE_JAW_ANGLE;

    // 각 레일: [A, B, 바깥 법선, A끝 각도, B끝 각도]
    this.addRail(CG, 0, W / 2 - SG, 0, 0, -1, cA, sA);
    this.addRail(W / 2 + SG, 0, W - CG, 0, 0, -1, sA, cA);
    this.addRail(CG, H, W / 2 - SG, H, 0, 1, cA, sA);
    this.addRail(W / 2 + SG, H, W - CG, H, 0, 1, sA, cA);
    this.addRail(0, CG, 0, H - CG, -1, 0, cA, cA);
    this.addRail(W, CG, W, H - CG, 1, 0, cA, cA);

    const co = POCKET.CORNER_OFFSET;
    const so = POCKET.SIDE_OFFSET;
    const cr = POCKET.CORNER_CAPTURE_R;
    const sr = POCKET.SIDE_CAPTURE_R;
    const defs: Array<[number, number, number, 'corner' | 'side']> = [
      [-co, -co, cr, 'corner'],
      [W / 2, -so, sr, 'side'],
      [W + co, -co, cr, 'corner'],
      [-co, H + co, cr, 'corner'],
      [W / 2, H + so, sr, 'side'],
      [W + co, H + co, cr, 'corner'],
    ];
    defs.forEach(([x, y, radius, kind], index) =>
      this.pockets.push({ index, x, y, radius, kind }),
    );
  }

  private addRail(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    ox: number,
    oy: number,
    angleA: number,
    angleB: number,
  ): void {
    const len = Math.hypot(bx - ax, by - ay);
    const ux = (bx - ax) / len;
    const uy = (by - ay) / len;

    this.segments.push({
      ax, ay, bx, by, ux, uy, len,
      kind: 'rail',
      restitution: PHYSICS.RAIL_RESTITUTION_BASE,
    });

    const jaw = (ex: number, ey: number, dirX: number, dirY: number, deg: number) => {
      // 레일 끝에서 "레일 반대 방향 + 테이블 바깥" 으로 꺾이는 조
      const th = (deg * Math.PI) / 180;
      const jx = -dirX * Math.cos(th) + ox * Math.sin(th);
      const jy = -dirY * Math.cos(th) + oy * Math.sin(th);
      const jlen = CUSHION_THICK / Math.sin(th);
      const endX = ex + jx * jlen;
      const endY = ey + jy * jlen;
      this.segments.push({
        ax: ex,
        ay: ey,
        bx: endX,
        by: endY,
        ux: jx,
        uy: jy,
        len: jlen,
        kind: 'jaw',
        restitution: PHYSICS.JAW_RESTITUTION,
      });
      this.knuckles.push({
        x: ex,
        y: ey,
        radius: POCKET.KNUCKLE_R,
        restitution: PHYSICS.JAW_RESTITUTION,
      });
      return [endX, endY] as const;
    };

    const [jax, jay] = jaw(ax, ay, ux, uy, angleA);
    const [jbx, jby] = jaw(bx, by, -ux, -uy, angleB);
    this.rails.push({ ax, ay, bx, by, jax, jay, jbx, jby, ox, oy });
  }

  /** 공 중심이 들어간 포켓 인덱스 (없으면 -1) */
  pocketAt(x: number, y: number, extra = 0): number {
    for (const p of this.pockets) {
      const dx = x - p.x;
      const dy = y - p.y;
      const r = p.radius + extra;
      if (dx * dx + dy * dy < r * r) return p.index;
    }
    return -1;
  }

  nearestPocket(x: number, y: number): Pocket {
    let best = this.pockets[0];
    let bd = Infinity;
    for (const p of this.pockets) {
      const d = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /**
   * 반지름 `radius` 인 원(공 중심의 궤적)을 (ox,oy)에서 방향 (dx,dy)(단위벡터)로 쏘았을 때
   * 처음 만나는 쿠션/조/너클/포켓. 가이드라인과 AI 예측에 사용한다.
   */
  raycastCircle(
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    radius: number = BALL_R,
    maxT = 4000,
  ): RayHit | null {
    let best: RayHit | null = null;
    const consider = (
      t: number,
      nx: number,
      ny: number,
      kind: RayHit['kind'],
      pocketIndex?: number,
    ) => {
      if (t >= 0 && t < maxT && (best === null || t < best.t)) {
        best = { t, nx, ny, kind, pocketIndex };
      }
    };

    const circle = (cx: number, cy: number, rho: number, kind: RayHit['kind']) => {
      const px = ox - cx;
      const py = oy - cy;
      const b = px * dx + py * dy;
      const c = px * px + py * py - rho * rho;
      if (c < 0) return; // 이미 내부
      const disc = b * b - c;
      if (disc < 0) return;
      const t = -b - Math.sqrt(disc);
      if (t < 0) return;
      const hx = px + dx * t;
      const hy = py + dy * t;
      consider(t, hx / rho, hy / rho, kind);
    };

    for (const s of this.segments) {
      // 선분을 양쪽으로 radius만큼 평행이동한 두 선분과의 교차
      const nx0 = -s.uy;
      const ny0 = s.ux;
      for (const side of [1, -1]) {
        const nx = nx0 * side;
        const ny = ny0 * side;
        const ax = s.ax + nx * radius;
        const ay = s.ay + ny * radius;
        const ex = s.ux * s.len;
        const ey = s.uy * s.len;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const rx = ax - ox;
        const ry = ay - oy;
        const t = (rx * ey - ry * ex) / den;
        const w = (rx * dy - ry * dx) / den;
        if (w < 0 || w > 1) continue;
        if (dx * nx + dy * ny >= 0) continue; // 들어오는 방향만
        consider(t, nx, ny, s.kind);
      }
      circle(s.ax, s.ay, radius, s.kind);
      circle(s.bx, s.by, radius, s.kind);
    }
    for (const k of this.knuckles) circle(k.x, k.y, radius + k.radius, 'knuckle');
    for (const p of this.pockets) {
      // 포켓은 "공 중심이 캡처 반경에 들어가는" 순간
      const px = ox - p.x;
      const py = oy - p.y;
      const b = px * dx + py * dy;
      const c = px * px + py * py - p.radius * p.radius;
      if (c < 0) continue;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t < 0) continue;
      const hx = px + dx * t;
      const hy = py + dy * t;
      consider(t, hx / p.radius, hy / p.radius, 'pocket', p.index);
    }
    return best;
  }

  /**
   * 반지름 r 인 공을 (x,y)에 놓을 수 있는가?
   * 쿠션 안쪽이고, 조/너클/포켓과 겹치지 않아야 한다. (다른 공과의 겹침은 호출자가 확인)
   */
  isFreeCircle(x: number, y: number, r: number = BALL_R): boolean {
    if (x < r || x > this.width - r || y < r || y > this.height - r) return false;
    if (this.pocketAt(x, y, r) >= 0) return false;
    for (const s of this.segments) {
      const abx = s.ux * s.len;
      const aby = s.uy * s.len;
      let t = ((x - s.ax) * abx + (y - s.ay) * aby) / (s.len * s.len);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - (s.ax + abx * t);
      const dy = y - (s.ay + aby * t);
      if (dx * dx + dy * dy < r * r) return false;
    }
    for (const k of this.knuckles) {
      const rr = r + k.radius;
      if ((x - k.x) ** 2 + (y - k.y) ** 2 < rr * rr) return false;
    }
    return true;
  }
}
