import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameEngine } from '../game';

export type FakeKind = 'sheet' | 'terminal';
export type FakePref = FakeKind | 'random';

interface Stored {
  enabled: boolean;
  pref: FakePref;
  autoHide: boolean;
}

const KEY = 'pool8.stealth';

export const FAKE_TITLE: Record<FakeKind, string> = {
  sheet: '2026 Q3 매출 현황 - Google Sheets',
  terminal: 'bash — ~/work/web-app',
};

const FAVICON: Record<FakeKind, string> = {
  sheet:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='6' y='3' width='20' height='26' rx='3' fill='%2323a566'/%3E%3Cpath d='M10 12h12M10 17h12M10 22h12M16 12v12' stroke='white' stroke-width='1.6'/%3E%3C/svg%3E",
  terminal:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='3' y='5' width='26' height='22' rx='3' fill='%23202225'/%3E%3Cpath d='M8 12l5 4-5 4M15 21h8' stroke='%2339d353' stroke-width='2' fill='none' stroke-linecap='round'/%3E%3C/svg%3E",
};

function load(): Stored {
  let s: Stored = { enabled: false, pref: 'sheet', autoHide: true };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) s = { ...s, ...(JSON.parse(raw) as Partial<Stored>) };
  } catch {
    /* ignore */
  }
  // 주소에 ?work 또는 #work 가 있으면 처음부터 회사 모드로 연다
  const url = new URL(window.location.href);
  if (url.searchParams.has('work') || url.hash === '#work') s.enabled = true;
  return s;
}

function save(s: Stored): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function pickFake(pref: FakePref): FakeKind {
  if (pref !== 'random') return pref;
  return Math.random() < 0.5 ? 'sheet' : 'terminal';
}

export interface StealthController {
  enabled: boolean;
  /** 지금 가짜 업무 화면이 덮여 있는가 */
  hidden: boolean;
  pref: FakePref;
  /** 실제로 보여줄 가짜 화면 */
  fake: FakeKind;
  autoHide: boolean;
  setEnabled: (on: boolean) => void;
  setPref: (pref: FakePref) => void;
  setAutoHide: (on: boolean) => void;
  toggleHidden: () => void;
}

/**
 * 회사 모드: 보스 키로 가짜 업무 화면 전환, 탭 제목/파비콘 위장, 포커스를 잃으면 자동 숨김,
 * 숨겨진 동안 게임 일시정지 + 소리 끔, 무채색 차트 스킨.
 */
export function useStealth(engine: GameEngine): StealthController {
  const [stored, setStored] = useState<Stored>(load);
  const [hidden, setHidden] = useState(false);
  const [fake, setFake] = useState<FakeKind>(() => pickFake(stored.pref));
  const original = useRef<{ title: string; icon: string | null } | null>(null);

  const update = useCallback((patch: Partial<Stored>) => {
    setStored((prev) => {
      const next = { ...prev, ...patch };
      save(next);
      return next;
    });
  }, []);

  const setEnabled = useCallback(
    (on: boolean) => {
      update({ enabled: on });
      if (on) {
        // 회사에서는 소리부터 끈다 (필요하면 직접 켠다)
        engine.setMuted(true);
        setFake(pickFake(stored.pref));
      } else {
        setHidden(false);
      }
    },
    [engine, stored.pref, update],
  );

  const setPref = useCallback(
    (pref: FakePref) => {
      update({ pref });
      setFake(pickFake(pref));
    },
    [update],
  );

  const setAutoHide = useCallback((on: boolean) => update({ autoHide: on }), [update]);
  const toggleHidden = useCallback(() => setHidden((h) => !h), []);

  const { enabled, autoHide } = stored;

  // 회사 모드로 시작하면 소리부터 끈다
  useEffect(() => {
    if (enabled) engine.setMuted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // 엔진: 스킨, 일시정지
  useEffect(() => {
    engine.setSkin(enabled ? 'chart' : 'classic');
  }, [engine, enabled]);

  useEffect(() => {
    engine.setSuspended(enabled && hidden);
    return () => engine.setSuspended(false);
  }, [engine, enabled, hidden]);

  // 탭 제목 / 파비콘 위장
  useEffect(() => {
    if (!original.current) {
      const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
      original.current = { title: '8-Ball Pool', icon: link ? link.href : null };
    }
    const orig = original.current;
    let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (enabled) {
      document.title = FAKE_TITLE[fake];
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = FAVICON[fake];
    } else {
      document.title = orig.title;
      if (link) {
        if (orig.icon) link.href = orig.icon;
        else link.remove();
      }
    }
  }, [enabled, fake]);

  // 보스 키 / 가운데 클릭 / 포커스 잃음
  useEffect(() => {
    if (!enabled) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Backquote') {
        e.preventDefault();
        setHidden((h) => !h);
      }
    };
    const onAux = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        setHidden((h) => !h);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault(); // 가운데 클릭 자동 스크롤 방지
    };
    const hideNow = () => {
      if (autoHide) setHidden(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hideNow();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('auxclick', onAux);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('blur', hideNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('auxclick', onAux);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('blur', hideNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, autoHide]);

  return {
    enabled,
    hidden: enabled && hidden,
    pref: stored.pref,
    fake,
    autoHide,
    setEnabled,
    setPref,
    setAutoHide,
    toggleHidden,
  };
}
