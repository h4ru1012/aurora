// '하늘 시험' — only on test servers (SKY_TEST=1): try the sky with any weather, time of day and place.
// Nothing here is saved on the server; the choices stay for this browser tab.
import { CloudSun, FastForward, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { placeNow, useSky, type SkyPlace, type SkyWeather } from '@/components/SkyBanner';
import { useMe } from '@/lib/query';
import { getSkyTest, setSkyTest, useSkyTest } from '@/lib/sky/test';
import { cn } from '@/lib/utils';

const WEATHERS: { label: string; w: SkyWeather }[] = [
  { label: '맑음', w: { cloud: 0.1, rain: 0, snow: 0, fog: 0, name: '맑음', temp: 12 } },
  { label: '구름 조금', w: { cloud: 0.5, rain: 0, snow: 0, fog: 0, name: '구름 조금', temp: 10 } },
  { label: '흐림', w: { cloud: 0.9, rain: 0, snow: 0, fog: 0, name: '흐림', temp: 8 } },
  { label: '비', w: { cloud: 0.95, rain: 1, snow: 0, fog: 0.2, name: '비', temp: 9 } },
  { label: '눈', w: { cloud: 0.95, rain: 0, snow: 1, fog: 0.15, name: '눈', temp: -2 } },
  { label: '안개', w: { cloud: 0.5, rain: 0, snow: 0, fog: 1, name: '안개', temp: 3 } },
  { label: '뇌우', w: { cloud: 0.95, rain: 1, snow: 0, fog: 0.2, name: '뇌우', temp: 18 } },
];

const PLACES: SkyPlace[] = [
  { name: '서울', lat: 37.5665, lon: 126.978, tz: 'Asia/Seoul' },
  { name: '시드니', lat: -33.8688, lon: 151.2093, tz: 'Australia/Sydney' },
  { name: '레이캬비크', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik' },
  { name: '뉴욕', lat: 40.7128, lon: -74.006, tz: 'America/New_York' },
];

/** 10 minutes of sky a second while fast-forwarding. */
const FAST = 600;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'h-8 rounded-full border px-3 text-[12.5px] font-semibold transition-colors',
        on ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong bg-background text-text-2 hover:bg-hover',
      )}
    >
      {children}
    </button>
  );
}

function Panel({ path, onClose }: { path: '/api/sky' | '/api/sky/public'; onClose: () => void }) {
  const t = useSkyTest();
  const sky = useSky(path);
  const tz = sky.data?.place.tz ?? null;
  const [fast, setFast] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), fast ? 100 : 1000);
    return () => window.clearInterval(id);
  }, [fast]);
  useEffect(() => {
    if (!fast) return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const n = performance.now();
      setSkyTest({ shift: getSkyTest().shift + (n - last) * (FAST - 1) });
      last = n;
    }, 100);
    return () => window.clearInterval(id);
  }, [fast]);
  const k = placeNow(now + t.shift, tz);
  const minutes = k.hour * 60 + k.minute;
  const hh = `${String(k.hour).padStart(2, '0')}:${String(k.minute).padStart(2, '0')}`;
  const w = t.weather;
  return (
    <div className="anim-pop w-[min(340px,calc(100vw-24px))] rounded-2xl border border-border bg-background/95 p-4 text-foreground shadow-float backdrop-blur">
      <div className="mb-3 flex items-center gap-2">
        <CloudSun className="size-4 text-link" />
        <div className="flex-1 text-sm font-bold">하늘 시험</div>
        <span className="text-[11px] text-muted-foreground">시험 서버 전용</span>
        <button type="button" onClick={onClose} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-hover">
          <X className="size-4" />
          <span className="sr-only">닫기</span>
        </button>
      </div>

      <div className="mb-1.5 text-[12px] font-semibold text-muted-foreground">날씨</div>
      <div className="flex flex-wrap gap-1.5">
        <Chip on={!w} onClick={() => setSkyTest({ weather: null })}>
          실제
        </Chip>
        {WEATHERS.map((x) => (
          <Chip key={x.label} on={w?.name === x.w.name} onClick={() => setSkyTest({ weather: { ...x.w } })}>
            {x.label}
          </Chip>
        ))}
      </div>
      {w && (
        <label className="mt-2.5 flex items-center gap-3 text-[12px] text-muted-foreground">
          구름 양
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(w.cloud * 100)}
            onChange={(e) => setSkyTest({ weather: { ...w, cloud: Number(e.target.value) / 100 } })}
            className="flex-1 accent-[var(--primary)]"
          />
          <span className="w-9 text-right tabular-nums">{Math.round(w.cloud * 100)}%</span>
        </label>
      )}

      <div className="mb-1.5 mt-4 flex items-center text-[12px] font-semibold text-muted-foreground">
        <span className="flex-1">시각 (하늘이 있는 곳 기준)</span>
        <span className="tabular-nums text-foreground">{hh}</span>
      </div>
      <input
        type="range"
        min={0}
        max={1439}
        step={5}
        value={minutes}
        onChange={(e) => setSkyTest({ shift: t.shift + (Number(e.target.value) - minutes) * 60_000 })}
        className="w-full accent-[var(--primary)]"
      />
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {[
          ['새벽 5시', 5 * 60],
          ['아침 8시', 8 * 60],
          ['낮 1시', 13 * 60],
          ['해질녘', 17 * 60 + 5],
          ['밤 11시', 23 * 60],
        ].map(([label, m]) => (
          <Chip key={label} on={false} onClick={() => setSkyTest({ shift: t.shift + ((m as number) - minutes) * 60_000 })}>
            {label}
          </Chip>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        <Chip on={fast} onClick={() => setFast((f) => !f)}>
          <span className="flex items-center gap-1">
            <FastForward className="size-3.5" /> 빨리 감기 (1초 = 10분)
          </span>
        </Chip>
        <Chip on={false} onClick={() => (setFast(false), setSkyTest({ shift: 0 }))}>
          <span className="flex items-center gap-1">
            <RotateCcw className="size-3.5" /> 지금으로
          </span>
        </Chip>
      </div>

      <div className="mb-1.5 mt-4 text-[12px] font-semibold text-muted-foreground">장소</div>
      <div className="flex flex-wrap gap-1.5">
        <Chip on={!t.place} onClick={() => setSkyTest({ place: null })}>
          실제
        </Chip>
        {PLACES.map((p) => (
          <Chip key={p.name} on={t.place?.name === p.name} onClick={() => setSkyTest({ place: p })}>
            {p.name}
          </Chip>
        ))}
      </div>

      <button
        type="button"
        onClick={() => (setFast(false), setSkyTest({ weather: null, place: null, shift: 0 }))}
        className="mt-4 w-full rounded-lg border border-border-strong py-2 text-[12.5px] font-semibold text-text-2 hover:bg-hover"
      >
        모두 실제로 돌리기
      </button>
    </div>
  );
}

/** The floating button and panel; shows only on a test server, where there is a sky (login page or logged in). */
export function SkyTestPanel() {
  const { data } = useMe();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const t = useSkyTest();
  const login = pathname.startsWith('/login');
  if (!data?.skyTest || (!login && !data.user)) return null;
  const changed = !!(t.weather || t.place || t.shift);
  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+76px)] left-3 z-50 flex flex-col items-start gap-2 lg:bottom-4">
      {open && <Panel path={login ? '/api/sky/public' : '/api/sky'} onClose={() => setOpen(false)} />}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold shadow-float transition-colors',
          changed ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-hover',
        )}
      >
        <CloudSun className="size-4" />
        하늘 시험{changed ? ' · 바꿈' : ''}
      </button>
    </div>
  );
}
