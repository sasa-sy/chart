import { waveNotes } from './elliott';
import { getOverlayClass, registerOverlay, type Coordinate, type OverlayFigure, type OverlayTemplate } from 'klinecharts';
import { badgeTextColor, formatWaveLabel, lineStyles, resolveStyle, rgba } from './drawingStyle';

export interface DrawingTool {
  /** Chart engine overlay name. */
  overlay: string;
  label: string;
  /** KeyboardEvent.code used with Alt. */
  shortcut?: string;
  icon: string;
  /** Toolbar category the tool sits in. */
  group: DrawingGroupId;
  /** Sub-heading inside the category menu. */
  section: string;
  /** Kept for drawings made before, but not offered in the toolbar. */
  hidden?: boolean;
}

export type DrawingGroupId = 'lines' | 'fib' | 'patterns' | 'measure' | 'shapes' | 'text';

export const DRAWING_GROUPS: ReadonlyArray<{
  id: DrawingGroupId;
  label: string;
}> = [
  { id: 'lines', label: '라인' },
  { id: 'fib', label: '피보나치' },
  { id: 'patterns', label: '패턴' },
  { id: 'measure', label: '측정' },
  { id: 'shapes', label: '도형' },
  { id: 'text', label: '텍스트' },
];

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const DRAWING_TOOLS: readonly DrawingTool[] = [
  {
    group: 'lines',
    section: '라인',
    overlay: 'segment',
    label: '추세선',
    shortcut: 'KeyT',
    icon: svg('<path d="M4 19 20 5"/><circle cx="4" cy="19" r="1.6" fill="currentColor"/><circle cx="20" cy="5" r="1.6" fill="currentColor"/>'),
  },
  {
    group: 'lines',
    section: '라인',
    overlay: 'rayLine',
    label: '레이',
    icon: svg('<path d="M4 18 21 6"/><circle cx="4" cy="18" r="1.6" fill="currentColor"/>'),
  },
  {
    group: 'lines',
    section: '라인',
    overlay: 'straightLine',
    label: '연장선',
    icon: svg('<path d="M2 19 22 5"/>'),
  },
  {
    group: 'lines',
    section: '라인',
    overlay: 'horizontalStraightLine',
    label: '수평선',
    shortcut: 'KeyH',
    icon: svg('<path d="M2 12h20"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>'),
  },
  {
    group: 'lines',
    section: '라인',
    overlay: 'horizontalRayLine',
    label: '수평 레이',
    shortcut: 'KeyJ',
    icon: svg('<path d="M6 12h16"/><circle cx="6" cy="12" r="1.6" fill="currentColor"/>'),
  },
  {
    group: 'lines',
    section: '라인',
    overlay: 'verticalStraightLine',
    label: '수직선',
    shortcut: 'KeyV',
    icon: svg('<path d="M12 2v20"/>'),
  },
  {
    group: 'lines',
    section: '채널',
    overlay: 'parallelStraightLine',
    label: '평행 채널',
    shortcut: 'KeyP',
    icon: svg('<path d="M3 16 17 4M7 20 21 8"/>'),
  },
  {
    group: 'fib',
    section: '피보나치',
    overlay: 'fibRetracement',
    label: '피보나치 되돌림',
    shortcut: 'KeyF',
    icon: svg('<path d="M3 5h18M3 10h18M3 14h18M3 19h18" stroke-dasharray="2 2"/><path d="M5 19 19 5"/>'),
  },
  {
    group: 'fib',
    section: '피보나치',
    overlay: 'fibExtension',
    label: '추세 기반 피보나치 확장',
    icon: svg('<path d="M3 5h18M3 10h18M3 14h18M3 19h18" stroke-dasharray="2 2"/><path d="M4 17 9 7 13 13"/>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'headShoulders',
    label: '헤드 앤 숄더',
    icon: svg('<path d="M2 18 6 11 9 15 12 5 15 15 18 11 22 18"/><path d="M4 15h16" stroke-dasharray="2 2"/>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'xabcdPattern',
    label: 'XABCD 패턴',
    icon: svg('<path d="M3 18 7 6 11 14 16 4 21 17z" fill="currentColor" fill-opacity=".15"/><path d="M3 18 11 14M7 6 16 4" stroke-dasharray="2 2"/>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'cypherPattern',
    label: '사이퍼 패턴',
    icon: svg('<path d="M3 17 8 5 12 12 17 3 21 15z" fill="currentColor" fill-opacity=".15"/><text x="14" y="22" font-size="7" fill="currentColor" stroke="none">C</text>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'abcdPattern',
    label: 'ABCD 패턴',
    icon: svg('<path d="M3 18 9 6 14 13 21 3"/><path d="M3 18 14 13M9 6 21 3" stroke-dasharray="2 2"/>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'trianglePattern',
    label: '삼각형 패턴',
    icon: svg('<path d="M3 4 7 19 12 8 16 16 21 11"/><path d="M3 4 21 11 3 21" stroke-dasharray="2 2"/>'),
  },
  {
    group: 'patterns',
    section: '차트 패턴',
    overlay: 'threeDrivesPattern',
    label: '쓰리 드라이브 패턴',
    icon: svg('<path d="M2 20 5 14 7 17 11 9 13 13 18 4 21 8"/>'),
  },
  {
    group: 'patterns',
    section: '엘리어트 파동',
    overlay: 'elliottImpulse',
    label: '엘리어트 충격 파동 (1·2·3·4·5)',
    shortcut: 'KeyE',
    icon: svg('<path d="M2 19 6 11 9 15 15 4 18 9 22 3"/>'),
  },
  {
    group: 'patterns',
    section: '엘리어트 파동',
    overlay: 'elliottCorrection',
    label: '엘리어트 조정 파동 (A·B·C)',
    shortcut: 'KeyA',
    icon: svg('<path d="M3 5 10 16 14 10 21 20"/>'),
  },
  {
    group: 'patterns',
    section: '엘리어트 파동',
    overlay: 'elliottTriangle',
    label: '엘리어트 삼각 파동 (A·B·C·D·E)',
    icon: svg('<path d="M2 4 6 18 10 7 14 15 18 10 22 13"/>'),
  },
  {
    group: 'patterns',
    section: '엘리어트 파동',
    overlay: 'elliottDoubleCombo',
    label: '엘리어트 이중 콤보 파동 (W·X·Y)',
    icon: svg('<path d="M3 5 9 15 14 9 21 20"/><circle cx="9" cy="15" r="1.4" fill="currentColor"/>'),
  },
  {
    group: 'patterns',
    section: '엘리어트 파동',
    overlay: 'elliottTripleCombo',
    label: '엘리어트 삼중 콤보 파동 (W·X·Y·X·Z)',
    icon: svg('<path d="M2 4 6 12 9 8 13 15 16 11 22 20"/>'),
  },
  {
    group: 'measure',
    section: '포지션',
    overlay: 'longPosition',
    label: '매수 포지션',
    shortcut: 'KeyQ',
    icon: svg(
      '<rect x="4" y="4" width="16" height="7" fill="rgba(34,171,148,.35)" stroke="none"/><rect x="4" y="11" width="16" height="6" fill="rgba(242,54,69,.35)" stroke="none"/><path d="M4 11h16"/>',
    ),
  },
  {
    group: 'measure',
    section: '포지션',
    overlay: 'shortPosition',
    label: '매도 포지션',
    icon: svg(
      '<rect x="4" y="4" width="16" height="7" fill="rgba(242,54,69,.35)" stroke="none"/><rect x="4" y="11" width="16" height="6" fill="rgba(34,171,148,.35)" stroke="none"/><path d="M4 11h16"/>',
    ),
  },
  {
    group: 'measure',
    section: '측정',
    overlay: 'priceRange',
    label: '가격 범위',
    shortcut: 'KeyG',
    icon: svg('<path d="M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4"/><path d="M4 4h16M4 20h16" opacity=".5"/>'),
  },
  {
    group: 'shapes',
    section: '도형',
    overlay: 'rectangle',
    label: '사각형',
    shortcut: 'KeyB',
    icon: svg('<rect x="4" y="6" width="16" height="12" rx="1"/>'),
  },
  {
    group: 'shapes',
    section: '도형',
    overlay: 'circle',
    label: '원',
    icon: svg('<circle cx="12" cy="12" r="8"/>'),
  },
  {
    group: 'shapes',
    section: '자유 그리기',
    overlay: 'brush',
    label: '브러시 (누른 채로 그리기)',
    icon: svg('<path d="M4 18c3-1 3-6 6-6s2 5 5 4 3-7 5-8"/>'),
  },
  {
    group: 'shapes',
    section: '자유 그리기',
    overlay: 'path',
    label: '경로 (더블클릭으로 끝내기)',
    icon: svg('<path d="M3 18 9 10 14 14 20 6"/><path d="M16 6h4v4"/>'),
  },
  {
    group: 'shapes',
    section: '자유 그리기',
    overlay: 'polyline',
    label: '폴리라인 (더블클릭으로 닫기)',
    icon: svg('<path d="M4 17 8 6 15 9 20 16z"/>'),
  },
  {
    group: 'shapes',
    section: '자유 그리기',
    overlay: 'curve',
    label: '곡선',
    icon: svg('<path d="M3 18Q12 0 21 18"/>'),
  },
  {
    group: 'shapes',
    section: '화살표',
    overlay: 'arrowUp',
    label: '위쪽 화살표',
    icon: svg('<path d="M12 4 5 12h4v8h6v-8h4z"/>'),
  },
  {
    group: 'shapes',
    section: '화살표',
    overlay: 'arrowDown',
    label: '아래쪽 화살표',
    icon: svg('<path d="M12 20 5 12h4V4h6v8h4z"/>'),
  },
  {
    group: 'text',
    section: '텍스트',
    overlay: 'textNote',
    label: '텍스트',
    shortcut: 'KeyN',
    icon: svg('<path d="M6 6h12M12 6v13M9 19h6"/>'),
  },
  {
    group: 'text',
    section: '텍스트',
    overlay: 'priceLine',
    label: '가격 라벨',
    icon: svg('<path d="M3 14h12"/><path d="M15 10h6v8h-6z"/>'),
  },
  {
    group: 'measure',
    section: '포지션',
    overlay: 'riskReward',
    label: '손익비',
    hidden: true,
    icon: svg(
      '<rect x="4" y="4" width="16" height="7" fill="rgba(34,171,148,.35)" stroke="none"/><rect x="4" y="11" width="16" height="6" fill="rgba(242,54,69,.35)" stroke="none"/><path d="M4 11h16"/>',
    ),
  },
];

const ACCENT = '#2f80ed';

export const STANDARD_FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_COLORS: Record<string, string> = {
  '0': 'rgb(138, 146, 158)',
  '0.236': 'rgb(242, 54, 69)',
  '0.382': 'rgb(255, 152, 0)',
  '0.5': 'rgb(76, 175, 80)',
  '0.618': 'rgb(8, 153, 129)',
  '0.786': 'rgb(47, 128, 237)',
  '1': 'rgb(138, 146, 158)',
};
const FIB_EXTRA_COLORS = ['rgb(156, 39, 176)', 'rgb(233, 30, 99)', 'rgb(0, 188, 212)', 'rgb(205, 220, 57)', 'rgb(121, 85, 72)'];
const FIB_DEFAULTS_KEY = 'kandle.fib.levels';

function fibColor(level: number, i: number): string {
  return FIB_COLORS[String(level)] ?? FIB_EXTRA_COLORS[i % FIB_EXTRA_COLORS.length];
}

/**
 * Level lines, labels and bands of a Fibonacci drawing, styled like TradingView's 모습 tab: one
 * colour or each level's own, background bands, label position and content, font size, extension.
 */
function fibLevelFigures(
  name: string,
  ext: unknown,
  rows: Array<{ level: number; value: number; y: number; color: string }>,
  span: { left: number; right: number },
  width: number,
  precision: number,
): OverlayFigure[] {
  const st = resolveStyle(name, ext);
  const own = (ext as { style?: { color?: string; oneColor?: boolean } } | undefined)?.style;
  const one = own?.oneColor ?? own?.color !== undefined;
  const left = st.extendLeft ? 0 : span.left;
  const right = st.extendRight ? width : span.right;
  const ls = lineStyles(st);
  const toRgba = (c: string, a: number) => {
    if (c.startsWith('#')) {
      const n = parseInt(c.slice(1), 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    }
    return c.replace('rgb(', 'rgba(').replace(')', `, ${a})`);
  };
  const figures: OverlayFigure[] = [];
  const opacity = (st.fillOpacity ?? 6) / 100;
  const font = st.fontSize ?? 11;
  rows.forEach((row, i) => {
    const color = one ? (st.color ?? '#ffffff') : row.color;
    const next = rows[i + 1];
    if (next && st.background !== false && opacity > 0) {
      figures.push({
        type: 'rect',
        ignoreEvent: true,
        attrs: { x: left, y: Math.min(row.y, next.y), width: Math.max(0, right - left), height: Math.abs(next.y - row.y) },
        styles: { style: 'fill', color: toRgba(color, opacity) },
      });
    }
    figures.push({
      type: 'line',
      attrs: { coordinates: [{ x: left, y: row.y }, { x: right, y: row.y }] },
      styles: { ...ls, color },
    });
    const lvl = st.levelFormat === 'percent' ? `${+(row.level * 100).toFixed(2)}%` : `${row.level}`;
    const price = row.value.toFixed(precision);
    const text = st.showLevels !== false && st.showPrices !== false ? `${lvl} (${price})` : st.showLevels !== false ? lvl : st.showPrices !== false ? price : '';
    if (text) {
      const h = st.labelH ?? 'left';
      const v = st.labelV ?? 'top';
      figures.push({
        type: 'text',
        ignoreEvent: true,
        attrs: {
          x: h === 'left' ? left + 4 : h === 'right' ? right - 4 : (left + right) / 2,
          y: v === 'top' ? row.y - 2 : v === 'bottom' ? row.y + 2 : row.y,
          text,
          align: h,
          baseline: v === 'top' ? 'bottom' : v === 'bottom' ? 'top' : 'middle',
        },
        styles: { color, size: font, backgroundColor: v === 'middle' ? 'rgba(19,23,34,0.85)' : 'transparent', paddingLeft: 2, paddingRight: 2, paddingTop: 0, paddingBottom: 0, borderSize: 0 },
      });
    }
  });
  return figures;
}

/** The dashed line through a Fibonacci drawing's points, when its 트렌드라인 is on. */
function fibTrend(name: string, ext: unknown, pts: Array<{ x: number; y: number }>): OverlayFigure[] {
  const st = resolveStyle(name, ext);
  if (st.trend === false) return [];
  const dash = st.trendDash ?? 'dashed';
  return [{
    type: 'line',
    attrs: { coordinates: pts },
    styles: { style: dash === 'solid' ? 'solid' : 'dashed', dashedValue: dash === 'dotted' ? [1, 3] : [6, 4], color: st.trendColor ?? 'rgba(138, 146, 158, 0.8)', size: 1 },
  }];
}

/** One row of TradingView's level grid: the ratio, whether it is drawn, and its colour. */
export interface FibSlot {
  level: number;
  on: boolean;
  color: string;
}

const hexOf = (rgb: string) => {
  const m = rgb.match(/\d+/g);
  return m ? '#' + m.slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : '#787b86';
};

// TradingView's 24 level slots, switched on as in the user's own TradingView settings.
const RETRACE_SLOTS: Array<[number, boolean]> = [
  [0, false], [0.236, true], [0.382, true], [0.5, true], [0.618, true], [0.786, true], [1, true], [1.618, true], [2.618, true], [3.618, true],
  [1.09, false], [1.272, true], [0.886, true], [1.13, false], [1.236, true], [1.382, true], [3, true], [2, true], [4, false], [4.272, false],
  [4.414, false], [4.618, true], [4.764, false],
];
const EXT_SLOTS: Array<[number, boolean]> = [
  [0, true], [0.236, true], [0.382, true], [0.5, true], [0.618, true], [0.786, true], [1, true], [1.618, true], [2.618, true], [3.618, true],
  [4.236, true], [1.272, true], [1.236, true], [1.382, true], [0.884, true], [2, true], [3, false], [3.272, false], [3.414, false], [4, false],
  [4.272, false], [4.414, false], [4.618, false], [4.764, false],
];

const SLOTS_KEY = (name: string) => `kandle.fib.slots.${name}`;

export function sanitizeSlots(raw: unknown): FibSlot[] | null {
  if (!Array.isArray(raw)) return null;
  const out: FibSlot[] = [];
  for (const r of raw) {
    const o = r as Partial<FibSlot>;
    if (typeof o?.level !== 'number' || !Number.isFinite(o.level) || Math.abs(o.level) > 100) continue;
    out.push({ level: o.level, on: o.on !== false, color: typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : hexOf(fibColor(o.level, out.length)) });
  }
  return out.length ? out : null;
}

/** The level grid a new drawing of this tool starts with. */
export function defaultFibSlots(name: string): FibSlot[] {
  try {
    const saved = sanitizeSlots(JSON.parse(window.localStorage.getItem(SLOTS_KEY(name)) ?? 'null'));
    if (saved) return saved;
  } catch {
    /* storage unavailable */
  }
  const base = name === 'fibExtension' ? EXT_SLOTS : RETRACE_SLOTS;
  return base.map(([level, on], i) => ({ level, on, color: hexOf(fibColor(level, i)) }));
}

export function saveDefaultFibSlots(name: string, slots: FibSlot[]): void {
  try {
    window.localStorage.setItem(SLOTS_KEY(name), JSON.stringify(slots));
  } catch {
    /* storage unavailable */
  }
}

/** A drawing's grid: its own, else built from its plain level list (older drawings), else the tool's default. */
export function slotsOf(name: string, ext: unknown): FibSlot[] {
  const e = ext as { fibSlots?: unknown; levels?: number[] } | undefined;
  const own = sanitizeSlots(e?.fibSlots);
  if (own) return own;
  if (e?.levels?.length) return e.levels.map((level, i) => ({ level, on: true, color: hexOf(fibColor(level, i)) }));
  return defaultFibSlots(name);
}

/** Parses "0, 0.382, 0.618, 1.618" into sorted unique levels; null when nothing valid is there. */
export function parseFibLevels(text: string): number[] | null {
  const nums = text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n) && Math.abs(n) <= 100);
  const uniq = [...new Set(nums)].sort((a, b) => a - b);
  return uniq.length > 0 ? uniq : null;
}

/** Levels new Fibonacci drawings start with (the last ones the user saved as default). */
export function defaultFibLevels(): number[] {
  try {
    const raw = window.localStorage.getItem(FIB_DEFAULTS_KEY);
    const parsed = raw ? parseFibLevels(raw) : null;
    if (parsed) return parsed;
  } catch {
    /* storage unavailable */
  }
  return [...STANDARD_FIB_LEVELS];
}

const FIB_LOG_KEY = 'kandle.fib.log';

/** New Fibonacci drawings use log-based levels unless the user turned that off. */
export function defaultFibLog(): boolean {
  try {
    return window.localStorage.getItem(FIB_LOG_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveDefaultFibLog(on: boolean): void {
  try {
    window.localStorage.setItem(FIB_LOG_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

export const STANDARD_FIB_EXT_LEVELS: readonly number[] = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];
const FIB_EXT_DEFAULTS_KEY = 'kandle.fibext.levels';

export function defaultFibExtLevels(): number[] {
  try {
    const raw = window.localStorage.getItem(FIB_EXT_DEFAULTS_KEY);
    const parsed = raw ? parseFibLevels(raw) : null;
    if (parsed) return parsed;
  } catch {
    /* storage unavailable */
  }
  return [...STANDARD_FIB_EXT_LEVELS];
}

export function saveDefaultFibExtLevels(levels: number[]): void {
  try {
    window.localStorage.setItem(FIB_EXT_DEFAULTS_KEY, levels.join(','));
  } catch {
    /* storage unavailable */
  }
}

export function saveDefaultFibLevels(levels: number[]): void {
  try {
    window.localStorage.setItem(FIB_DEFAULTS_KEY, levels.join(','));
  } catch {
    /* storage unavailable */
  }
}

const PERIOD_MS: Record<string, number> = {
  second: 1000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  week: 604_800_000,
};

/** Bars between two timestamps for the chart's current period (data indexes are unreliable off-screen). */
function barsBetween(a: number | undefined, b: number | undefined, period: { type: string; span: number } | null): number {
  if (a === undefined || b === undefined || !period) return 0;
  const unit = PERIOD_MS[period.type];
  if (!unit) return 0;
  return Math.round((b - a) / (unit * period.span));
}

/** Extends the line through a and b to the chart's left and/or right edge. */
function extendLine(a: Coordinate, b: Coordinate, width: number, left: boolean, right: boolean): [Coordinate, Coordinate] {
  if (a.x === b.x) return [a, b];
  const k = (b.y - a.y) / (b.x - a.x);
  const yAt = (x: number) => a.y + k * (x - a.x);
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  return [left ? { x: 0, y: yAt(0) } : l, right ? { x: width, y: yAt(width) } : r];
}

/** Builds an Elliott wave overlay: a polyline through the pivots with a label above highs and below lows. */
/**
 * TradingView's chart patterns (XABCD, Cypher, ABCD, triangle, three drives): click the points in
 * order; legs are joined, harmonic triangles are shaded, and dashed lines carry the leg ratios.
 */
function harmonicPattern(name: string, labels: readonly string[], ratios: ReadonlyArray<[number, number, number, number, number, number]>, fills: ReadonlyArray<[number, number, number]>, extra?: (c: Array<{ x: number; y: number }>, ls: ReturnType<typeof lineStyles>) => OverlayFigure[]) {
  return {
    name,
    totalStep: labels.length + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }: { coordinates: Array<{ x: number; y: number }>; overlay: { extendData: unknown; points: Array<{ value?: number }> } }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle(name, overlay.extendData);
      const ls = lineStyles(st);
      const color = ls.color;
      const c = coordinates;
      const v = overlay.points.map((p) => p.value ?? NaN);
      const figures: OverlayFigure[] = [];
      if (st.fill && (st.fillOpacity ?? 0) > 0) {
        for (const [i, j, k] of fills) {
          if (!c[k]) continue;
          figures.push({ type: 'polygon', ignoreEvent: true, attrs: { coordinates: [c[i], c[j], c[k]] }, styles: { style: 'fill', color: rgba(st.fill, st.fillOpacity ?? 14) } });
        }
      }
      figures.push({ type: 'line', attrs: { coordinates: c }, styles: ls });
      if (extra) figures.push(...extra(c, ls));
      // Ratio of leg (a2-a1) to leg (b2-b1), shown on the dashed line from point p to point q.
      for (const [p, q, a1, a2, b1, b2] of ratios) {
        if (!c[q] || [a1, a2, b1, b2].some((i) => !Number.isFinite(v[i]))) continue;
        const den = Math.abs(v[b2] - v[b1]);
        const ratio = den === 0 ? 0 : Math.abs(v[a2] - v[a1]) / den;
        figures.push({ type: 'line', attrs: { coordinates: [c[p], c[q]] }, styles: { ...ls, style: 'dashed', dashedValue: [4, 4], size: 1 } });
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: { x: (c[p].x + c[q].x) / 2, y: (c[p].y + c[q].y) / 2, text: ratio.toFixed(3), align: 'center', baseline: 'middle' },
          styles: { color: '#ffffff', size: 11, backgroundColor: color, borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 1, paddingBottom: 1 },
        });
      }
      c.forEach((pt, i) => {
        const text = labels[i];
        if (!text) return;
        const prev = c[i - 1] ?? c[i + 1];
        const up = !prev || pt.y <= prev.y;
        figures.push({
          type: 'text',
          attrs: { x: pt.x, y: up ? pt.y - 8 : pt.y + 8, text, align: 'center', baseline: up ? 'bottom' : 'top' },
          styles: { color: '#ffffff', size: 12, weight: 'bold', backgroundColor: color, borderRadius: 3, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2 },
        });
      });
      return figures;
    },
  };
}

function registerHarmonicPatterns(): void {
  // X A B C D: XB carries AB/XA, AC carries BC/AB, BD carries CD/BC, XD carries AD/XA.
  registerOverlay(
    harmonicPattern('xabcdPattern', ['X', 'A', 'B', 'C', 'D'], [[0, 2, 1, 2, 0, 1], [1, 3, 2, 3, 1, 2], [2, 4, 3, 4, 2, 3], [0, 4, 1, 4, 0, 1]], [[0, 1, 2], [2, 3, 4]]) as never,
  );
  // Cypher: C measured against XA (XC/XA), D as a retracement of XC (CD/XC).
  registerOverlay(
    harmonicPattern('cypherPattern', ['X', 'A', 'B', 'C', 'D'], [[0, 2, 1, 2, 0, 1], [1, 3, 0, 3, 0, 1], [0, 4, 3, 4, 0, 3]], [[0, 1, 2], [2, 3, 4]]) as never,
  );
  registerOverlay(harmonicPattern('abcdPattern', ['A', 'B', 'C', 'D'], [[0, 2, 1, 2, 0, 1], [1, 3, 2, 3, 1, 2]], []) as never);
  // Triangle: the lines through A–C and B–D, run on to where they meet.
  registerOverlay(
    harmonicPattern('trianglePattern', ['A', 'B', 'C', 'D'], [], [], (c, ls) => {
      if (c.length < 4) return [];
      const [a, b, cc, d] = c;
      const k1 = cc.x === a.x ? 0 : (cc.y - a.y) / (cc.x - a.x);
      const k2 = d.x === b.x ? 0 : (d.y - b.y) / (d.x - b.x);
      let xEnd = Math.max(cc.x, d.x);
      if (k1 !== k2) {
        const xi = (b.y - a.y + k1 * a.x - k2 * b.x) / (k1 - k2);
        if (xi > xEnd && xi < xEnd + 4 * Math.abs(d.x - a.x + 1)) xEnd = xi;
      }
      const at = (p: { x: number; y: number }, k: number, x: number) => ({ x, y: p.y + k * (x - p.x) });
      return [
        { type: 'polygon', ignoreEvent: true, attrs: { coordinates: [a, at(a, k1, xEnd), at(b, k2, xEnd), b] }, styles: { style: 'fill', color: ls.color.startsWith('#') ? rgba(ls.color, 10) : 'rgba(41,98,255,0.1)' } },
        { type: 'line', attrs: { coordinates: [a, at(a, k1, xEnd)] }, styles: { ...ls, style: 'dashed', dashedValue: [4, 4], size: 1 } },
        { type: 'line', attrs: { coordinates: [b, at(b, k2, xEnd)] }, styles: { ...ls, style: 'dashed', dashedValue: [4, 4], size: 1 } },
      ];
    }) as never,
  );
  // Three drives: start, drive 1, A, drive 2, B, drive 3; the drives and corrections compared.
  registerOverlay(
    harmonicPattern('threeDrivesPattern', ['', 'Drive 1', 'A', 'Drive 2', 'B', 'Drive 3'], [[1, 3, 3, 4, 1, 2], [3, 5, 4, 5, 2, 3]], []) as never,
  );
}

function elliottWave(name: string, labels: readonly string[]) {
  return {
    name,
    totalStep: labels.length + 1,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }: { coordinates: Coordinate[]; overlay: { extendData?: unknown; points: Array<{ value?: number }> } }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle(name, overlay.extendData);
      const color = st.color ?? ACCENT;
      // Measured as the Fibonacci tools measure: in log prices when 피보나치 로그 is on (the default
      // the user set for new Fibonacci drawings), else in prices.
      const prices = overlay.points.slice(0, coordinates.length).map((p) => p.value ?? NaN);
      const values = defaultFibLog() && prices.every((p) => p > 0) ? prices.map(Math.log) : prices;
      const notes = waveNotes(name, values);
      const figures: OverlayFigure[] = [
        {
          type: 'line',
          attrs: { coordinates },
          styles: { ...lineStyles(st, color), size: st.width ?? 2 },
        },
      ];
      coordinates.forEach((c, i) => {
        const prev = coordinates[i - 1] ?? coordinates[i + 1];
        const next = coordinates[i + 1] ?? coordinates[i - 1];
        // Screen y grows downward: a pivot above its neighbours is a high, so label it above.
        const isHigh = !prev || !next ? false : c.y <= prev.y && c.y <= next.y;
        const isLow = !prev || !next ? false : c.y >= prev.y && c.y >= next.y;
        const above = isHigh || (!isLow && i === 0 && next !== undefined && c.y < next.y);
        const broken = st.waveRules !== false ? notes.rules[i] : undefined;
        // Ratio and rule notes sit beyond the label, away from the line.
        const extra: Array<{ text: string; color: string; bg: string }> = [];
        if (st.waveRatios !== false && notes.ratios[i]) extra.push({ text: notes.ratios[i]!, color: '#d1d4dc', bg: 'rgba(19,23,34,0.85)' });
        if (broken) extra.push({ text: `⚠ ${broken}`, color: '#ffffff', bg: '#f23645' });
        extra.forEach((x, k) => {
          const dy = 30 + k * 19;
          figures.push({
            type: 'text',
            ignoreEvent: true,
            attrs: { x: c.x, y: above ? c.y - dy : c.y + dy, text: x.text, align: 'center', baseline: above ? 'bottom' : 'top' },
            styles: { color: x.color, size: 11, backgroundColor: x.bg, borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 1, paddingBottom: 1 },
          });
        });
        const badge = broken ? '#f23645' : color;
        // Labels take clicks too: clicking one selects the wave, as clicking a line does.
        figures.push({
          type: 'text',
          attrs: {
            x: c.x,
            y: above ? c.y - 8 : c.y + 8,
            text: formatWaveLabel(labels[i] ?? '', st.degree),
            align: 'center',
            baseline: above ? 'bottom' : 'top',
          },
          styles: {
            color: badgeTextColor(badge),
            size: 12,
            weight: 'bold',
            backgroundColor: badge,
            borderRadius: 9,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
          },
        });
      });
      return figures;
    },
  };
}

let registered = false;

/** The drawing the user has selected; finished channels show their drag handles only then. */
let selectedOverlayId: string | null = null;
export function setSelectedOverlay(id: string | null): void {
  selectedOverlayId = id;
}

/** Modifier keys held during a drag (kept by the app from keyboard and pointer events). */
export const dragKeys = { shift: false, ctrl: false, alt: false };

/** Shift held: a move keeps to the axis it goes along most (TradingView's straight drag). */
export function lockAxis(dx: number, dy: number): [number, number] {
  if (!dragKeys.shift) return [dx, dy];
  return Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy];
}

/** How close (px) a channel line has to come to another channel's line to snap onto it. */
const CHANNEL_SNAP_PX = 10;

/**
 * Lines of the other parallel channels with the same slope, as offsets at x = `x0`: a moved or
 * widened channel snaps onto them, so a copy can sit exactly on the original's upper or lower line.
 */
function parallelLines(e: ChannelEvent, slope: number, x0: number): number[] {
  const others = e.chart.getOverlays?.({ name: 'parallelStraightLine' }) ?? [];
  const out: number[] = [];
  for (const o of others) {
    if (o.id === e.overlay.id || o.visible === false) continue;
    const [a, b, c] = toPixels(e.chart, o.points);
    if (!a || !b || !c || a.x === b.x) continue;
    const s2 = (b.y - a.y) / (b.x - a.x);
    if (Math.abs(s2 - slope) > 0.005 + 0.01 * Math.abs(slope)) continue;
    const y = lineYAt(a, b, x0);
    out.push(y, y + (c.y - lineYAt(a, b, c.x)));
  }
  return out;
}

/** The vertical shift that puts one of `ys` (our lines at x0) onto a nearby parallel line, or 0. */
function snapShift(e: ChannelEvent, a: Coordinate, b: Coordinate, ys: number[]): number {
  if (dragKeys.alt || a.x === b.x) return 0;
  const lines = parallelLines(e, (b.y - a.y) / (b.x - a.x), a.x);
  let best = 0;
  let bestDist = CHANNEL_SNAP_PX + 1;
  for (const y of ys) {
    for (const l of lines) {
      const d = l - y;
      if (Math.abs(d) < bestDist) {
        bestDist = Math.abs(d);
        best = d;
      }
    }
  }
  return bestDist <= CHANNEL_SNAP_PX ? best : 0;
}

const channelDrag = new Map<string, { a: Coordinate; b: Coordinate; dy: number; key: string; m0: Coordinate }>();

function lineYAt(a: Coordinate, b: Coordinate, x: number): number {
  return a.x === b.x ? a.y : a.y + ((b.y - a.y) / (b.x - a.x)) * (x - a.x);
}

function toPixels(chart: { convertToPixel: (p: never, f: never) => unknown }, points: ReadonlyArray<unknown>): Coordinate[] {
  const px = chart.convertToPixel(points as never, { paneId: 'candle_pane' } as never);
  return (Array.isArray(px) ? px : [px]) as Coordinate[];
}

/**
 * TradingView's channel handles: circles at both ends of each line and a square in the middle.
 * A circle turns the channel around the other end (both lines stay parallel); a square moves
 * only its own line, which changes the width.
 */
function channelHandles(a: Coordinate, b: Coordinate, dy: number): OverlayFigure[] {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const style = {
    style: 'stroke_fill' as const,
    color: '#131722',
    borderColor: '#2962ff',
    borderSize: 1.5,
  };
  const circle = (key: string, c: Coordinate): OverlayFigure => ({
    key,
    type: 'circle',
    attrs: { x: c.x, y: c.y, r: 5 },
    styles: style,
  });
  const square = (key: string, c: Coordinate): OverlayFigure => ({
    key,
    type: 'rect',
    attrs: { x: c.x - 5, y: c.y - 5, width: 10, height: 10 },
    styles: { ...style, borderRadius: 2 },
  });
  return [
    circle('ch_a0', a),
    square('ch_am', mid),
    circle('ch_a1', b),
    circle('ch_b0', { x: a.x, y: a.y + dy }),
    square('ch_bm', { x: mid.x, y: mid.y + dy }),
    circle('ch_b1', { x: b.x, y: b.y + dy }),
  ];
}

/** The parts of an overlay event the channel handles use. */
type ChannelEvent = {
  chart: {
    convertToPixel: (p: never, f: never) => unknown;
    convertFromPixel: (p: Coordinate[], f: { paneId: string }) => unknown;
    overrideOverlay: (o: { id: string; points: never }) => unknown;
    getOverlays?: (f: { name: string }) => Array<{ id: string; visible?: boolean; points: ReadonlyArray<unknown> }>;
  };
  overlay: { id: string; points: ReadonlyArray<unknown> };
  figure?: unknown;
  x?: number;
  y?: number;
};

export function channelMoveStart(e: ChannelEvent): boolean {
  const [a, b, c] = toPixels(e.chart, e.overlay.points);
  if (!a || !b || !c) return false;
  // The part pressed decides the drag for its whole length: a handle reshapes the channel, any
  // other part (a line, the fill) only moves it. Passing over a handle mid-drag changes nothing.
  const key = (e.figure as { key?: string } | undefined)?.key ?? '';
  channelDrag.set(e.overlay.id, { a, b, dy: c.y - lineYAt(a, b, c.x), key: key.startsWith('ch_') ? key : 'move', m0: { x: e.x ?? 0, y: e.y ?? 0 } });
  return false;
}

export function channelMoving(e: ChannelEvent): boolean {
  const start = channelDrag.get(e.overlay.id);
  const key = start?.key ?? '';
  if (!start || !key) return false;
  let { a, b, dy } = start;
  const m = { x: e.x ?? 0, y: e.y ?? 0 };
  switch (key) {
    case 'move': {
      // Moved on screen, not by price: on a log scale the engine's own move (the same price change
      // for every point) would change the channel's slope and width.
      const [dx, dyMove] = lockAxis(m.x - start.m0.x, m.y - start.m0.y);
      a = { x: a.x + dx, y: a.y + dyMove };
      b = { x: b.x + dx, y: b.y + dyMove };
      // Snaps onto another channel's line unless the move is held to the time axis.
      const snap = dragKeys.shift && dyMove === 0 ? 0 : snapShift(e, a, b, [a.y, a.y + dy]);
      a = { x: a.x, y: a.y + snap };
      b = { x: b.x, y: b.y + snap };
      break;
    }
    case 'ch_a0':
      a = m;
      break;
    case 'ch_a1':
      b = m;
      break;
    case 'ch_b0':
      a = { x: m.x, y: m.y - dy };
      break;
    case 'ch_b1':
      b = { x: m.x, y: m.y - dy };
      break;
    case 'ch_am': {
      // Moves the first line up or down; the second line stays put.
      const d = m.y - (a.y + b.y) / 2;
      a = { x: a.x, y: a.y + d };
      b = { x: b.x, y: b.y + d };
      dy -= d;
      const snap = snapShift(e, a, b, [a.y]);
      a = { x: a.x, y: a.y + snap };
      b = { x: b.x, y: b.y + snap };
      dy -= snap;
      break;
    }
    case 'ch_bm':
      dy = m.y - (a.y + b.y) / 2;
      dy += snapShift(e, a, b, [a.y + dy]);
      break;
  }
  const pts = e.chart.convertFromPixel([a, b, { x: a.x, y: a.y + dy }], {
    paneId: 'candle_pane',
  });
  const list = (Array.isArray(pts) ? pts : [pts]) as Array<{
    timestamp?: number;
    value?: number;
  }>;
  if (list.length === 3 && list.every((pt) => typeof pt.timestamp === 'number' && typeof pt.value === 'number')) {
    e.chart.overrideOverlay({ id: e.overlay.id, points: list as never });
  }
  return false;
}

/**
 * Rectangle handles as in TradingView: the four corners and the middle of each side. A corner
 * moves its two sides, a side handle only its own side.
 */
function rectHandles(a: Coordinate, b: Coordinate): OverlayFigure[] {
  const l = Math.min(a.x, b.x);
  const r = Math.max(a.x, b.x);
  const t = Math.min(a.y, b.y);
  const btm = Math.max(a.y, b.y);
  const mx = (l + r) / 2;
  const my = (t + btm) / 2;
  const style = { style: 'stroke_fill' as const, color: '#131722', borderColor: '#2962ff', borderSize: 1.5 };
  const dot = (key: string, x: number, y: number): OverlayFigure => ({ key, type: 'circle', attrs: { x, y, r: 5 }, styles: style });
  return [
    dot('rc_tl', l, t), dot('rc_t', mx, t), dot('rc_tr', r, t), dot('rc_r', r, my),
    dot('rc_br', r, btm), dot('rc_b', mx, btm), dot('rc_bl', l, btm), dot('rc_l', l, my),
  ];
}

const rectDrag = new Map<string, { l: number; r: number; t: number; b: number; key: string }>();

/** Starts a handle drag on a rectangle; returns true when a handle was pressed. */
export function rectMoveStart(e: ChannelEvent): boolean {
  rectDrag.delete(e.overlay.id);
  const key = (e.figure as { key?: string } | undefined)?.key ?? '';
  if (!key.startsWith('rc_')) return false;
  const [a, b] = toPixels(e.chart, e.overlay.points);
  if (!a || !b) return false;
  rectDrag.set(e.overlay.id, { l: Math.min(a.x, b.x), r: Math.max(a.x, b.x), t: Math.min(a.y, b.y), b: Math.max(a.y, b.y), key });
  return true;
}

export function isRectHandleDrag(id: string): boolean {
  return rectDrag.has(id);
}

export function rectMoving(e: ChannelEvent): boolean {
  const d = rectDrag.get(e.overlay.id);
  if (!d) return false;
  let { l, r, t, b } = d;
  const x = e.x ?? 0;
  const y = e.y ?? 0;
  const k = d.key.slice(3);
  if (k.includes('l')) l = x;
  if (k.includes('r')) r = x;
  if (k.includes('t')) t = y;
  if (k.includes('b')) b = y;
  const pts = e.chart.convertFromPixel([{ x: l, y: t }, { x: r, y: b }], { paneId: 'candle_pane' });
  const list = (Array.isArray(pts) ? pts : [pts]) as Array<{ timestamp?: number; value?: number }>;
  if (list.length === 2 && list.every((pt) => typeof pt.timestamp === 'number' && typeof pt.value === 'number')) {
    e.chart.overrideOverlay({ id: e.overlay.id, points: list as never });
  }
  return false;
}

export function rectMoveEnd(id: string): void {
  rectDrag.delete(id);
}

/** Registers drawing overlays that the chart engine does not ship. Safe to call more than once. */
export function registerCustomOverlays(): void {
  // The engine's own line tools (수평선, 수평 레이, 수직선, 연장선, 반직선, 가격선) draw in the default
  // style: wrap them so a drawing's colour, width and dash (extendData.style) apply as on the rest.
  for (const name of ['horizontalStraightLine', 'horizontalRayLine', 'verticalStraightLine', 'straightLine', 'rayLine', 'priceLine']) {
    const Base = getOverlayClass(name) as unknown as (new () => Record<string, unknown>) | null;
    if (!Base) continue;
    const base = new Base();
    const create = base.createPointFigures as ((args: Record<string, unknown>) => OverlayFigure[] | OverlayFigure) | undefined;
    if (!create) continue;
    registerOverlay({
      name,
      totalStep: base.totalStep as number,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      performEventPressedMove: base.performEventPressedMove as never,
      performEventMoveForDrawing: base.performEventMoveForDrawing as never,
      createPointFigures: (args) => {
        const out = create(args as never);
        const list = Array.isArray(out) ? out : out ? [out] : [];
        const own = (args.overlay.extendData as { style?: unknown } | undefined)?.style;
        if (!own) return list;
        const st = resolveStyle(name, args.overlay.extendData);
        const ls = lineStyles(st);
        return list.map((f) =>
          f.type === 'line' ? { ...f, styles: { ...(f.styles ?? {}), ...ls } } : f.type === 'text' ? { ...f, styles: { ...(f.styles ?? {}), color: ls.color } } : f,
        );
      },
    } as OverlayTemplate);
  }

  if (registered) return;
  registered = true;

  registerOverlay({
    name: 'rectangle',
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const [a, b] = coordinates;
      const st = resolveStyle('rectangle', overlay.extendData);
      const ls = lineStyles(st, ACCENT);
      // Extended sides reach the chart's edge (TradingView's 왼쪽/오른쪽 확장).
      const x0 = st.extendLeft ? 0 : Math.min(a.x, b.x);
      const x1 = st.extendRight ? bounding.width : Math.max(a.x, b.x);
      const drawing = (overlay as { currentStep?: number }).currentStep !== undefined && (overlay as { currentStep?: number }).currentStep !== -1;
      const handles = drawing || selectedOverlayId === overlay.id ? rectHandles(a, b) : [];
      return [
        {
          type: 'rect',
          attrs: {
            x: x0,
            y: Math.min(a.y, b.y),
            width: x1 - x0,
            height: Math.abs(b.y - a.y),
          },
          styles: {
            style: 'stroke_fill',
            color: st.fill ? rgba(st.fill, st.fillOpacity ?? 14) : 'transparent',
            borderColor: ls.color,
            borderSize: ls.size,
            borderStyle: ls.style,
            borderDashedValue: ls.dashedValue,
          },
        },
        ...handles,
      ];
    },
    onPressedMoveStart: (e) => rectMoveStart(e as unknown as ChannelEvent),
    onPressedMoving: (e) => rectMoving(e as unknown as ChannelEvent),
  });

  registerOverlay({
    name: 'fibRetracement',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding, chart, yAxis }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const [a, b] = coordinates;
      const v1 = overlay.points[0]?.value;
      const v2 = overlay.points[1]?.value;
      if (v1 === undefined || v2 === undefined) return [];
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const startX = Math.min(a.x, b.x);
      const figures: OverlayFigure[] = fibTrend('fibRetracement', overlay.extendData, [a, b]);
      const slots = slotsOf('fibRetracement', overlay.extendData).filter((x) => x.on).sort((p, q) => p.level - q.level);
      const levels = slots.map((x) => x.level);
      const reverse = !!resolveStyle('fibRetracement', overlay.extendData).reverse;
      // Log-based levels (TradingView's "fib levels based on log scale") space the levels by ratio, not by price.
      const logBased = !!(overlay.extendData as { fibLog?: boolean } | undefined)?.fibLog && v1 > 0 && v2 > 0;
      // Level 0 sits at the second point (the move's end), level 1 at the first; 리버스 swaps them.
      const [p0, p1] = reverse ? [v1, v2] : [v2, v1];
      const priceAt = (lv: number) => (logBased ? Math.exp(Math.log(p0) + (Math.log(p1) - Math.log(p0)) * lv) : p0 + (p1 - p0) * lv);
      const rows = levels.map((level, i) => {
        const value = priceAt(level);
        return { level, value, y: yAxis ? yAxis.convertToPixel(value) : b.y + (a.y - b.y) * level, color: slots[i].color };
      });
      figures.push(...fibLevelFigures('fibRetracement', overlay.extendData, rows, { left: startX, right: Math.max(a.x, b.x) }, bounding.width, precision));
      return figures;
    },
  });

  registerOverlay(elliottWave('elliottImpulse', ['0', '1', '2', '3', '4', '5']));
  registerOverlay(elliottWave('elliottCorrection', ['0', 'A', 'B', 'C']));
  registerOverlay(elliottWave('elliottTriangle', ['0', 'A', 'B', 'C', 'D', 'E']));
  registerOverlay(elliottWave('elliottDoubleCombo', ['0', 'W', 'X', 'Y']));
  registerOverlay(elliottWave('elliottTripleCombo', ['0', 'W', 'X', 'Y', 'X', 'Z']));

  // Trend line: replaces the engine's segment so it can take colours, dashes and extensions.
  registerOverlay({
    name: 'segment',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('segment', overlay.extendData);
      const [p, q] = extendLine(coordinates[0], coordinates[1], bounding.width, !!st.extendLeft, !!st.extendRight);
      return [
        {
          type: 'line',
          attrs: { coordinates: [p, q] },
          styles: lineStyles(st),
        },
      ];
    },
  });

  // Parallel channel: two clicks for the base line, a third for the width.
  registerOverlay({
    name: 'parallelStraightLine',
    totalStep: 4,
    // Finished channels draw TradingView's six handles themselves (see channelHandles).
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('parallelStraightLine', overlay.extendData);
      const ls = lineStyles(st);
      const [p, q] = extendLine(coordinates[0], coordinates[1], bounding.width, !!st.extendLeft, !!st.extendRight);
      const figures: OverlayFigure[] = [];
      if (coordinates.length < 3) return [{ type: 'line', attrs: { coordinates: [p, q] }, styles: ls }];
      const [a, b, c] = coordinates;
      const baseAtC = a.x === b.x ? a.y : a.y + ((b.y - a.y) / (b.x - a.x)) * (c.x - a.x);
      const dy = c.y - baseAtC;
      const p2 = { x: p.x, y: p.y + dy };
      const q2 = { x: q.x, y: q.y + dy };
      if (st.fill && (st.fillOpacity ?? 0) > 0) {
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [p, q, q2, p2] },
          styles: { style: 'fill', color: rgba(st.fill, st.fillOpacity ?? 12) },
        });
      }
      figures.push({
        type: 'line',
        attrs: { coordinates: [p, q] },
        styles: ls,
      });
      figures.push({
        type: 'line',
        attrs: { coordinates: [p2, q2] },
        styles: ls,
      });
      if (st.middle) {
        figures.push({
          type: 'line',
          attrs: {
            coordinates: [
              { x: p.x, y: p.y + dy / 2 },
              { x: q.x, y: q.y + dy / 2 },
            ],
          },
          styles: { ...ls, style: 'dashed', dashedValue: [4, 4], size: 1 },
        });
      }
      const drawing = (overlay as { currentStep?: number }).currentStep !== undefined && (overlay as { currentStep?: number }).currentStep !== -1;
      if (drawing || selectedOverlayId === overlay.id) figures.push(...channelHandles(a, b, dy));
      return figures;
    },
    onPressedMoveStart: (e) => channelMoveStart(e as unknown as ChannelEvent),
    onPressedMoving: (e) => channelMoving(e as unknown as ChannelEvent),
  });

  registerOverlay({
    name: 'circle',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('circle', overlay.extendData);
      const [a, b] = coordinates;
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      const ls = lineStyles(st);
      return [
        {
          type: 'circle',
          attrs: { x: a.x, y: a.y, r },
          styles: {
            style: st.fill && (st.fillOpacity ?? 0) > 0 ? 'stroke_fill' : 'stroke',
            color: st.fill ? rgba(st.fill, st.fillOpacity ?? 12) : 'transparent',
            borderColor: ls.color,
            borderSize: ls.size,
            borderStyle: ls.style,
            borderDashedValue: ls.dashedValue,
          },
        },
      ];
    },
  });

  // Head and shoulders: start, left shoulder, neck, head, neck, right shoulder, end.
  registerOverlay({
    name: 'headShoulders',
    totalStep: 8,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('headShoulders', overlay.extendData);
      const ls = lineStyles(st);
      const color = ls.color;
      const figures: OverlayFigure[] = [];
      const c = coordinates;
      if (c.length >= 5 && st.fill && (st.fillOpacity ?? 0) > 0) {
        const fill = rgba(st.fill, st.fillOpacity ?? 14);
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [c[0], c[1], c[2]] },
          styles: { style: 'fill', color: fill },
        });
        figures.push({
          type: 'polygon',
          ignoreEvent: true,
          attrs: { coordinates: [c[2], c[3], c[4]] },
          styles: { style: 'fill', color: fill },
        });
        if (c.length >= 7)
          figures.push({
            type: 'polygon',
            ignoreEvent: true,
            attrs: { coordinates: [c[4], c[5], c[6]] },
            styles: { style: 'fill', color: fill },
          });
      }
      figures.push({ type: 'line', attrs: { coordinates: c }, styles: ls });
      if (c.length >= 5) {
        const neckEnd = c[6] ?? c[c.length - 1];
        const [n1, n2] = extendLine(c[2], c[4], 0, false, false);
        const k = n2.x === n1.x ? 0 : (n2.y - n1.y) / (n2.x - n1.x);
        const x0 = c[0].x;
        const x1 = Math.max(neckEnd.x, c[4].x);
        figures.push({
          type: 'line',
          attrs: {
            coordinates: [
              { x: x0, y: n1.y + k * (x0 - n1.x) },
              { x: x1, y: n1.y + k * (x1 - n1.x) },
            ],
          },
          styles: { ...ls, style: 'dashed', dashedValue: [5, 4], size: 1 },
        });
      }
      const label = (i: number, text: string) => {
        const p = c[i];
        if (!p) return;
        const up = p.y <= (c[i - 1]?.y ?? p.y);
        figures.push({
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: p.x,
            y: up ? p.y - 8 : p.y + 8,
            text,
            align: 'center',
            baseline: up ? 'bottom' : 'top',
          },
          styles: {
            color: '#ffffff',
            size: 12,
            backgroundColor: color,
            borderRadius: 3,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
          },
        });
      };
      label(1, '왼쪽 어깨');
      label(3, '머리');
      label(5, '오른쪽 어깨');
      return figures;
    },
  });

  registerHarmonicPatterns();

  // Trend-based Fibonacci extension: A to B is the move, C is where the projection starts.
  registerOverlay({
    name: 'fibExtension',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, bounding, chart, yAxis }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const [a, b, c] = coordinates;
      const figures: OverlayFigure[] = fibTrend('fibExtension', overlay.extendData, c ? [a, b, c] : [a, b]);
      const [v1, v2, v3] = overlay.points.map((p) => p.value);
      if (!c || v1 === undefined || v2 === undefined || v3 === undefined || !yAxis) return figures;
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const slots = slotsOf('fibExtension', overlay.extendData).filter((x) => x.on).sort((p, q) => p.level - q.level);
      const sign = resolveStyle('fibExtension', overlay.extendData).reverse ? -1 : 1;
      const startX = Math.min(c.x, b.x);
      const logBased = !!(overlay.extendData as { fibLog?: boolean } | undefined)?.fibLog && v1 > 0 && v2 > 0 && v3 > 0;
      const rows = slots.map(({ level, color }) => {
        const value = logBased ? v3 * Math.pow(v2 / v1, sign * level) : v3 + sign * (v2 - v1) * level;
        return { level, value, y: yAxis.convertToPixel(value), color };
      });
      figures.push(...fibLevelFigures('fibExtension', overlay.extendData, rows, { left: startX, right: Math.max(c.x, b.x) }, bounding.width, precision));
      return figures;
    },
  });

  const positionTool = (name: string): OverlayTemplate => ({
    name,
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, chart }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const [a, b, c] = coordinates;
      const entry = overlay.points[0]?.value;
      const target = overlay.points[1]?.value;
      const stop = overlay.points[2]?.value;
      if (entry === undefined || target === undefined) return [];
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const left = a.x;
      const right = Math.max(left + 20, b.x, c?.x ?? b.x);
      const width = right - left;
      const long = target >= entry;
      const pct = (v: number) => (entry !== 0 ? ((v - entry) / entry) * 100 : 0);
      const tag = (x: number, y: number, text: string, bg: string, baseline: 'top' | 'bottom' | 'middle'): OverlayFigure => ({
        type: 'text',
        ignoreEvent: true,
        attrs: { x, y, text, align: 'center', baseline },
        styles: {
          color: '#ffffff',
          size: 12,
          backgroundColor: bg,
          borderRadius: 3,
          paddingLeft: 6,
          paddingRight: 6,
          paddingTop: 3,
          paddingBottom: 3,
        },
      });
      const mid = left + width / 2;
      const figures: OverlayFigure[] = [
        {
          type: 'rect',
          attrs: {
            x: left,
            y: Math.min(a.y, b.y),
            width,
            height: Math.abs(b.y - a.y),
          },
          styles: { style: 'fill', color: 'rgba(34, 171, 148, 0.22)' },
        },
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: left, y: a.y },
              { x: right, y: a.y },
            ],
          },
          styles: { color: 'rgb(138, 146, 158)', size: 1 },
        },
      ];
      const tSign = target - entry >= 0 ? '+' : '';
      figures.push(tag(mid, b.y + (long ? -4 : 4), `목표 ${target.toFixed(precision)} (${tSign}${pct(target).toFixed(2)}%)`, 'rgb(34, 171, 148)', long ? 'bottom' : 'top'));
      if (c && stop !== undefined) {
        figures.push({
          type: 'rect',
          attrs: {
            x: left,
            y: Math.min(a.y, c.y),
            width,
            height: Math.abs(c.y - a.y),
          },
          styles: { style: 'fill', color: 'rgba(242, 54, 69, 0.22)' },
        });
        const sSign = stop - entry >= 0 ? '+' : '';
        figures.push(tag(mid, c.y + (long ? 4 : -4), `손절 ${stop.toFixed(precision)} (${sSign}${pct(stop).toFixed(2)}%)`, 'rgb(242, 54, 69)', long ? 'top' : 'bottom'));
        const risk = Math.abs(entry - stop);
        const reward = Math.abs(target - entry);
        const ratio = risk > 0 ? (reward / risk).toFixed(2) : '∞';
        figures.push(tag(mid, a.y, `${long ? '롱' : '숏'} · 진입 ${entry.toFixed(precision)} · 손익비 1 : ${ratio}`, 'rgb(47, 128, 237)', 'middle'));
      }
      return figures;
    },
  });
  for (const name of ['riskReward', 'longPosition', 'shortPosition']) registerOverlay(positionTool(name));

  // Up and down arrow markers: one click, the arrow's tip sits on the point.
  const arrowTool = (name: string, up: boolean) => ({
    name,
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }: { coordinates: Coordinate[]; overlay: { extendData?: unknown } }): OverlayFigure[] => {
      const p = coordinates[0];
      if (!p) return [];
      const st = resolveStyle(name, overlay.extendData);
      const color = st.color ?? (up ? '#22ab94' : '#f23645');
      const d = up ? 1 : -1;
      const pts = [
        { x: p.x, y: p.y },
        { x: p.x - 9, y: p.y + d * 11 },
        { x: p.x - 4, y: p.y + d * 11 },
        { x: p.x - 4, y: p.y + d * 24 },
        { x: p.x + 4, y: p.y + d * 24 },
        { x: p.x + 4, y: p.y + d * 11 },
        { x: p.x + 9, y: p.y + d * 11 },
      ];
      return [
        {
          type: 'polygon',
          attrs: { coordinates: pts },
          styles: { style: 'fill', color },
        },
      ];
    },
  });
  registerOverlay(arrowTool('arrowUp', true));
  registerOverlay(arrowTool('arrowDown', false));

  registerOverlay<{ text?: string }>({
    name: 'textNote',
    totalStep: 2,
    needDefaultPointFigure: false,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      if (coordinates.length < 1) return [];
      const text = overlay.extendData?.text || '메모';
      const st = resolveStyle('textNote', overlay.extendData);
      // Notes saved before text and background colours were split kept the background in `color`.
      const legacy =
        !(overlay.extendData as { style?: { fill?: string } } | undefined)?.style?.fill && !!(overlay.extendData as { style?: { color?: string } } | undefined)?.style?.color;
      const textColor = legacy ? '#ffffff' : (st.color ?? '#ffffff');
      const background = legacy ? (st.color ?? ACCENT) : rgba(st.fill ?? ACCENT, st.fillOpacity ?? 100);
      const { x, y } = coordinates[0];
      return [
        {
          type: 'text',
          attrs: { x, y, text, align: 'left', baseline: 'middle' },
          styles: {
            color: textColor,
            size: 13,
            backgroundColor: background,
            borderRadius: 4,
            paddingLeft: 8,
            paddingRight: 8,
            paddingTop: 5,
            paddingBottom: 5,
          },
        },
      ];
    },
  });

  // Multi-point tools: click each point, double-click to finish (KLineChart ends the drawing on double-click).
  const OPEN_ENDED = 1_000;
  const dropDoubleClickPoint = (cs: Coordinate[]): Coordinate[] => {
    // A double-click adds the same point twice; keep one.
    const out: Coordinate[] = [];
    for (const c of cs) if (!out.length || Math.hypot(c.x - out[out.length - 1].x, c.y - out[out.length - 1].y) > 0.5) out.push(c);
    return out;
  };
  registerOverlay({
    name: 'path',
    totalStep: OPEN_ENDED,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      const cs = dropDoubleClickPoint(coordinates);
      if (cs.length < 2) return [];
      const st = resolveStyle('path', overlay.extendData);
      const ls = lineStyles(st);
      const a = cs[cs.length - 2];
      const b = cs[cs.length - 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const head = 6 + (st.width ?? 1) * 2;
      return [
        { type: 'line', attrs: { coordinates: cs }, styles: ls },
        {
          type: 'line',
          attrs: [
            {
              coordinates: [
                b,
                {
                  x: b.x - head * Math.cos(ang - 0.45),
                  y: b.y - head * Math.sin(ang - 0.45),
                },
              ],
            },
            {
              coordinates: [
                b,
                {
                  x: b.x - head * Math.cos(ang + 0.45),
                  y: b.y - head * Math.sin(ang + 0.45),
                },
              ],
            },
          ],
          styles: { ...ls, style: 'solid' },
        },
      ];
    },
  });
  registerOverlay({
    name: 'polyline',
    totalStep: OPEN_ENDED,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      const cs = dropDoubleClickPoint(coordinates);
      if (cs.length < 2) return [];
      const st = resolveStyle('polyline', overlay.extendData);
      const ls = lineStyles(st);
      const done = !(overlay as { currentStep?: number }).currentStep || (overlay as { currentStep?: number }).currentStep === -1;
      const figures: OverlayFigure[] = [];
      if (done && cs.length > 2 && st.fill && (st.fillOpacity ?? 0) > 0) {
        figures.push({
          type: 'polygon',
          attrs: { coordinates: cs },
          styles: { style: 'fill', color: rgba(st.fill, st.fillOpacity ?? 0) },
        });
      }
      figures.push({
        type: 'line',
        attrs: { coordinates: done && cs.length > 2 ? [...cs, cs[0]] : cs },
        styles: ls,
      });
      return figures;
    },
  });
  // Quadratic curve: start, end, then the bend (TradingView's curve tool takes the same three).
  registerOverlay({
    name: 'curve',
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('curve', overlay.extendData);
      const [a, b] = coordinates;
      if (coordinates.length < 3)
        return [
          {
            type: 'line',
            attrs: { coordinates: [a, b] },
            styles: lineStyles(st),
          },
        ];
      const c = coordinates[2];
      // The third point is where the curve passes at its middle; solve the control point for that.
      const ctrl = {
        x: 2 * c.x - (a.x + b.x) / 2,
        y: 2 * c.y - (a.y + b.y) / 2,
      };
      const pts: Coordinate[] = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        const u = 1 - t;
        pts.push({
          x: u * u * a.x + 2 * u * t * ctrl.x + t * t * b.x,
          y: u * u * a.y + 2 * u * t * ctrl.y + t * t * b.y,
        });
      }
      return [{ type: 'line', attrs: { coordinates: pts }, styles: lineStyles(st) }];
    },
  });
  // Brush: press and drag; points follow the mouse until release.
  registerOverlay({
    name: 'brush',
    totalStep: OPEN_ENDED,
    drawingMode: 'continuous',
    needDefaultPointFigure: false,
    createPointFigures: ({ coordinates, overlay }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const st = resolveStyle('brush', overlay.extendData);
      return [
        {
          type: 'line',
          attrs: { coordinates },
          styles: { ...lineStyles(st), smooth: true },
        },
      ];
    },
  } as OverlayTemplate);

  registerOverlay({
    name: 'priceRange',
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay, chart }): OverlayFigure[] => {
      if (coordinates.length < 2) return [];
      const [a, b] = coordinates;
      const [p1, p2] = overlay.points;
      const v1 = p1?.value;
      const v2 = p2?.value;
      if (v1 === undefined || v2 === undefined) return [];
      const diff = v2 - v1;
      const pct = v1 !== 0 ? (diff / v1) * 100 : 0;
      const bars = barsBetween(p1.timestamp, p2.timestamp, chart.getPeriod());
      const up = diff >= 0;
      const color = up ? '34, 171, 148' : '242, 54, 69';
      const precision = chart.getSymbol()?.pricePrecision ?? 2;
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      const midX = (left + right) / 2;
      const sign = up ? '+' : '';
      const label = `${sign}${diff.toFixed(precision)} (${sign}${pct.toFixed(2)}%)  ${Math.abs(bars)} bars`;
      const arrowY = b.y;
      const dir = b.y < a.y ? 1 : -1;
      return [
        {
          type: 'rect',
          attrs: {
            x: left,
            y: Math.min(a.y, b.y),
            width: Math.max(1, right - left),
            height: Math.abs(b.y - a.y),
          },
          styles: { style: 'fill', color: `rgba(${color}, 0.16)` },
        },
        {
          type: 'line',
          attrs: {
            coordinates: [
              { x: midX, y: a.y },
              { x: midX, y: b.y },
            ],
          },
          styles: { color: `rgb(${color})`, size: 1 },
        },
        {
          type: 'polygon',
          attrs: {
            coordinates: [
              { x: midX, y: arrowY },
              { x: midX - 5, y: arrowY + 7 * dir },
              { x: midX + 5, y: arrowY + 7 * dir },
            ],
          },
          styles: { style: 'fill', color: `rgb(${color})` },
        },
        {
          type: 'text',
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: b.y - 8 * dir,
            text: label,
            align: 'center',
            baseline: dir === 1 ? 'bottom' : 'top',
          },
          styles: {
            color: '#ffffff',
            size: 12,
            backgroundColor: `rgb(${color})`,
            borderRadius: 3,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
          },
        },
      ];
    },
  });
}
