import { Vec2 } from './math';

export interface InputHandlers {
  onMove(world: Vec2): void;
  /** 좌클릭(주 버튼) 누름 */
  onPress(world: Vec2): void;
  /** 좌클릭 뗌 */
  onRelease(world: Vec2): void;
  /** ESC / 우클릭 / 포인터 취소 / 창 포커스 이탈 */
  onCancel(): void;
  /** 어떤 입력이든 첫 사용자 제스처 (오디오 unlock 용) */
  onGesture(): void;
}

/** 캔버스 포인터 입력을 월드 좌표 이벤트로 변환한다 */
export class InputController {
  private disposers: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: InputHandlers,
    private readonly toWorld: (clientX: number, clientY: number) => Vec2,
  ) {}

  attach(): void {
    const c = this.canvas;
    const h = this.handlers;

    const on = <K extends keyof HTMLElementEventMap>(
      el: HTMLElement,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ) => {
      el.addEventListener(type, fn as EventListener);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener));
    };

    on(c, 'pointermove', (e) => {
      h.onMove(this.toWorld(e.clientX, e.clientY));
    });

    on(c, 'pointerdown', (e) => {
      h.onGesture();
      if (e.button === 2) {
        h.onCancel();
        return;
      }
      if (e.button !== 0) return;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* 일부 환경에서 지원 안 함 */
      }
      const w = this.toWorld(e.clientX, e.clientY);
      h.onMove(w);
      h.onPress(w);
    });

    on(c, 'pointerup', (e) => {
      if (e.button !== 0) return;
      if (c.hasPointerCapture?.(e.pointerId)) c.releasePointerCapture(e.pointerId);
      h.onRelease(this.toWorld(e.clientX, e.clientY));
    });

    on(c, 'pointercancel', () => h.onCancel());
    on(c, 'contextmenu', (e) => e.preventDefault());

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') h.onCancel();
    };
    const onBlur = () => h.onCancel();
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    this.disposers.push(() => window.removeEventListener('keydown', onKey));
    this.disposers.push(() => window.removeEventListener('blur', onBlur));
  }

  detach(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}
