import {
  CUSHION_THICK,
  FRAME_MARGIN,
  HEAD_SPOT,
  FOOT_SPOT,
  TABLE_H,
  TABLE_W,
  VIEW_H,
  VIEW_W,
} from './constants';
import { createRng } from './math';
import { Table } from './Table';

/** 프레임 모서리 둥글기 */
export const FRAME_RADIUS = 34;

/** classic: 우드 테이블 / chart: 회사 모드용 무채색 산점도 */
export type SkinId = 'classic' | 'chart';

/**
 * 변하지 않는 테이블(우드 프레임, 펠트, 쿠션, 다이아몬드, 포켓)을 오프스크린 캔버스에 한 번만 그린다.
 * 월드 좌표계: (0,0) = 펠트 좌상단, 단위는 월드 유닛.
 */
export class TableLayer {
  readonly canvas = document.createElement('canvas');

  build(table: Table, pxScale: number, skin: SkinId = 'classic'): void {
    const cv = this.canvas;
    cv.width = Math.max(1, Math.ceil(VIEW_W * pxScale));
    cv.height = Math.max(1, Math.ceil(VIEW_H * pxScale));
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(pxScale, 0, 0, pxScale, FRAME_MARGIN * pxScale, FRAME_MARGIN * pxScale);

    if (skin === 'chart') {
      this.drawChart(ctx, table);
      return;
    }

    this.drawWood(ctx);
    this.drawFelt(ctx, table, pxScale);
    this.drawCushions(ctx, table, pxScale);
    this.drawDiamonds(ctx);
    this.drawPockets(ctx, table);
  }

  // --------------------------------------------------------------- chart
  /** 회사 모드: 어두운 분석 대시보드의 산점도처럼 보이는 테이블 */
  private drawChart(ctx: CanvasRenderingContext2D, table: Table): void {
    const M = FRAME_MARGIN;
    const W = TABLE_W;
    const H = TABLE_H;
    const g = CUSHION_THICK;

    // 카드
    ctx.save();
    roundRect(ctx, -M, -M, W + 2 * M, H + 2 * M, 12);
    ctx.fillStyle = '#1c2128';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#30363d';
    ctx.stroke();
    ctx.restore();

    // 플롯 영역 + 격자
    ctx.fillStyle = '#14181d';
    ctx.fillRect(-g, -g, W + 2 * g, H + 2 * g);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.beginPath();
    for (let x = 100; x < W; x += 100) {
      ctx.moveTo(x, -g);
      ctx.lineTo(x, H + g);
    }
    for (let y = 100; y < H; y += 100) {
      ctx.moveTo(-g, y);
      ctx.lineTo(W + g, y);
    }
    ctx.stroke();

    // 헤드 스트링(기준선)과 스팟
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(HEAD_SPOT.x, 0);
    ctx.lineTo(HEAD_SPOT.x, H);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    for (const [sx, sy] of [
      [HEAD_SPOT.x, HEAD_SPOT.y],
      [W / 2, H / 2],
      [FOOT_SPOT.x, FOOT_SPOT.y],
    ]) {
      ctx.beginPath();
      ctx.moveTo(sx - 4, sy);
      ctx.lineTo(sx + 4, sy);
      ctx.moveTo(sx, sy - 4);
      ctx.lineTo(sx, sy + 4);
      ctx.stroke();
    }

    // 쿠션: 납작한 회색 막대
    ctx.lineJoin = 'round';
    for (const r of table.rails) {
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      ctx.lineTo(r.bx, r.by);
      ctx.lineTo(r.jbx, r.jby);
      ctx.lineTo(r.jax, r.jay);
      ctx.closePath();
      ctx.fillStyle = '#2b323b';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#3b434d';
      ctx.stroke();
    }

    // 포켓: 속이 빈 원
    for (const p of table.pockets) {
      const rv = p.radius + (p.kind === 'corner' ? 7 : 5);
      ctx.beginPath();
      ctx.arc(p.x, p.y, rv, 0, Math.PI * 2);
      ctx.fillStyle = '#0a0c0f';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#444c56';
      ctx.stroke();
    }

    // 축 눈금과 제목
    ctx.fillStyle = '#7d8590';
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let x = 0; x <= W; x += 100) ctx.fillText(String(x), x, H + g + 20);
    ctx.textAlign = 'right';
    for (let y = 0; y <= H; y += 100) ctx.fillText(String(y), -g - 12, y);
    ctx.textAlign = 'left';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#9aa4b2';
    ctx.fillText('Scatter · n = 16 · 3Q cohort', -M + 16, -M + 22);
  }

  // ---------------------------------------------------------------- wood
  private drawWood(ctx: CanvasRenderingContext2D): void {
    const M = FRAME_MARGIN;
    const W = TABLE_W;
    const H = TABLE_H;
    const rng = createRng(20240601);

    ctx.save();
    roundRect(ctx, -M, -M, W + 2 * M, H + 2 * M, FRAME_RADIUS);
    const base = ctx.createLinearGradient(-M, -M, W + M, H + M);
    base.addColorStop(0, '#6a3b1c');
    base.addColorStop(0.45, '#57301a');
    base.addColorStop(1, '#3d2012');
    ctx.fillStyle = base;
    ctx.fill();
    ctx.clip();

    // 나뭇결: 상/하 레일은 가로, 좌/우 레일은 세로로
    const bands: Array<[number, number, number, number, boolean]> = [
      [-M, -M, W + 2 * M, M, true],
      [-M, H, W + 2 * M, M, true],
      [-M, -M, M, H + 2 * M, false],
      [W, -M, M, H + 2 * M, false],
    ];
    for (const [bx, by, bw, bh, horizontal] of bands) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, bw, bh);
      ctx.clip();
      const count = horizontal ? 150 : 70;
      for (let i = 0; i < count; i++) {
        const dark = rng() < 0.7;
        ctx.strokeStyle = dark
          ? `rgba(20,8,2,${0.05 + rng() * 0.12})`
          : `rgba(190,120,60,${0.03 + rng() * 0.08})`;
        ctx.lineWidth = 0.3 + rng() * 1.3;
        ctx.beginPath();
        if (horizontal) {
          const y = by + rng() * bh;
          const wob = (rng() - 0.5) * 5;
          ctx.moveTo(bx, y);
          ctx.bezierCurveTo(bx + bw * 0.3, y + wob, bx + bw * 0.65, y - wob, bx + bw, y + wob * 0.4);
        } else {
          const x = bx + rng() * bw;
          const wob = (rng() - 0.5) * 5;
          ctx.moveTo(x, by);
          ctx.bezierCurveTo(x + wob, by + bh * 0.3, x - wob, by + bh * 0.65, x + wob * 0.4, by + bh);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // 광택
    const sheen = ctx.createLinearGradient(-M, -M, W + M, H + M);
    sheen.addColorStop(0, 'rgba(255,230,190,0.16)');
    sheen.addColorStop(0.4, 'rgba(255,230,190,0.02)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-M, -M, W + 2 * M, H + 2 * M);
    ctx.restore();

    // 바깥 베벨
    ctx.save();
    roundRect(ctx, -M + 1, -M + 1, W + 2 * M - 2, H + 2 * M - 2, FRAME_RADIUS - 1);
    ctx.lineWidth = 2;
    const bevel = ctx.createLinearGradient(-M, -M, W + M, H + M);
    bevel.addColorStop(0, 'rgba(255,225,180,0.55)');
    bevel.addColorStop(0.5, 'rgba(255,225,180,0.08)');
    bevel.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.strokeStyle = bevel;
    ctx.stroke();
    ctx.restore();

    // 레일 안쪽 모서리(쿠션이 들어가는 홈)
    const g = CUSHION_THICK;
    ctx.save();
    roundRect(ctx, -g - 2, -g - 2, W + 2 * g + 4, H + 2 * g + 4, 8);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.stroke();
    roundRect(ctx, -g - 4.5, -g - 4.5, W + 2 * g + 9, H + 2 * g + 9, 10);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(255,220,170,0.22)';
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------- felt
  private drawFelt(ctx: CanvasRenderingContext2D, table: Table, pxScale: number): void {
    const W = TABLE_W;
    const H = TABLE_H;
    const g = CUSHION_THICK;
    // 천장 램프 약간 헤드 쪽
    const lx = W * 0.48;
    const ly = H * 0.48;

    ctx.save();
    ctx.beginPath();
    ctx.rect(-g, -g, W + 2 * g, H + 2 * g);
    ctx.clip();

    const felt = ctx.createRadialGradient(lx, ly, 30, lx, ly, W * 0.7);
    felt.addColorStop(0, '#3a96d8');
    felt.addColorStop(0.35, '#2478bc');
    felt.addColorStop(0.7, '#1862a0');
    felt.addColorStop(1, '#0e4578');
    ctx.fillStyle = felt;
    ctx.fillRect(-g, -g, W + 2 * g, H + 2 * g);

    // 펠트 섬유 노이즈
    const noise = makeNoise(160, createRng(99));
    const pattern = ctx.createPattern(noise, 'repeat');
    if (pattern) {
      pattern.setTransform(new DOMMatrix().scale(1 / pxScale));
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = pattern;
      ctx.fillRect(-g, -g, W + 2 * g, H + 2 * g);
      ctx.globalAlpha = 1;
    }

    // 결(nap): 헤드→풋 방향의 미세한 줄무늬
    const napRng = createRng(404);
    ctx.save();
    ctx.globalAlpha = 0.045;
    ctx.strokeStyle = '#041828';
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 90; i++) {
      const y = napRng() * H;
      const wob = (napRng() - 0.5) * 8;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(W * 0.35, y + wob, W * 0.7, y - wob, W, y + wob * 0.3);
      ctx.stroke();
    }
    ctx.restore();

    // 사용감: 스팟·포켓 입구 주변이 약간 바래짐
    const wearRng = createRng(777);
    for (const [sx, sy, rr] of [
      [HEAD_SPOT.x, HEAD_SPOT.y, 55],
      [W / 2, H / 2, 48],
      [FOOT_SPOT.x, FOOT_SPOT.y, 70],
    ] as Array<[number, number, number]>) {
      const wr = ctx.createRadialGradient(sx, sy, 4, sx, sy, rr);
      wr.addColorStop(0, 'rgba(200, 230, 255, 0.10)');
      wr.addColorStop(0.55, 'rgba(160, 200, 230, 0.04)');
      wr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wr;
      ctx.fillRect(sx - rr, sy - rr, rr * 2, rr * 2);
    }
    for (const p of table.pockets) {
      const rr = p.kind === 'corner' ? 92 : 78;
      const faded = ctx.createRadialGradient(p.x, p.y, 18, p.x, p.y, rr);
      faded.addColorStop(0, 'rgba(0,0,0,0)');
      faded.addColorStop(0.35, 'rgba(90, 140, 180, 0.06)');
      faded.addColorStop(0.7, 'rgba(0, 8, 20, 0.12)');
      faded.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = faded;
      ctx.fillRect(p.x - rr, p.y - rr, rr * 2, rr * 2);
      // 입구 쪽 미세 스크래치
      ctx.save();
      ctx.globalAlpha = 0.07;
      ctx.strokeStyle = '#9ec8e8';
      ctx.lineWidth = 0.7;
      for (let i = 0; i < 5; i++) {
        const a = wearRng() * Math.PI * 2;
        const r0 = 22 + wearRng() * 28;
        ctx.beginPath();
        ctx.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0);
        ctx.lineTo(p.x + Math.cos(a) * (r0 + 14), p.y + Math.sin(a) * (r0 + 14));
        ctx.stroke();
      }
      ctx.restore();
    }

    // 천장 램프 비네트 (따뜻한 중심 + 어두운 가장자리) — 은은하게
    const vig = ctx.createRadialGradient(lx, ly, W * 0.1, lx, ly, W * 0.7);
    vig.addColorStop(0, 'rgba(255, 240, 210, 0.08)');
    vig.addColorStop(0.35, 'rgba(255, 230, 180, 0.02)');
    vig.addColorStop(0.7, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0, 6, 18, 0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(-g, -g, W + 2 * g, H + 2 * g);

    // 헤드 스트링 / 스팟
    ctx.strokeStyle = 'rgba(255,255,255,0.11)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(HEAD_SPOT.x, 0);
    ctx.lineTo(HEAD_SPOT.x, H);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (const [sx, sy] of [
      [HEAD_SPOT.x, HEAD_SPOT.y],
      [W / 2, H / 2],
      [FOOT_SPOT.x, FOOT_SPOT.y],
    ]) {
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 포켓 주변의 어두운 그림자 (입체감)
    for (const p of table.pockets) {
      const r = p.kind === 'corner' ? 84 : 72;
      const sh = ctx.createRadialGradient(p.x, p.y, 8, p.x, p.y, r);
      sh.addColorStop(0, 'rgba(0,0,0,0.55)');
      sh.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sh;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------- cushions
  private drawCushions(ctx: CanvasRenderingContext2D, table: Table, pxScale: number): void {
    const CT = CUSHION_THICK;
    for (const r of table.rails) {
      ctx.save();

      // 쿠션이 펠트 위에 드리우는 그림자
      ctx.shadowColor = 'rgba(0,0,10,0.5)';
      ctx.shadowBlur = 9 * pxScale;
      ctx.shadowOffsetX = -r.ox * 3.5 * pxScale;
      ctx.shadowOffsetY = -r.oy * 3.5 * pxScale;

      const mx = (r.ax + r.bx) / 2;
      const my = (r.ay + r.by) / 2;
      const grad = ctx.createLinearGradient(mx, my, mx + r.ox * CT, my + r.oy * CT);
      grad.addColorStop(0, '#2279be');
      grad.addColorStop(0.18, '#1a69ad');
      grad.addColorStop(1, '#0c4378');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      ctx.lineTo(r.bx, r.by);
      ctx.lineTo(r.jbx, r.jby);
      ctx.lineTo(r.jax, r.jay);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 외곽/조 라인
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,10,30,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      ctx.lineTo(r.jax, r.jay);
      ctx.lineTo(r.jbx, r.jby);
      ctx.lineTo(r.bx, r.by);
      ctx.stroke();

      // 쿠션 코 하이라이트
      ctx.strokeStyle = 'rgba(190,225,255,0.38)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(r.ax - r.ox * -0.8, r.ay - r.oy * -0.8);
      ctx.lineTo(r.bx - r.ox * -0.8, r.by - r.oy * -0.8);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ------------------------------------------------------------- diamonds
  private drawDiamonds(ctx: CanvasRenderingContext2D): void {
    const W = TABLE_W;
    const H = TABLE_H;
    const off = CUSHION_THICK + (FRAME_MARGIN - CUSHION_THICK) / 2;
    const pts: Array<[number, number]> = [];
    for (let i = 1; i <= 7; i++) {
      if (i === 4) continue;
      const x = (W * i) / 8;
      pts.push([x, -off], [x, H + off]);
    }
    for (let j = 1; j <= 3; j++) {
      const y = (H * j) / 4;
      pts.push([-off, y], [W + off, y]);
    }
    for (const [x, y] of pts) {
      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 2;
      ctx.shadowOffsetY = 1;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(4.6, 0);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(-4.6, 0);
      ctx.closePath();
      const gr = ctx.createLinearGradient(-4, -6, 4, 6);
      gr.addColorStop(0, '#fbf4de');
      gr.addColorStop(0.55, '#d9c9a0');
      gr.addColorStop(1, '#a48d5e');
      ctx.fillStyle = gr;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = 'rgba(40,20,5,0.6)';
      ctx.stroke();
      ctx.restore();
    }
  }

  // -------------------------------------------------------------- pockets
  private drawPockets(ctx: CanvasRenderingContext2D, table: Table): void {
    for (const p of table.pockets) {
      const rv = p.radius + (p.kind === 'corner' ? 7 : 5);

      // 가죽/황동 링
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, rv + 5, 0, Math.PI * 2);
      const ring = ctx.createLinearGradient(p.x - rv, p.y - rv, p.x + rv, p.y + rv);
      ring.addColorStop(0, '#e1bd78');
      ring.addColorStop(0.4, '#7a5a26');
      ring.addColorStop(1, '#2d1d09');
      ctx.fillStyle = ring;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 6;
      ctx.fill();
      ctx.restore();

      // 구멍
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, rv, 0, Math.PI * 2);
      const hole = ctx.createRadialGradient(p.x - rv * 0.25, p.y - rv * 0.3, rv * 0.1, p.x, p.y, rv);
      hole.addColorStop(0, '#000');
      hole.addColorStop(0.7, '#020202');
      hole.addColorStop(1, '#14100c');
      ctx.fillStyle = hole;
      ctx.fill();
      // 안쪽 림 그림자
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.stroke();
      ctx.restore();
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function makeNoise(size: number, rng: () => number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = rng();
    const light = v > 0.5;
    const a = Math.abs(v - 0.5) * 2; // 0..1
    img.data[i * 4] = light ? 255 : 0;
    img.data[i * 4 + 1] = light ? 255 : 10;
    img.data[i * 4 + 2] = light ? 255 : 40;
    img.data[i * 4 + 3] = Math.floor(a * a * 34);
  }
  g.putImageData(img, 0, 0);
  return c;
}

export { roundRect };
