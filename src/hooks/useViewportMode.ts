import { useEffect, useState } from 'react';

export interface ViewportMode {
  /** 화면이 좁거나 낮아서 크롬을 줄여야 하는가 */
  compact: boolean;
  /** 마우스가 없는 터치 화면인가 */
  touch: boolean;
  /** 가로로 누운 화면인가 (휴대폰 가로 모드에서는 옆 패널 레이아웃을 쓴다) */
  landscape: boolean;
}

/**
 * 휴대폰·태블릿은 조준/파워를 나누고, 좁은 화면은 테이블이 커지도록 크롬을 줄인다.
 * iOS 주소창에 가리지 않게 보이는 높이(visualViewport)를 따라간다.
 */
export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>({ compact: false, touch: false, landscape: true });

  useEffect(() => {
    const compactQ = window.matchMedia('(max-width: 900px), (max-height: 540px)');
    const touchQ = window.matchMedia('(pointer: coarse)');
    const landQ = window.matchMedia('(orientation: landscape)');

    const apply = () => {
      const touch = touchQ.matches;
      const compact = compactQ.matches;
      const landscape = landQ.matches;
      setMode((prev) =>
        prev.touch === touch && prev.compact === compact && prev.landscape === landscape
          ? prev
          : { touch, compact, landscape },
      );
      const vv = window.visualViewport;
      document.documentElement.style.height = touch && vv ? `${vv.height}px` : '';
    };

    apply();
    compactQ.addEventListener('change', apply);
    touchQ.addEventListener('change', apply);
    landQ.addEventListener('change', apply);
    window.visualViewport?.addEventListener('resize', apply);
    window.visualViewport?.addEventListener('scroll', apply);
    return () => {
      compactQ.removeEventListener('change', apply);
      touchQ.removeEventListener('change', apply);
      landQ.removeEventListener('change', apply);
      window.visualViewport?.removeEventListener('resize', apply);
      window.visualViewport?.removeEventListener('scroll', apply);
      document.documentElement.style.height = '';
    };
  }, []);

  return mode;
}
