import { useState, useSyncExternalStore } from 'react';
import { normalizeCode, type OnlineSession } from '../net/OnlineSession';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function inviteLink(code: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

/** 메뉴 안의 온라인 대결(방 만들기 / 코드로 참가) */
export function OnlinePanel({ session }: { session: OnlineSession }) {
  const s = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [input, setInput] = useState('');
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  const copy = async (kind: 'code' | 'link') => {
    if (!s.code) return;
    const ok = await copyText(kind === 'code' ? s.code : inviteLink(s.code));
    if (ok) {
      setCopied(kind);
      window.setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1500);
    }
  };

  const busy = s.status === 'creating' || s.status === 'joining';

  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-sm font-bold text-white">온라인 대결</span>
        <span className="text-[11px] text-slate-400">방 코드로 친구와 1:1</span>
      </div>

      {s.status === 'idle' || s.status === 'error' ? (
        <div className="space-y-2">
          <button
            onClick={() => void session.host()}
            className="w-full rounded-xl bg-violet-500/90 py-2.5 text-sm font-black text-white transition hover:bg-violet-400 active:scale-[0.98]"
          >
            방 만들기
          </button>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (normalizeCode(input).length > 0) void session.join(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(normalizeCode(e.target.value))}
              placeholder="방 코드 입력"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-center text-sm font-bold uppercase tracking-[0.3em] text-white placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-500 focus:border-violet-400/80 focus:outline-none"
            />
            <button
              type="submit"
              disabled={input.length === 0}
              className="rounded-xl border border-violet-400/60 bg-violet-500/15 px-4 py-2 text-sm font-bold text-violet-100 transition enabled:hover:bg-violet-500/25 enabled:active:scale-[0.97] disabled:opacity-40"
            >
              참가
            </button>
          </form>
          {s.status === 'error' && <p className="text-xs text-rose-300">{s.error}</p>}
        </div>
      ) : s.status === 'waiting' && s.code ? (
        <div className="space-y-2 text-center">
          <div className="text-[11px] text-slate-400">친구에게 이 코드를 알려 주세요</div>
          <div className="select-all rounded-xl border border-violet-400/50 bg-violet-500/10 py-2 text-3xl font-black tracking-[0.35em] text-white">
            {s.code}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => void copy('code')}
              className="rounded-lg border border-white/15 bg-white/5 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
            >
              {copied === 'code' ? '복사됨 ✓' : '코드 복사'}
            </button>
            <button
              onClick={() => void copy('link')}
              className="rounded-lg border border-white/15 bg-white/5 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
            >
              {copied === 'link' ? '복사됨 ✓' : '초대 링크 복사'}
            </button>
          </div>
          <div className="flex items-center justify-center gap-2 text-xs text-slate-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
            친구가 들어오면 바로 시작합니다
          </div>
          <button
            onClick={() => session.leave()}
            className="text-xs text-slate-400 underline underline-offset-2 hover:text-slate-200"
          >
            취소
          </button>
        </div>
      ) : (
        <div className="space-y-2 text-center">
          <div className="flex items-center justify-center gap-2 text-sm text-slate-200">
            <span className="h-2 w-2 animate-pulse rounded-full bg-violet-400" />
            {s.status === 'connected'
              ? '연결됨 · 곧 게임이 시작됩니다'
              : busy && s.status === 'creating'
                ? '방을 만드는 중…'
                : `방 ${s.code ?? ''} 에 접속하는 중…`}
          </div>
          {s.status !== 'connected' && (
            <button
              onClick={() => session.leave()}
              className="text-xs text-slate-400 underline underline-offset-2 hover:text-slate-200"
            >
              취소
            </button>
          )}
        </div>
      )}
    </div>
  );
}
