import { useEffect, useMemo, useRef, useState } from 'react';
import { FAKE_TITLE, type FakeKind } from './useStealth';

/** 보스 키로 덮는 가짜 업무 화면 */
export function FakeScreen({ kind }: { kind: FakeKind }) {
  return (
    <div className="fixed inset-0 z-[70] cursor-default select-none overflow-hidden bg-white">
      {kind === 'sheet' ? <FakeSheet /> : <FakeTerminal />}
    </div>
  );
}

/** 터치 화면용: 왼쪽 위 모서리를 빠르게 3번 두드리면 가짜 화면을 켜고 끈다 */
export function CornerTap({ onTrigger }: { onTrigger: () => void }) {
  const taps = useRef<number[]>([]);
  return (
    <div
      aria-hidden
      className="fixed left-0 top-0 z-[80] h-14 w-14"
      onPointerDown={() => {
        const now = performance.now();
        taps.current = [...taps.current.filter((t) => now - t < 800), now];
        if (taps.current.length >= 3) {
          taps.current = [];
          onTrigger();
        }
      }}
    />
  );
}

// ------------------------------------------------------------------ sheet
const COLS = ['부서', '항목', '계획 (백만)', '실적 (백만)', '달성률', '전월 대비', '담당자', '상태'];
const COL_W = [110, 130, 110, 110, 90, 90, 100, 90];
const COL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const DEPTS = ['영업1팀', '영업2팀', '마케팅', '운영', '재무', '개발', '고객지원', '물류'];
const ITEMS = ['매출', '영업이익', '신규 계약', '재계약', '광고비 집행', '인건비', '운영비'];
const OWNERS = ['김민수', '이서연', '박지훈', '최유진', '정하늘', '한도윤', '오세린'];
const STATES = ['완료', '진행중', '검토'];

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildRows(): string[][] {
  const rnd = lcg(20260930);
  const rows: string[][] = [];
  for (let i = 0; i < 60; i++) {
    const plan = Math.round(80 + rnd() * 920);
    const actual = Math.round(plan * (0.78 + rnd() * 0.42));
    const rate = (actual / plan) * 100;
    const delta = (rnd() - 0.4) * 18;
    rows.push([
      DEPTS[Math.floor(rnd() * DEPTS.length)],
      ITEMS[Math.floor(rnd() * ITEMS.length)],
      plan.toLocaleString('ko-KR'),
      actual.toLocaleString('ko-KR'),
      `${rate.toFixed(1)}%`,
      `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`,
      OWNERS[Math.floor(rnd() * OWNERS.length)],
      STATES[Math.floor(rnd() * STATES.length)],
    ]);
  }
  return rows;
}

function FakeSheet() {
  const rows = useMemo(buildRows, []);
  const [sel, setSel] = useState({ r: 4, c: 3 });
  const R = rows.length + 1; // 헤더 포함

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
        Enter: [1, 0],
        Tab: [0, 1],
      };
      const m = d[e.key];
      if (!m) return;
      e.preventDefault();
      setSel((s) => ({
        r: Math.max(0, Math.min(R - 1, s.r + m[0])),
        c: Math.max(0, Math.min(COLS.length - 1, s.c + m[1])),
      }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [R]);

  const cell = (r: number, c: number): string => (r === 0 ? COLS[c] : rows[r - 1][c]);
  const cellName = `${COL_LETTERS[sel.c]}${sel.r + 1}`;
  const template = `40px ${COL_W.map((w) => `${w}px`).join(' ')} 1fr`;

  return (
    <div className="flex h-full flex-col font-[Arial,sans-serif] text-[13px] text-[#202124]">
      {/* 제목 줄 */}
      <div className="flex items-center gap-3 px-3 pb-1 pt-2">
        <div className="flex h-9 w-7 items-center justify-center rounded-sm bg-[#23a566] text-white">▤</div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] leading-5">{FAKE_TITLE.sheet.replace(' - Google Sheets', '')}</div>
          <div className="mt-0.5 flex gap-3 text-[12.5px] text-[#444746]">
            {['파일', '수정', '보기', '삽입', '서식', '데이터', '도구', '확장 프로그램', '도움말'].map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
        </div>
        <div className="hidden rounded-full bg-[#c2e7ff] px-5 py-2 text-[13px] font-medium text-[#001d35] sm:block">
          공유
        </div>
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7b5ea7] text-sm text-white">J</div>
      </div>

      {/* 툴바 */}
      <div className="mx-3 mb-1 flex items-center gap-4 rounded-full bg-[#edf2fa] px-4 py-1.5 text-[14px] text-[#444746]">
        <span>↶</span>
        <span>↷</span>
        <span>⎙</span>
        <span className="hidden sm:inline">100%</span>
        <span>₩</span>
        <span>%</span>
        <span className="hidden sm:inline">.0</span>
        <span className="hidden sm:inline">.00</span>
        <span className="font-bold">B</span>
        <span className="italic">I</span>
        <span className="underline">A</span>
        <span className="hidden sm:inline">▦</span>
      </div>

      {/* 수식 입력줄 */}
      <div className="flex items-center border-y border-[#e1e3e1] text-[13px]">
        <div className="w-24 border-r border-[#e1e3e1] px-3 py-1">{cellName}</div>
        <div className="px-3 text-[#80868b]">fx</div>
        <div className="min-w-0 flex-1 truncate border-l border-[#e1e3e1] px-3 py-1">{cell(sel.r, sel.c)}</div>
      </div>

      {/* 격자 */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
        <div
          className="grid sticky top-0 border-b border-[#c0c0c0] bg-[#f8f9fa] text-center text-[12px] text-[#5f6368]"
          style={{ gridTemplateColumns: template }}
        >
          <div className="border-r border-[#e1e3e1] py-0.5" />
          {COLS.map((_, c) => (
            <div
              key={c}
              className={`border-r border-[#e1e3e1] py-0.5 ${sel.c === c ? 'bg-[#d3e3fd] text-[#041e49]' : ''}`}
            >
              {COL_LETTERS[c]}
            </div>
          ))}
          <div />
        </div>
        {Array.from({ length: R + 30 }, (_, r) => (
          <div
            key={r}
            className="grid h-[22px] border-b border-[#e1e3e1]"
            style={{ gridTemplateColumns: template }}
          >
            <div
              className={`border-r border-[#c0c0c0] bg-[#f8f9fa] text-center text-[12px] leading-[22px] text-[#5f6368] ${
                sel.r === r ? 'bg-[#d3e3fd] text-[#041e49]' : ''
              }`}
            >
              {r + 1}
            </div>
            {COLS.map((_, c) => {
              const v = r < R ? cell(r, c) : '';
              const selected = sel.r === r && sel.c === c;
              const num = c >= 2 && c <= 5 && r > 0;
              const rateBad = c === 4 && r > 0 && parseFloat(v) < 90;
              const rateGood = c === 4 && r > 0 && parseFloat(v) >= 100;
              return (
                <div
                  key={c}
                  onPointerDown={() => setSel({ r: Math.min(r, R - 1), c })}
                  className={`overflow-hidden whitespace-nowrap border-r border-[#e1e3e1] px-1.5 leading-[21px] ${
                    r === 0 ? 'bg-[#f1f3f4] font-bold' : ''
                  } ${num ? 'text-right' : ''} ${rateBad ? 'text-[#c5221f]' : ''} ${
                    rateGood ? 'text-[#188038]' : ''
                  } ${selected ? 'relative z-10 outline outline-2 -outline-offset-1 outline-[#1a73e8]' : ''}`}
                >
                  {v}
                </div>
              );
            })}
            <div />
          </div>
        ))}
      </div>

      {/* 시트 탭 */}
      <div className="flex items-center gap-1 border-t border-[#e1e3e1] bg-[#f8f9fa] px-2 py-1 text-[13px]">
        <span className="px-2 text-[#5f6368]">＋</span>
        <span className="rounded-t bg-[#e1ecfb] px-4 py-1.5 font-medium text-[#0b57d0]">Q3 현황</span>
        <span className="px-4 py-1.5 text-[#444746]">Raw</span>
        <span className="px-4 py-1.5 text-[#444746]">Summary</span>
        <span className="hidden px-4 py-1.5 text-[#444746] sm:inline">참고</span>
      </div>
    </div>
  );
}

// --------------------------------------------------------------- terminal
const SCRIPT: Array<{ text: string; cmd?: boolean; pause?: number }> = [
  { text: '$ npm run build', cmd: true, pause: 1200 },
  { text: '> web-app@2.14.0 build' },
  { text: '> tsc -b && vite build' },
  { text: 'vite v5.4.2 building for production...', pause: 900 },
  { text: 'transforming...' },
  { text: '✓ 142 modules transformed.', pause: 1100 },
  { text: 'rendering chunks...' },
  { text: 'computing gzip size...', pause: 700 },
  { text: 'dist/index.html                   0.46 kB │ gzip:   0.30 kB' },
  { text: 'dist/assets/index-4f9a2c1e.css   38.21 kB │ gzip:   7.14 kB' },
  { text: 'dist/assets/index-b83d90aa.js   412.77 kB │ gzip: 131.02 kB' },
  { text: '✓ built in 4.82s', pause: 1600 },
  { text: '' },
  { text: '$ npm test', cmd: true, pause: 1000 },
  { text: ' RUN  v2.0.5 /home/dev/work/web-app', pause: 800 },
  { text: ' ✓ src/api/client.test.ts (12 tests) 84ms' },
  { text: ' ✓ src/store/user.test.ts (9 tests) 41ms' },
  { text: ' ✓ src/utils/format.test.ts (21 tests) 23ms', pause: 700 },
  { text: ' ✓ src/components/Table.test.tsx (14 tests) 312ms' },
  { text: ' ✓ src/components/Filter.test.tsx (8 tests) 198ms', pause: 900 },
  { text: ' ✓ src/hooks/useReport.test.ts (6 tests) 77ms' },
  { text: '' },
  { text: ' Test Files  6 passed (6)' },
  { text: '      Tests  70 passed (70)' },
  { text: '   Duration  3.91s', pause: 1800 },
  { text: '' },
  { text: '$ git status', cmd: true, pause: 900 },
  { text: 'On branch feature/PROJ-2814-report-export' },
  { text: "Your branch is up to date with 'origin/feature/PROJ-2814-report-export'." },
  { text: '' },
  { text: 'nothing to commit, working tree clean', pause: 1800 },
  { text: '' },
  { text: '$ npm run lint', cmd: true, pause: 1000 },
  { text: '> eslint . --max-warnings 0', pause: 1700 },
  { text: '' },
  { text: '✨  Done in 6.12s.', pause: 2000 },
  { text: '' },
];

function FakeTerminal() {
  const [lines, setLines] = useState<Array<{ text: string; cmd?: boolean }>>([
    { text: 'Last login: Thu Dec  3 09:12:44 on ttys001' },
    { text: '' },
  ]);
  const idx = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    const tick = () => {
      const step = SCRIPT[idx.current % SCRIPT.length];
      idx.current++;
      setLines((l) => [...l.slice(-300), { text: step.text, cmd: step.cmd }]);
      timer = window.setTimeout(tick, step.pause ?? 140 + Math.random() * 260);
    };
    timer = window.setTimeout(tick, 500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="flex h-full flex-col bg-[#1e1e1e] font-mono text-[13px] text-[#cccccc]">
      <div className="flex items-center gap-2 border-b border-black/40 bg-[#323233] px-3 py-1.5 text-[12px] text-[#cccccc]">
        <span className="rounded-sm bg-[#1e1e1e] px-3 py-1">{FAKE_TITLE.terminal}</span>
        <span className="text-[#858585]">＋</span>
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-hidden whitespace-pre-wrap px-3 py-2 leading-[1.45]">
        {lines.map((l, i) => (
          <div key={i} className={l.cmd ? 'text-[#e5e5e5]' : ''}>
            {l.cmd && <span className="text-[#23d18b]">dev@workstation </span>}
            {l.cmd && <span className="text-[#3b8eea]">~/work/web-app </span>}
            {l.text.startsWith('$ ') && l.cmd ? l.text : l.text || '\u00a0'}
          </div>
        ))}
        <div>
          <span className="text-[#23d18b]">dev@workstation </span>
          <span className="text-[#3b8eea]">~/work/web-app </span>$ <span className="animate-pulse">▋</span>
        </div>
      </div>
    </div>
  );
}
