import { BallIcon } from './BallIcon';

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];

interface Props {
  pocketed: number[];
}

/** 포켓된 공 트레이: 들어간 공은 밝게, 남은 공은 흐리게 */
export function PocketedTray({ pocketed }: Props) {
  const has = (id: number) => pocketed.includes(id);
  return (
    <div className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border border-white/10 bg-black/35 px-4 py-2 shadow-[inset_0_2px_10px_rgba(0,0,0,0.5)] backdrop-blur">
      <Group label="SOLIDS" ids={SOLIDS} has={has} />
      <Divider />
      <Group label="8" ids={[8]} has={has} />
      <Divider />
      <Group label="STRIPES" ids={STRIPES} has={has} />
    </div>
  );
}

function Group({ label, ids, has }: { label: string; ids: number[]; has: (id: number) => boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="text-[10px] font-semibold tracking-[0.2em] text-slate-400">{label}</div>
      <div className="flex gap-1.5">
        {ids.map((id) => (
          <BallIcon key={id} id={id} size={28} dim={!has(id)} />
        ))}
      </div>
    </div>
  );
}

function Divider() {
  return <div className="h-9 w-px bg-white/10" />;
}
