import { Ball } from './Ball';
import { BallSpriteRenderer } from './BallSprite';
import { ballColor, BALL_R, FOOT_SPOT, FRAME_MARGIN, VIEW_H, VIEW_W } from './constants';
import {
  drawBridgeHand,
  drawDiamondHints,
  drawLampOverlay,
  Effects,
} from './Effects';
import { GuideResult } from './Guide';
import { clamp, easeInQuad } from './math';
import { Table } from './Table';
import { FRAME_RADIUS, roundRect, SkinId, TableLayer } from './TableLayer';

export type { SkinId };

/** 배경색에 따라 읽기 쉬운 글자색 */
function textColorFor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? '#14181d' : '#ffffff';
}

export interface CueState {
  /** 큐볼 중심 */
  x: number;
  y: number;
  /** 샷 방향(라디안). 큐대는 반대편에 놓인다 */
  angle: number;
  /** 큐볼 중심에서 큐 팁까지의 거리 */
  gap: number;
  alpha: number;
}

export interface RenderState {
  balls: Ball[];
  /** 물리 시계(초) — 포켓 낙하 애니메이션 기준 */
  physicsTime: number;
  /** 연출용 실시간 시계(초) */
  clock: number;
  guide: GuideResult | null;
  guideAlpha: number;
  cue: CueState | null;
  /** 볼 인 핸드로 큐볼을 놓는 중이면 큐볼 위치와 유효 여부 */
  placing: { x: number; y: number; valid: boolean } | null;
  effects?: Effects | null;
  /** 브리지 손 표시 (조준/풀링) */
  showBridge?: boolean;
  /** 다이아몬드 뱅크 힌트 */
  diamondHint?: boolean;
}

const POCKET_FALL_TIME = 0.34;
const CUE_LENGTH = 560;

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layer = new TableLayer();
  private readonly sprites = new BallSpriteRenderer();
  private shadowSprite: HTMLCanvasElement | null = null;

  private dpr = 1;
  private cssW = 0;
  private cssH = 0;
  /** 테이블 전체가 화면에 들어가는 배율 */
  private fitScale = 1;
  private scale = 1;
  private offX = 0;
  private offY = 0;
  private pxScale = 1;
  private builtScale = 0;
  private camZoom = 1;
  private camFocus: { x: number; y: number } | null = null;
  /**
   * 세로로 긴 화면(휴대폰 세로)에서는 테이블을 반시계 90° 돌려 그린다.
   * 브레이크(랙) 쪽이 위, 헤드 쪽이 아래. 화면에 꽉 차서 공이 훨씬 커진다.
   */
  private rotated = false;
  private skin: SkinId = 'classic';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly table: Table,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    if (cssW <= 0 || cssH <= 0) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);

    this.rotated = cssH > cssW * 1.02;
    const fit = this.rotated ? 0.985 : 0.965;
    this.fitScale = Math.min((cssW * fit) / this.footW(), (cssH * fit) / this.footH());
    this.applyCamera();
    this.rebuildLayer();
  }

  setSkin(skin: SkinId): void {
    if (this.skin === skin) return;
    this.skin = skin;
    this.rebuildLayer();
  }

  /** 화면에 실제로 차지하는 테이블(프레임 포함) 가로/세로 — 월드 단위 */
  private footW(): number {
    return this.rotated ? VIEW_H : VIEW_W;
  }
  private footH(): number {
    return this.rotated ? VIEW_W : VIEW_H;
  }

  /** 월드 좌표 → 화면 발자국 좌표(프레임 좌상단 기준, 월드 단위) */
  private toFoot(wx: number, wy: number): { u: number; v: number } {
    const vx = wx + FRAME_MARGIN;
    const vy = wy + FRAME_MARGIN;
    return this.rotated ? { u: vy, v: VIEW_W - vx } : { u: vx, v: vy };
  }

  /** 지금 화면이 테이블을 돌려 그리는 중인가 */
  get isRotated(): boolean {
    return this.rotated;
  }

  /**
   * zoom > 1 이면 focus(월드 좌표)를 화면 가운데로 당겨 공을 크게 본다.
   * 입력 좌표 변환도 같은 카메라를 쓴다.
   */
  setCamera(zoom: number, focus: { x: number; y: number } | null): void {
    const next = focus ? zoom : 1;
    const same =
      next === this.camZoom &&
      (focus === null) === (this.camFocus === null) &&
      (focus === null ||
        (this.camFocus !== null && focus.x === this.camFocus.x && focus.y === this.camFocus.y));
    this.camZoom = next;
    this.camFocus = focus;
    if (same && next === 1) return;
    this.applyCamera();
    if (Math.abs(this.pxScale - this.builtScale) > 0.08) this.rebuildLayer();
  }

  private applyCamera(): void {
    const zoom = this.camFocus ? this.camZoom : 1;
    this.scale = this.fitScale * zoom;
    this.pxScale = this.scale * this.dpr;

    const viewW = this.footW() * this.scale;
    const viewH = this.footH() * this.scale;
    if (!this.camFocus || zoom <= 1) {
      this.offX = (this.cssW - viewW) / 2;
      this.offY = (this.cssH - viewH) / 2;
      return;
    }

    const f = this.toFoot(this.camFocus.x, this.camFocus.y);
    let offX = this.cssW / 2 - f.u * this.scale;
    let offY = this.cssH / 2 - f.v * this.scale;
    if (viewW > this.cssW) offX = clamp(offX, this.cssW - viewW, 0);
    else offX = (this.cssW - viewW) / 2;
    if (viewH > this.cssH) offY = clamp(offY, this.cssH - viewH, 0);
    else offY = (this.cssH - viewH) / 2;
    this.offX = offX;
    this.offY = offY;
  }

  private rebuildLayer(): void {
    if (this.pxScale <= 0) return;
    this.builtScale = this.pxScale;
    this.layer.build(this.table, this.pxScale, this.skin);
    this.sprites.configure(BALL_R * this.pxScale);
    this.buildShadowSprite();
  }

  /** 브라우저 클라이언트 좌표 → 월드 좌표 (0,0 = 펠트 좌상단) */
  clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    this.applyCamera();
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const u = (px - this.offX) / this.scale;
    const v = (py - this.offY) / this.scale;
    if (this.rotated) {
      return { x: VIEW_W - v - FRAME_MARGIN, y: u - FRAME_MARGIN };
    }
    return { x: u - FRAME_MARGIN, y: v - FRAME_MARGIN };
  }

  private buildShadowSprite(): void {
    const size = Math.ceil(BALL_R * 3.6 * this.pxScale);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d')!;
    const r = size / 2;
    // 천장 램프: 그림자가 공 바로 아래·약간 바깥으로 짧고 진하게
    const grad = g.createRadialGradient(r, r * 0.92, r * 0.15, r, r, r);
    grad.addColorStop(0, 'rgba(0,0,0,0.7)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    this.shadowSprite = c;
  }

  render(s: RenderState): void {
    const ctx = this.ctx;
    const dpr = this.dpr;
    if (this.cssW === 0) return;
    this.applyCamera();
    const px = this.pxScale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // 테이블 프레임(view) 좌표계: 회전 모드에서는 -90° 회전 + 이동
    const rot = this.rotated;
    const setView = (): void => {
      if (rot) {
        ctx.setTransform(0, -px, px, 0, this.offX * dpr, (this.offY + VIEW_W * this.scale) * dpr);
      } else {
        ctx.setTransform(px, 0, 0, px, this.offX * dpr, this.offY * dpr);
      }
    };

    // 테이블 무게감: 바닥 타원 그림자 + 드롭 섀도
    if (this.skin === 'classic') {
      ctx.save();
      setView();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(VIEW_W / 2, VIEW_H + 18, VIEW_W * 0.42, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.72)';
      ctx.shadowBlur = 48 * dpr;
      ctx.shadowOffsetY = 22 * dpr;
      ctx.fillStyle = '#000';
      setView();
      roundRect(ctx, 0, 0, VIEW_W, VIEW_H, FRAME_RADIUS);
      ctx.fill();
      ctx.restore();
    }
    setView();
    ctx.drawImage(this.layer.canvas, 0, 0, VIEW_W, VIEW_H);

    // 월드 좌표계 (view 좌표계에서 프레임 두께만큼 이동)
    setView();
    ctx.translate(FRAME_MARGIN, FRAME_MARGIN);

    if (s.effects) s.effects.drawRack(ctx, FOOT_SPOT.x, FOOT_SPOT.y);
    if (s.effects) s.effects.drawUnderBalls(ctx);
    this.drawBallShadows(s);
    if (s.guide && s.guideAlpha > 0.01) this.drawGuide(s);
    this.drawBalls(s);
    if (s.effects) s.effects.drawOverBalls(ctx, this.rotated);
    if (s.placing) this.drawPlacing(s);
    if (s.cue && s.cue.alpha > 0.01) {
      if (s.showBridge) drawBridgeHand(ctx, s.cue.x, s.cue.y, s.cue.angle, s.cue.gap, s.cue.alpha);
      this.drawCue(s.cue);
    }

    // 천장 램프 오버레이 (공·큐 위 분위기)
    drawLampOverlay(ctx, this.skin);
  }

  /** 볼 인 핸드: 큐볼 주변의 점선 링 (놓을 수 있으면 초록, 아니면 빨강) */
  private drawPlacing(s: RenderState): void {
    const p = s.placing!;
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(s.clock * 6);
    ctx.save();
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -s.clock * 18;
    ctx.strokeStyle = p.valid
      ? `rgba(110,255,170,${0.65 + pulse * 0.3})`
      : `rgba(255,90,90,${0.65 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, BALL_R + 5 + pulse * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // --------------------------------------------------------------- balls
  private drawBallShadows(s: RenderState): void {
    const ctx = this.ctx;
    const sh = this.shadowSprite;
    if (!sh || this.skin === 'chart') return;
    const size = sh.width / this.pxScale;
    // 천장 램프: 그림자는 공 바로 아래 (회전 모드에서도 월드 기준 하방)
    const ox = this.rotated ? -1.2 : 0.8;
    const oy = this.rotated ? 0.8 : 2.6;
    for (const b of s.balls) {
      let alpha = 1;
      let scale = 1;
      let x = b.x;
      let y = b.y;
      if (!b.active) {
        const t = (s.physicsTime - b.pocketedAt) / POCKET_FALL_TIME;
        if (t >= 1) continue;
        alpha = 1 - t;
        scale = 1 - 0.4 * t;
        const p = this.table.pockets[b.pocketIndex];
        const k = easeInQuad(clamp(t, 0, 1)) * 0.85;
        x += (p.x - b.x) * k;
        y += (p.y - b.y) * k;
      }
      ctx.globalAlpha = alpha;
      const w = size * scale;
      ctx.drawImage(sh, x + ox - w / 2, y + oy - w / 2, w, w);
    }
    ctx.globalAlpha = 1;
  }

  private drawBalls(s: RenderState): void {
    const ctx = this.ctx;
    const px = this.pxScale;

    // 포켓에 떨어지는 공은 아래에, 정상 공은 위에
    const falling: Ball[] = [];
    const active: Ball[] = [];
    for (const b of s.balls) {
      if (b.active) active.push(b);
      else if (s.physicsTime - b.pocketedAt < POCKET_FALL_TIME) falling.push(b);
    }

    for (const b of falling) {
      const t = clamp((s.physicsTime - b.pocketedAt) / POCKET_FALL_TIME, 0, 1);
      const p = this.table.pockets[b.pocketIndex];
      const k = easeInQuad(t) * 0.85;
      const x = b.x + (p.x - b.x) * k;
      const y = b.y + (p.y - b.y) * k;
      const sc = 1 - 0.42 * t;
      if (this.skin === 'chart') {
        this.drawChartBall(b, x, y, sc, 1 - t * t * 0.95);
        continue;
      }
      const sprite = this.sprites.get(b, this.rotated);
      const w = (sprite.width / px) * sc;
      ctx.globalAlpha = 1 - t * t * 0.95;
      this.drawSprite(sprite, x, y, w);
      // 빨려 들어가며 어두워지는 효과
      ctx.globalAlpha = t * 0.85;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(x, y, (BALL_R * sc) * 0.98, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const b of active) {
      if (this.skin === 'chart') {
        this.drawChartBall(b, b.x, b.y, 1, 1);
        continue;
      }
      const sprite = this.sprites.get(b, this.rotated);
      const w = sprite.width / px;
      this.drawSprite(sprite, b.x, b.y, w);
    }
  }

  /** 회사 모드: 번호가 적힌 평평한 점 (솔리드=채움, 스트라이프=테두리만) */
  private drawChartBall(b: Ball, x: number, y: number, scale: number, alpha: number): void {
    const ctx = this.ctx;
    const r = BALL_R * scale;
    const color = ballColor(b.id);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (this.rotated) ctx.rotate(Math.PI / 2);

    ctx.beginPath();
    ctx.arc(0, 0, r - 1, 0, Math.PI * 2);
    let label = '#ffffff';
    if (b.isCue) {
      ctx.fillStyle = '#e6e9ee';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#9aa4b2';
      ctx.stroke();
    } else if (b.isStripe) {
      ctx.fillStyle = '#1b2027';
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = color;
      ctx.stroke();
      label = '#e6e9ee';
    } else if (b.isEight) {
      ctx.fillStyle = '#0e1114';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#8b949e';
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.stroke();
      label = textColorFor(color);
    }

    if (!b.isCue) {
      ctx.fillStyle = label;
      ctx.font = `700 ${Math.max(6, Math.round(r * 0.92))}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.id), 0, 0.5);
    }
    ctx.restore();
  }

  /** 스프라이트는 항상 화면 기준 정방향으로 그린다 (회전 모드에서는 반대로 돌려 상쇄) */
  private drawSprite(sprite: HTMLCanvasElement, x: number, y: number, w: number): void {
    const ctx = this.ctx;
    if (!this.rotated) {
      ctx.drawImage(sprite, x - w / 2, y - w / 2, w, w);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(sprite, -w / 2, -w / 2, w, w);
    ctx.restore();
  }

  // --------------------------------------------------------------- guide
  private drawGuide(s: RenderState): void {
    const g = s.guide!;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = s.guideAlpha;
    ctx.lineCap = 'round';

    // 큐볼 진행 방향 점선 (마칭 앤츠)
    ctx.setLineDash([7, 9]);
    ctx.lineDashOffset = -s.clock * 24;
    ctx.strokeStyle = 'rgba(255,255,255,0.78)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(g.path[0].x, g.path[0].y);
    for (let i = 1; i < g.path.length; i++) ctx.lineTo(g.path[i].x, g.path[i].y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (g.hit === 'ball' && g.target) {
      // 고스트 볼
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(g.endX, g.endY, BALL_R - 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 목적구 하이라이트 링
      ctx.strokeStyle = 'rgba(255,236,160,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(g.target.x, g.target.y, BALL_R + 2.6, 0, Math.PI * 2);
      ctx.stroke();

      // 목적구 예상 방향선 (짧은 실선 + 끝점)
      const ex = g.target.x + g.targetLineX;
      const ey = g.target.y + g.targetLineY;
      ctx.strokeStyle = 'rgba(255,230,140,0.95)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(g.target.x, g.target.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,230,140,0.95)';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // 큐볼 꺾임 방향선
      if (g.cueLineX !== 0 || g.cueLineY !== 0) {
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(g.endX, g.endY);
        ctx.lineTo(g.endX + g.cueLineX, g.endY + g.cueLineY);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    } else if (g.hit === 'cushion') {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(g.endX, g.endY, BALL_R - 0.6, 0, Math.PI * 2);
      ctx.stroke();
      if (g.bouncePath.length > 1) {
        ctx.setLineDash([4, 7]);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(g.bouncePath[0].x, g.bouncePath[0].y);
        for (let i = 1; i < g.bouncePath.length; i++) {
          ctx.lineTo(g.bouncePath[i].x, g.bouncePath[i].y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (s.diamondHint) drawDiamondHints(ctx, g.endX, g.endY, s.guideAlpha);
    } else if (g.hit === 'pocket') {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(g.endX, g.endY, BALL_R - 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ----------------------------------------------------------------- cue
  private drawCue(cue: CueState): void {
    const ctx = this.ctx;
    const px = this.pxScale;
    const g = cue.gap;
    const L = CUE_LENGTH;

    ctx.save();
    ctx.globalAlpha = cue.alpha;
    ctx.translate(cue.x, cue.y);
    ctx.rotate(cue.angle + Math.PI);

    if (this.skin === 'chart') {
      // 회귀선처럼 보이는 얇은 선
      ctx.lineCap = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#8b949e';
      ctx.beginPath();
      ctx.moveTo(g + 6, 0);
      ctx.lineTo(g + L * 0.7, 0);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#58a6ff';
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g + 6, 0);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const wTip = 5.2;
    const wJoint = 8.6;
    const wButt = 13.5;
    const xFerrule = g + 4;
    const xShaft = g + 20;
    const xJoint = g + L * 0.6;
    const xEnd = g + L;

    // 전체 실루엣 + 그림자
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 7 * px;
    ctx.shadowOffsetX = 5 * px;
    ctx.shadowOffsetY = 8 * px;
    ctx.fillStyle = '#c9a063';
    this.taperPath(g, xEnd, wTip, wButt);
    ctx.fill();
    ctx.restore();

    // 샤프트 (메이플)
    this.paintTaper(g, xJoint, wTip, wJoint, ['#ecd3a0', '#d2a967']);
    // 팁(초크) / 페룰
    this.paintTaper(g, xFerrule, wTip, wTip + 0.2, ['#5b90c8', '#3a6ea6']);
    this.paintTaper(xFerrule, xShaft, wTip + 0.2, wTip + 0.6, ['#f7f4ec', '#d9d4c4']);
    // 조인트 링
    this.paintTaper(xJoint - 1.5, xJoint + 2.5, wJoint, wJoint + 0.3, ['#e8c76a', '#a8802b']);
    // 버트 (다크 우드)
    this.paintTaper(xJoint + 2.5, xEnd, wJoint + 0.3, wButt, ['#3a251a', '#1c110b']);
    // 버트 장식 띠
    for (const f of [0.18, 0.2, 0.62]) {
      const x = xJoint + (xEnd - xJoint) * f;
      const w = wJoint + (wButt - wJoint) * f;
      this.paintTaper(x, x + 2, w, w, ['#d9b25c', '#a07b2b']);
    }
    // 버트 끝 캡
    this.paintTaper(xEnd - 5, xEnd, wButt, wButt, ['#0d0806', '#0d0806']);
    ctx.restore();
  }

  private taperPath(x0: number, x1: number, w0: number, w1: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x0, -w0 / 2);
    ctx.lineTo(x1, -w1 / 2);
    ctx.lineTo(x1, w1 / 2);
    ctx.lineTo(x0, w0 / 2);
    ctx.closePath();
  }

  /** 길이 방향 색 그라데이션 + 단면 원통 음영으로 테이퍼 조각을 칠한다 */
  private paintTaper(
    x0: number,
    x1: number,
    w0: number,
    w1: number,
    colors: [string, string],
  ): void {
    const ctx = this.ctx;
    const gx = ctx.createLinearGradient(x0, 0, x1, 0);
    gx.addColorStop(0, colors[0]);
    gx.addColorStop(1, colors[1]);
    ctx.fillStyle = gx;
    this.taperPath(x0, x1, w0, w1);
    ctx.fill();

    const wMax = Math.max(w0, w1);
    const gy = ctx.createLinearGradient(0, -wMax / 2, 0, wMax / 2);
    gy.addColorStop(0, 'rgba(255,255,255,0.38)');
    gy.addColorStop(0.35, 'rgba(255,255,255,0.05)');
    gy.addColorStop(0.7, 'rgba(0,0,0,0.12)');
    gy.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = gy;
    this.taperPath(x0, x1, w0, w1);
    ctx.fill();
  }
}
