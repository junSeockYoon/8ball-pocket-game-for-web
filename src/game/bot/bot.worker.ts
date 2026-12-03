import { planShot } from './Planner';
import type { BotInput, BotPlan } from './types';

interface Request {
  id: number;
  input: BotInput;
}

export type BotWorkerResponse =
  | { id: number; plan: BotPlan }
  | { id: number; error: string };

// DOM lib 과 WebWorker lib 이 충돌하므로 필요한 부분만 최소 타입으로 선언한다.
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage(message: BotWorkerResponse): void;
};

ctx.onmessage = (e) => {
  const { id, input } = e.data;
  try {
    ctx.postMessage({ id, plan: planShot(input) });
  } catch (err) {
    ctx.postMessage({ id, error: String(err) });
  }
};
