import type { BotWorkerResponse } from './bot.worker';
import { planShot } from './Planner';
import type { BotInput, BotPlan } from './types';

interface Pending {
  resolve: (plan: BotPlan) => void;
  reject: (err: Error) => void;
}

/**
 * 봇 계산을 Web Worker 로 보내 메인 스레드(렌더링)가 끊기지 않게 한다.
 * 워커를 만들 수 없는 환경에서는 메인 스레드에서 실행한다.
 */
export class BotClient {
  private worker: Worker | null = null;
  private failed = false;
  private seq = 0;
  private pending = new Map<number, Pending>();

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.failed || typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<BotWorkerResponse>) => {
        const msg = e.data;
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if ('plan' in msg) p.resolve(msg.plan);
        else p.reject(new Error(msg.error));
      };
      w.onerror = () => {
        // 워커가 죽으면 대기 중인 요청을 메인 스레드 계산으로 대체한다.
        this.failed = true;
        this.worker = null;
        this.pending.forEach((p) => p.reject(new Error('bot worker error')));
        this.pending.clear();
      };
      this.worker = w;
      return w;
    } catch {
      this.failed = true;
      return null;
    }
  }

  plan(input: BotInput): Promise<BotPlan> {
    const w = this.ensureWorker();
    if (!w) {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          try {
            resolve(planShot(input));
          } catch (e) {
            reject(e instanceof Error ? e : new Error(String(e)));
          }
        }, 30);
      });
    }
    const id = ++this.seq;
    return new Promise<BotPlan>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.postMessage({ id, input });
    }).catch(() => planShot(input));
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
