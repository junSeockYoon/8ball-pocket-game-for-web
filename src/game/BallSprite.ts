import { Ball } from './Ball';
import { ballColor } from './constants';
import { clamp } from './math';

const TEX = 64;
/** 번호 원판의 극점 기준 cos 임계값 (클수록 원판이 작다) */
const DISC_COS = 0.84;
const DISC_PLANE_R = Math.sqrt(1 - DISC_COS * DISC_COS);
const STRIPE_HALF = 0.5;

interface Sprite {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  /** orientVersion * 2 + (rotated ? 1 : 0) */
  version: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * 공 한 개를 "구체 셰이더"로 그려 캔버스 스프라이트로 만든다.
 * 공마다 3x3 회전행렬을 갖고 있어서, 굴러갈 때 번호 원판과 줄무늬가 실제로 돌아간다.
 * 조명/하이라이트는 픽셀 단위로 미리 계산(size 가 바뀔 때만)해 프레임 비용을 줄인다.
 */
export class BallSpriteRenderer {
  private pxRadius = 0;
  private size = 0;
  private nx = new Float32Array(0);
  private ny = new Float32Array(0);
  private nz = new Float32Array(0);
  private shade = new Float32Array(0);
  private spec = new Float32Array(0);
  private cov = new Float32Array(0);
  private sprites = new Map<number, Sprite>();
  private digits = new Map<number, Float32Array>();

  /** 스프라이트 한 변(디바이스 픽셀) */
  get spriteSize(): number {
    return this.size;
  }

  /** 공 반지름(디바이스 픽셀)이 바뀌면 호출 */
  configure(pxRadius: number): void {
    const r = Math.max(4, Math.round(pxRadius * 4) / 4);
    if (r === this.pxRadius) return;
    this.pxRadius = r;
    this.sprites.clear();

    const S = Math.ceil(r * 2) + 4;
    this.size = S;
    const n = S * S;
    this.nx = new Float32Array(n);
    this.ny = new Float32Array(n);
    this.nz = new Float32Array(n);
    this.shade = new Float32Array(n);
    this.spec = new Float32Array(n);
    this.cov = new Float32Array(n);

    // 광원: 천장 램프(거의 위 + 살짝 앞)
    let lx = -0.12, ly = -0.28, lz = 0.95;
    let l = Math.hypot(lx, ly, lz);
    lx /= l; ly /= l; lz /= l;
    let hx = lx, hy = ly, hz = lz + 1;
    l = Math.hypot(hx, hy, hz);
    hx /= l; hy /= l; hz /= l;

    const c = S / 2;
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const idx = j * S + i;
        const x = (i + 0.5 - c) / r;
        const y = (j + 0.5 - c) / r;
        const rr = Math.hypot(x, y);
        const cov = clamp((1 - rr) * r + 0.5, 0, 1);
        this.cov[idx] = cov;
        if (cov <= 0) continue;
        let px = x, py = y;
        if (rr > 1) {
          px /= rr;
          py /= rr;
        }
        const pz = Math.sqrt(Math.max(0, 1 - px * px - py * py));
        this.nx[idx] = px;
        this.ny[idx] = py;
        this.nz[idx] = pz;

        const diff = Math.max(0, px * lx + py * ly + pz * lz);
        this.shade[idx] = (0.36 + 0.76 * diff) * (0.8 + 0.2 * Math.pow(pz, 0.6));
        const nh = Math.max(0, px * hx + py * hy + pz * hz);
        this.spec[idx] = Math.pow(nh, 70) * 0.95 + Math.pow(nh, 12) * 0.1;
      }
    }
  }

  /**
   * rotated = true 이면 화면이 테이블을 90° 돌려 그리는 중이므로
   * 공의 회전행렬도 같은 만큼 돌려서(화면 좌표계 기준) 스프라이트를 만든다.
   */
  get(ball: Ball, rotated = false): HTMLCanvasElement {
    let sp = this.sprites.get(ball.id);
    if (!sp) {
      const canvas = document.createElement('canvas');
      canvas.width = this.size;
      canvas.height = this.size;
      const ctx = canvas.getContext('2d')!;
      sp = { canvas, ctx, img: ctx.createImageData(this.size, this.size), version: -1 };
      this.sprites.set(ball.id, sp);
    }
    const key = ball.orientVersion * 2 + (rotated ? 1 : 0);
    if (sp.version !== key) {
      this.shadeBall(ball, sp, rotated);
      sp.version = key;
    }
    return sp.canvas;
  }

  private digitTexture(id: number): Float32Array {
    let tex = this.digits.get(id);
    if (tex) return tex;
    const cv = document.createElement('canvas');
    cv.width = TEX;
    cv.height = TEX;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, TEX, TEX);
    g.fillStyle = '#000';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const text = String(id);
    let font = 46;
    g.font = `800 ${font}px "Segoe UI", Arial, sans-serif`;
    const maxW = TEX * 0.78;
    const w = g.measureText(text).width;
    if (w > maxW) {
      font = Math.floor((font * maxW) / w);
      g.font = `800 ${font}px "Segoe UI", Arial, sans-serif`;
    }
    g.fillText(text, TEX / 2, TEX / 2 + font * 0.06);
    const data = g.getImageData(0, 0, TEX, TEX).data;
    tex = new Float32Array(TEX * TEX);
    for (let i = 0; i < tex.length; i++) tex[i] = data[i * 4 + 3] / 255;
    this.digits.set(id, tex);
    return tex;
  }

  private sampleDigit(tex: Float32Array, u: number, v: number): number {
    // u,v ∈ [-1,1] → 텍스처 좌표
    const fx = (u * 0.5 + 0.5) * (TEX - 1);
    const fy = (v * 0.5 + 0.5) * (TEX - 1);
    if (fx < 0 || fy < 0 || fx > TEX - 1 || fy > TEX - 1) return 0;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(TEX - 1, x0 + 1);
    const y1 = Math.min(TEX - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = tex[y0 * TEX + x0] * (1 - tx) + tex[y0 * TEX + x1] * tx;
    const b = tex[y1 * TEX + x0] * (1 - tx) + tex[y1 * TEX + x1] * tx;
    return a * (1 - ty) + b * ty;
  }

  private shadeBall(ball: Ball, sp: Sprite, rotated: boolean): void {
    const S = this.size;
    const out = sp.img.data;
    const m = ball.orient;
    // 화면 90° 회전: 화면 = (월드y, -월드x, z) → 행렬의 0,1행을 교체
    const m0 = rotated ? m[3] : m[0], m1 = rotated ? m[4] : m[1], m2 = rotated ? m[5] : m[2];
    const m3 = rotated ? -m[0] : m[3], m4 = rotated ? -m[1] : m[4], m5 = rotated ? -m[2] : m[5];
    const m6 = m[6], m7 = m[7], m8 = m[8];

    const [cr, cg, cb] = hexToRgb(ballColor(ball.id));
    const isCue = ball.isCue;
    const isStripe = ball.isStripe;
    const digit = isCue ? null : this.digitTexture(ball.id);
    const WHITE = 244;

    const n = S * S;
    for (let idx = 0; idx < n; idx++) {
      const o = idx * 4;
      const cov = this.cov[idx];
      if (cov <= 0) {
        out[o + 3] = 0;
        continue;
      }
      const px = this.nx[idx];
      const py = this.ny[idx];
      const pz = this.nz[idx];

      // 화면 → 공 로컬 좌표 (orient 의 전치)
      const lx = m0 * px + m3 * py + m6 * pz;
      const ly = m1 * px + m4 * py + m7 * pz;
      const lz = m2 * px + m5 * py + m8 * pz;

      let r: number, g: number, b: number;

      if (isCue) {
        r = cr; g = cg; b = cb;
        // 큐볼 회전 확인용 작은 점 6개
        const dmax = Math.max(Math.abs(lx), Math.abs(ly), Math.abs(lz));
        if (dmax > 0.9962) {
          const t = clamp((dmax - 0.9962) / 0.0015, 0, 1);
          r += (186 - r) * t;
          g += (60 - g) * t;
          b += (60 - b) * t;
        }
      } else {
        r = cr; g = cg; b = cb;
        if (isStripe) {
          const e = clamp((Math.abs(ly) - STRIPE_HALF) / 0.03 + 0.5, 0, 1);
          r += (WHITE - r) * e;
          g += (WHITE - g) * e;
          b += (WHITE - b) * e;
        }
        const az = Math.abs(lz);
        if (az > DISC_COS - 0.01) {
          const w = clamp((az - DISC_COS) / 0.02 + 0.5, 0, 1);
          r += (WHITE - r) * w;
          g += (WHITE - g) * w;
          b += (WHITE - b) * w;
          if (w > 0 && digit) {
            const u = (lz > 0 ? lx : -lx) / DISC_PLANE_R;
            const v = ly / DISC_PLANE_R;
            const d = this.sampleDigit(digit, u, v) * w;
            if (d > 0) {
              r += (18 - r) * d;
              g += (18 - g) * d;
              b += (18 - b) * d;
            }
          }
        }
      }

      const sh = this.shade[idx];
      const sp2 = this.spec[idx] * 255;
      out[o] = clamp(r * sh + sp2, 0, 255);
      out[o + 1] = clamp(g * sh + sp2, 0, 255);
      out[o + 2] = clamp(b * sh + sp2, 0, 255);
      out[o + 3] = cov * 255;
    }
    sp.ctx.putImageData(sp.img, 0, 0);
  }
}
