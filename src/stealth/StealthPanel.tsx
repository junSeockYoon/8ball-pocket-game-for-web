import type { FakePref, StealthController } from './useStealth';

const PREFS: Array<{ id: FakePref; label: string }> = [
  { id: 'sheet', label: '스프레드시트' },
  { id: 'terminal', label: '터미널' },
  { id: 'random', label: '랜덤' },
];

/** 메뉴 안의 회사 모드 설정 */
export function StealthPanel({ stealth }: { stealth: StealthController }) {
  const { enabled } = stealth;
  return (
    <div
      className={`mt-6 rounded-2xl border p-3 transition ${
        enabled ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-white/5'
      }`}
    >
      <button
        role="switch"
        aria-checked={enabled}
        onClick={() => stealth.setEnabled(!enabled)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span>
          <span className="block text-sm font-bold text-white">회사 모드</span>
          <span className="block text-[11px] leading-snug text-slate-400">
            무채색 차트 화면 · 탭 이름 위장 · 소리 끔 · 보스 키로 가짜 화면
          </span>
        </span>
        <span
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${
            enabled ? 'bg-emerald-500' : 'bg-slate-600'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
              enabled ? 'left-[22px]' : 'left-0.5'
            }`}
          />
        </span>
      </button>

      {enabled && (
        <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
          <div>
            <div className="mb-1.5 text-[11px] font-semibold tracking-widest text-slate-400">가짜 화면</div>
            <div className="grid grid-cols-3 gap-1.5">
              {PREFS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => stealth.setPref(p.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-bold transition ${
                    stealth.pref === p.id
                      ? 'border-emerald-400/80 bg-emerald-500/20 text-white'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={stealth.autoHide}
              onChange={(e) => stealth.setAutoHide(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            창을 벗어나면(Alt+Tab, 탭 전환) 자동으로 가리기
          </label>

          <ul className="space-y-0.5 text-[11px] leading-snug text-slate-400">
            <li>
              가리기/풀기: <b className="text-slate-200">Esc</b> · <b className="text-slate-200">`</b> ·{' '}
              <b className="text-slate-200">마우스 휠 클릭</b>
            </li>
            <li>
              폰: <b className="text-slate-200">왼쪽 위 모서리를 빠르게 3번 탭</b>
            </li>
            <li>가려진 동안 게임은 멈추고, 풀면 그 자리에서 이어집니다</li>
          </ul>
        </div>
      )}
    </div>
  );
}
