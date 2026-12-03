import { useState, useSyncExternalStore } from 'react';
import { GameEngine, GameSnapshot } from '../game';

/** GameEngine 인스턴스 + 불변 스냅샷 구독 */
export function useGameEngine(): { engine: GameEngine; state: GameSnapshot } {
  const [engine] = useState(() => new GameEngine());
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  return { engine, state };
}
