import type { PhysicsEvents } from './PhysicsEngine';
import type { ShotReport } from './types';

export function emptyReport(): ShotReport {
  return {
    firstContact: null,
    pocketed: [],
    cushionHits: 0,
    cushionBallIds: [],
    cushionAfterContact: false,
  };
}

/** 물리 이벤트를 샷 리포트로 모은다. 실제 게임과 봇 시뮬레이터가 같은 기록기를 쓴다. */
export class ShotRecorder {
  report: ShotReport = emptyReport();

  reset(): void {
    this.report = emptyReport();
  }

  readonly events: PhysicsEvents = {
    onBallCollision: (a, b) => {
      if (this.report.firstContact === null && (a.isCue || b.isCue)) {
        this.report.firstContact = a.isCue ? b.id : a.id;
      }
    },
    onCushion: (ball) => {
      const r = this.report;
      r.cushionHits++;
      if (!r.cushionBallIds.includes(ball.id)) r.cushionBallIds.push(ball.id);
      if (r.firstContact !== null) r.cushionAfterContact = true;
    },
    onPocket: (ball) => {
      const r = this.report;
      r.pocketed.push(ball.id);
      if (r.firstContact !== null) r.cushionAfterContact = true;
    },
  };
}
