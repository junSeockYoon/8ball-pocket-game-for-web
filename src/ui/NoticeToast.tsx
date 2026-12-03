import { useEffect, useState } from 'react';
import type { Notice } from '../game';

const TONE: Record<Notice['tone'], string> = {
  info: 'border-sky-300/40 from-slate-800/90 to-slate-900/90 text-white',
  good: 'border-emerald-300/50 from-emerald-900/90 to-slate-900/90 text-emerald-50',
  foul: 'border-rose-400/60 from-rose-900/90 to-slate-900/90 text-rose-50',
  win: 'border-amber-300/70 from-amber-700/90 to-slate-900/90 text-amber-50',
};

/** 샷 결과(파울/턴 변경/그룹 배정 등)를 테이블 위에 잠깐 띄운다 */
export function NoticeToast({ notice }: { notice: Notice | null }) {
  const [visibleId, setVisibleId] = useState<number | null>(null);

  useEffect(() => {
    if (!notice) {
      setVisibleId(null);
      return;
    }
    setVisibleId(notice.id);
    if (notice.tone === 'win') return;
    const t = setTimeout(() => setVisibleId((v) => (v === notice.id ? null : v)), 2800);
    return () => clearTimeout(t);
  }, [notice]);

  if (!notice || visibleId !== notice.id) return null;
  const lines = notice.text.split('\n');

  return (
    <div className="pointer-events-none absolute inset-x-0 top-[14%] z-20 flex justify-center">
      <div
        key={notice.id}
        className={`toast-pop rounded-2xl border bg-gradient-to-b px-7 py-3 text-center shadow-[0_14px_40px_rgba(0,0,0,0.6)] backdrop-blur ${TONE[notice.tone]}`}
      >
        {lines.map((l, i) => (
          <div
            key={i}
            className={i === 0 ? 'text-lg font-extrabold tracking-wide' : 'mt-0.5 text-sm font-medium opacity-90'}
          >
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}
