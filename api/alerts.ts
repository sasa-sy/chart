/**
 * Server-side price alerts for s.candle, sent to Telegram, so alerts arrive with every tab closed.
 *
 * The app's alerts reach the cloud through sync (key kandle:alerts in the Upstash hash). A
 * scheduler (Upstash QStash, free plan) calls GET /api/alerts?fn=check every few minutes; this
 * function reads the alerts, fetches recent one-minute bars from Binance or Bybit, and sends a
 * Telegram message for each alert whose level was crossed since the previous check.
 *
 * Environment variables: SCANDLE_PASSCODE, the Upstash ones (as for /api/sync),
 * TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_CHAT_ID (your chat with the bot).
 *
 * GET /api/alerts?fn=check   (header x-scandle-passcode, or ?key=)  check alerts now
 * GET /api/alerts?fn=test    send a test message
 * GET /api/alerts?fn=schedule  create (or replace) the QStash schedule that calls fn=check every
 *                              5 minutes, with QSTASH_TOKEN that the Vercel QStash integration adds
 *
 * Price and horizontal/trend-line alerts are checked for Binance, Bybit, KIS (through this site's
 * /api/kis, during Korean market hours) and Twelve Data (with the synced key; stocks during US
 * hours). Indicator alerts stay browser-only.
 */

// Overseas index and rate codes the KIS relay serves (api/kis.ts). Kept here: importing the other
// function file ('./kis' without an extension) fails under ESM on Vercel and takes this one down.
const OVERSEAS = new Set(['COMP', 'NDX', 'SPX', '.DJI', 'USDKRW']);

export const maxDuration = 30;

const HASH = 'scandle:state';
const SERVER_STATE = 'scandle:alerts:server';
const ALERTS_KEY = 'kandle:alerts';

interface GeometryPoint {
  timestamp: number;
  value: number;
}
interface Alert {
  id: string;
  source: string;
  symbol: string;
  kind: 'price' | 'drawing' | 'indicator';
  condition: 'crosses' | 'crosses_up' | 'crosses_down' | 'touches';
  frequency: 'once' | 'every';
  /** Bar size an "every" alert counts in (4h, 1D…); missing on older alerts: 15m. */
  barTf?: string;
  level?: number;
  drawing?: { name: string; points: GeometryPoint[] };
  message?: string;
  /** 다중 조건: only price ones can be checked here; alerts with indicator ones run in the app only. */
  also?: Array<{ indicator?: unknown; op: 'above' | 'below'; level: number }>;
  active: boolean;
}
interface Seen {
  /** Last price seen and when. */
  p: number;
  t: number;
  /** A once-alert that already fired from here. */
  done?: boolean;
  /** Last time this alert fired (every-alerts wait a while before firing again). */
  firedAt?: number;
}
interface Bars {
  high: number;
  low: number;
  last: number;
}

const COND: Record<Alert['condition'], string> = {
  crosses: '교차',
  crosses_up: '상향 돌파',
  crosses_down: '하향 돌파',
  touches: '닿음',
};
const HORIZONTAL = new Set(['horizontalStraightLine', 'horizontalRayLine', 'horizontalSegment', 'priceLine']);
const REPEAT_GAP = 15 * 60_000;

/**
 * Start of the bar of size `tf` (15m, 4h, 1D, 1W, 1M, custom 2D…) holding `time`, the same way
 * the app counts (UTC; weeks from Monday, months by the calendar). Unknown sizes: 15m.
 */
function barStart(tf: string | undefined, time: number): number {
  const m = /^(\d+)(m|h|D|W|M)$/.exec(tf ?? '') ?? ['15m', '15', 'm'];
  const n = Math.max(1, Number(m[1]));
  if (m[2] === 'M') {
    const d = new Date(time);
    const months = d.getUTCFullYear() * 12 + d.getUTCMonth();
    const start = Math.floor(months / n) * n;
    return Date.UTC(Math.floor(start / 12), start % 12, 1);
  }
  if (m[2] === 'W') {
    const monday0 = 4 * 86_400_000;
    const span = n * 7 * 86_400_000;
    return Math.floor((time - monday0) / span) * span + monday0;
  }
  const ms = n * ({ m: 60_000, h: 3_600_000, D: 86_400_000 } as Record<string, number>)[m[2]];
  return Math.floor(time / ms) * ms;
}

/** True when an "every" alert already fired in the bar it is in now. */
function firedThisBar(a: Pick<Alert, 'barTf'>, firedAt: number | undefined, now: number): boolean {
  return firedAt !== undefined && barStart(a.barTf, firedAt) === barStart(a.barTf, now);
}

/** Exchanges and data providers checked from here, by the app's source id. */
const SOURCE_NAMES: Record<string, string> = {
  bybit: 'Bybit',
  binance: 'Binance',
  bitstamp: 'Bitstamp',
  coinbase: 'Coinbase',
  okx: 'OKX',
  kraken: 'Kraken',
  kis: '한국투자증권',
  twelvedata: 'Twelve Data',
};
/** Twelve Data's free key allows 800 requests a day: its symbols are asked about every 5 minutes at most. */
const TWELVE_GAP = 4.5 * 60_000;

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

/** The synced name of a symbol (삼성전자 for kis:005930), if the app has seen it. */
function symbolName(raw: unknown, key: string): string | undefined {
  try {
    const item = typeof raw === 'string' ? (JSON.parse(raw) as { v?: unknown }) : null;
    const map = typeof item?.v === 'string' ? (JSON.parse(item.v) as Record<string, unknown>) : (item?.v as Record<string, unknown> | undefined);
    const n = map?.[key];
    return typeof n === 'string' ? n : undefined;
  } catch {
    return undefined;
  }
}

async function redis(commands: unknown[][]): Promise<unknown[]> {
  const cfg = redisConfig()!;
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
  });
  const json = (await res.json().catch(() => null)) as Array<{ result?: unknown; error?: string }> | null;
  if (!res.ok || !Array.isArray(json)) throw new Error(`저장소 응답 오류 (${res.status})`);
  return json.map((r) => r.result);
}

async function telegram(text: string): Promise<void> {
  // Forgiving about how the token was pasted: spaces, quotes, a leading "bot", or the whole URL.
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^https?:\/\/api\.telegram\.org\//, '')
    .replace(/^bot/, '')
    .replace(/\/.*$/, '')
    .trim();
  const chat = (process.env.TELEGRAM_CHAT_ID ?? '').trim().replace(/^["']|["']$/g, '');
  if (!token || !chat) throw new Error('Vercel 환경 변수 TELEGRAM_BOT_TOKEN과 TELEGRAM_CHAT_ID를 넣어 주세요.');
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { description?: string } | null;
    // What the server holds, without the secret part: the bot number before the colon, the length,
    // and which Vercel environment this is, so it can be compared with getMe in the browser.
    const botNo = token.includes(':') ? token.slice(0, token.indexOf(':')) : '(콜론 없음)';
    const seen = ` [서버 토큰: 봇 번호 ${botNo}, 길이 ${token.length}자, 환경 ${process.env.VERCEL_ENV ?? '?'}]`;
    const hint =
      res.status === 404 || res.status === 401
        ? ` — 봇 토큰이 맞지 않습니다.${seen} 브라우저 getMe 결과의 "id"(봇 번호)와 같은지, 길이가 BotFather 토큰과 같은지 확인해 주세요.`
        : res.status === 400 || res.status === 403
          ? ' — 채팅 ID가 맞지 않거나, 봇에게 먼저 메시지를 보내지 않았습니다.'
          : '';
    throw new Error(`텔레그램 오류: ${body?.description ?? res.status}${hint}`);
  }
}

/** Price of a drawn line at `time` (horizontal, trend, ray, extended), or null off its span. */
function lineValueAt(g: { name: string; points: GeometryPoint[] }, time: number): number | null {
  const [a, b] = g.points;
  if (!a) return null;
  if (HORIZONTAL.has(g.name)) return a.value;
  if (!b || a.timestamp === b.timestamp) return null;
  const value = a.value + ((b.value - a.value) / (b.timestamp - a.timestamp)) * (time - a.timestamp);
  const lo = Math.min(a.timestamp, b.timestamp);
  const hi = Math.max(a.timestamp, b.timestamp);
  if (g.name === 'segment') return time >= lo && time <= hi ? value : null;
  if (g.name === 'rayLine') return b.timestamp >= a.timestamp ? (time >= a.timestamp ? value : null) : time <= a.timestamp ? value : null;
  if (g.name === 'straightLine') return value;
  return null;
}

/** Where KIS and Twelve Data prices come from: this site's own KIS relay, and the synced Twelve Data key. */
interface Ctx {
  host: string;
  passcode: string;
  twelveKey: string | null;
}

/** High, low and last price of the one-minute bars since `since`. */
async function recentBars(source: string, symbol: string, since: number, ctx: Ctx): Promise<Bars | null> {
  const minutes = Math.min(200, Math.max(2, Math.ceil((Date.now() - since) / 60_000) + 1));
  let rows: Array<[number, number, number, number]> = []; // time, high, low, close
  if (source === 'binance') {
    const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=1m&limit=${minutes}`);
    if (!res.ok) throw new Error(`Binance ${res.status}`);
    const json = (await res.json()) as unknown[][];
    rows = json.map((k): [number, number, number, number] => [Number(k[0]), Number(k[2]), Number(k[3]), Number(k[4])]);
  } else if (source === 'bitstamp') {
    const res = await fetch(`https://www.bitstamp.net/api/v2/ohlc/${symbol.toLowerCase()}/?step=60&limit=${minutes}`);
    if (!res.ok) throw new Error(`Bitstamp ${res.status}`);
    const json = (await res.json()) as { data?: { ohlc?: Array<Record<string, string>> } };
    rows = (json.data?.ohlc ?? []).map((k): [number, number, number, number] => [Number(k.timestamp) * 1000, Number(k.high), Number(k.low), Number(k.close)]);
  } else if (source === 'bybit') {
    const perp = symbol.endsWith('.P');
    const sym = perp ? symbol.slice(0, -2) : symbol;
    const res = await fetch(`https://api.bybit.com/v5/market/kline?category=${perp ? 'linear' : 'spot'}&symbol=${encodeURIComponent(sym)}&interval=1&limit=${minutes}`);
    if (!res.ok) throw new Error(`Bybit ${res.status}`);
    const json = (await res.json()) as { result?: { list?: string[][] } };
    rows = (json.result?.list ?? []).map((k): [number, number, number, number] => [Number(k[0]), Number(k[2]), Number(k[3]), Number(k[4])]).reverse();
  } else if (source === 'coinbase') {
    // [time (s), low, high, open, close, volume], newest first.
    const res = await fetch(`https://api.exchange.coinbase.com/products/${encodeURIComponent(symbol)}/candles?granularity=60`, { headers: { 'user-agent': 's.candle' } });
    if (!res.ok) throw new Error(`Coinbase ${res.status}`);
    const json = (await res.json()) as number[][];
    rows = (Array.isArray(json) ? json : []).slice(0, minutes).map((k): [number, number, number, number] => [Number(k[0]) * 1000, Number(k[2]), Number(k[1]), Number(k[4])]).reverse();
  } else if (source === 'okx') {
    // [ts, open, high, low, close, …], newest first.
    const res = await fetch(`https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(symbol.toUpperCase())}&bar=1m&limit=${Math.min(minutes, 300)}`);
    if (!res.ok) throw new Error(`OKX ${res.status}`);
    const json = (await res.json()) as { data?: string[][] };
    rows = (json.data ?? []).map((k): [number, number, number, number] => [Number(k[0]), Number(k[2]), Number(k[3]), Number(k[4])]).reverse();
  } else if (source === 'kraken') {
    // [time (s), open, high, low, close, vwap, volume, count], oldest first.
    const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(symbol)}&interval=1&since=${Math.floor((Date.now() - minutes * 60_000) / 1000)}`);
    if (!res.ok) throw new Error(`Kraken ${res.status}`);
    const json = (await res.json()) as { error?: string[]; result?: Record<string, unknown> };
    if (json.error?.length) throw new Error(`Kraken ${json.error.join(', ')}`);
    const list = Object.entries(json.result ?? {}).find(([k, v]) => k !== 'last' && Array.isArray(v))?.[1] as unknown[][] | undefined;
    rows = (list ?? []).map((k): [number, number, number, number] => [Number(k[0]) * 1000, Number(k[2]), Number(k[3]), Number(k[4])]);
  } else if (source === 'kis') {
    // Korean stocks have minute bars through the KIS relay; indexes and US tickers only daily ones,
    // whose last close is the current price.
    const stock = /^[0-9][0-9A-Z]{5}$/.test(symbol);
    const type = stock ? 'stock' : /^[0-9]{4}$/.test(symbol) ? 'index' : OVERSEAS.has(symbol) ? 'overseas' : 'us';
    const res = await fetch(`https://${ctx.host}/api/kis?fn=candles&code=${encodeURIComponent(symbol)}&type=${type}&tf=${stock ? '1m' : '1D'}&limit=${stock ? Math.min(minutes, 30) : 2}`, {
      headers: { 'x-scandle-passcode': ctx.passcode },
    });
    if (!res.ok) throw new Error(`한투 ${res.status}`);
    const json = (await res.json()) as { bars?: Array<{ time: number; high: number; low: number; close: number }> };
    const list = json.bars ?? [];
    const last = list[list.length - 1];
    if (!last) return null;
    if (!stock) return { high: last.close, low: last.close, last: last.close };
    rows = list.map((c): [number, number, number, number] => [c.time, c.high, c.low, c.close]);
  } else if (source === 'twelvedata') {
    if (!ctx.twelveKey) throw new Error('Twelve Data 키가 클라우드에 없습니다(앱에서 키를 넣고 동기화를 켜 주세요)');
    const res = await fetch(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=1min&outputsize=${Math.min(minutes, 30)}&timezone=UTC`, {
      headers: { authorization: `apikey ${ctx.twelveKey}` },
    });
    const json = (await res.json().catch(() => null)) as { status?: string; message?: string; values?: Array<{ datetime: string; high: string; low: string; close: string }> } | null;
    if (!res.ok || json?.status === 'error') throw new Error(`Twelve Data ${json?.message ?? res.status}`);
    rows = (json?.values ?? [])
      .map((v): [number, number, number, number] => [Date.parse(v.datetime.replace(' ', 'T') + 'Z'), Number(v.high), Number(v.low), Number(v.close)])
      .reverse();
  } else {
    return null;
  }
  const fresh = rows.filter((r) => r[0] + 60_000 > since);
  if (rows.length === 0) return null;
  const use = fresh.length ? fresh : rows.slice(-1);
  return { high: Math.max(...use.map((r) => r[1])), low: Math.min(...use.map((r) => r[2])), last: rows[rows.length - 1][3] };
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(Number(v.toPrecision(6))));

/** US stock hours (UTC, weekdays, with a margin), when Twelve Data stock symbols are worth asking about. */
function usMarketOpen(now: number): boolean {
  const d = new Date(now);
  const day = d.getUTCDay();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return day >= 1 && day <= 5 && m >= 13 * 60 && m <= 21 * 60;
}

/** Korean market hours (KST 09:00–15:40, weekdays). */
function krMarketOpen(now: number): boolean {
  const d = new Date(now + 9 * 3600_000);
  const day = d.getUTCDay();
  const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return day >= 1 && day <= 5 && m >= 9 * 60 && m <= 15 * 60 + 40;
}

async function check(ctx: Omit<Ctx, 'twelveKey'>): Promise<{ checked: number; fired: number; errors: string[] }> {
  const [raw, stateFlat, tdRaw, namesRaw] = await redis([['HGET', HASH, ALERTS_KEY], ['HGETALL', SERVER_STATE], ['HGET', HASH, 'kandle:apikey:twelvedata'], ['HGET', HASH, 'scandle.symnames']]);
  let twelveKey: string | null = null;
  try {
    const item = JSON.parse(String(tdRaw ?? 'null')) as { v?: string | null } | null;
    twelveKey = item?.v ? ((JSON.parse(item.v) as { apiKey?: string }).apiKey ?? null) : null;
  } catch {
    twelveKey = null;
  }
  const full: Ctx = { ...ctx, twelveKey };
  let alerts: Alert[] = [];
  try {
    const item = JSON.parse(String(raw ?? 'null')) as { v?: string | null } | null;
    alerts = item?.v ? (JSON.parse(item.v) as Alert[]) : [];
  } catch {
    alerts = [];
  }
  const seen = new Map<string, Seen>();
  const flat = Array.isArray(stateFlat) ? stateFlat : [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    try {
      seen.set(String(flat[i]), JSON.parse(String(flat[i + 1])) as Seen);
    } catch {
      /* skip */
    }
  }
  const now = Date.now();
  // Stocks are asked about only while their market is open (prices do not move otherwise, and
  // Twelve Data's free plan allows 800 requests a day); currencies and metals (with a "/") always.
  const due = (a: Alert) =>
    ['binance', 'bybit', 'bitstamp', 'coinbase', 'okx', 'kraken'].includes(a.source) ||
    (a.source === 'kis' && krMarketOpen(now)) ||
    (a.source === 'twelvedata' && (a.symbol.includes('/') || usMarketOpen(now)));
  const watch = alerts.filter((a) => a.active && (a.kind === 'price' || a.kind === 'drawing') && !a.also?.some((f) => f.indicator) && due(a));
  const bySymbol = new Map<string, Alert[]>();
  for (const a of watch) bySymbol.set(`${a.source}:${a.symbol}`, [...(bySymbol.get(`${a.source}:${a.symbol}`) ?? []), a]);
  const writes: string[] = [];
  const errors: string[] = [];
  let fired = 0;
  for (const [key, list] of bySymbol) {
    const [source, symbol] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    // Checked every 1–2 minutes, Twelve Data's daily limit would run out: its symbols wait 5 minutes.
    if (source === 'twelvedata' && list.every((a) => { const t = seen.get(a.id)?.t; return t !== undefined && now - t < TWELVE_GAP; })) continue;
    const since = Math.min(...list.map((a) => seen.get(a.id)?.t ?? now - 120_000));
    let bars: Bars | null;
    try {
      bars = await recentBars(source, symbol, since, full);
    } catch (e) {
      errors.push(`${symbol}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    if (!bars) continue;
    for (const a of list) {
      const s = seen.get(a.id);
      const level = a.kind === 'price' ? a.level : a.drawing ? lineValueAt(a.drawing, now) : null;
      const next: Seen = { ...s, p: bars.last, t: now };
      if (s && !s.done && typeof level === 'number' && Number.isFinite(level)) {
        const up = s.p < level && bars.high >= level;
        const down = s.p > level && bars.low <= level;
        const hit =
          a.condition === 'crosses_up' ? up : a.condition === 'crosses_down' ? down : a.condition === 'touches' ? up || down || (bars.low <= level && level <= bars.high) : up || down;
        const tooSoon = a.frequency === 'every' && firedThisBar(a, s.firedAt, now);
        const alsoHolds = (a.also ?? []).every((f) => (f.op === 'above' ? bars!.last > f.level : bars!.last < f.level));
        if (hit && !tooSoon && alsoHolds) {
          const what = a.kind === 'drawing' ? '선' : '가격';
          const where = SOURCE_NAMES[source] ?? source;
          const name = symbolName(namesRaw, `${source}:${symbol}`);
          const alsoText = (a.also ?? []).map((f) => ` 그리고 가격 ${f.op === 'above' ? '>' : '<'} ${fmt(f.level)}`).join('');
          await telegram(`🔔 s.candle 알림\n${name ? `${name} ` : ''}${symbol} (${where}) ${what} ${fmt(level)} ${COND[a.condition]}${alsoText}\n현재가 ${fmt(bars.last)}${a.message ? `\n메모: ${a.message}` : ''}`);
          fired++;
          next.firedAt = now;
          if (a.frequency === 'once') next.done = true;
        }
      }
      writes.push(a.id, JSON.stringify(next));
    }
  }
  if (writes.length) await redis([['HSET', SERVER_STATE, ...writes]]);
  return { checked: watch.length, fired, errors };
}

/** Creates the 5-minute QStash schedule for this site, replacing an older one for the same address. */
async function schedule(host: string, passcode: string, minutes: number): Promise<{ scheduleId: string; destination: string; minutes: number }> {
  // The Vercel integration may put a custom prefix in front (STORAGE_QSTASH_TOKEN and so on).
  const env = (suffix: string) => process.env[suffix] ?? Object.entries(process.env).find(([k, v]) => k.endsWith(`_${suffix}`) && v)?.[1];
  const token = env('QSTASH_TOKEN');
  if (!token) throw new Error('QStash 토큰(QSTASH_TOKEN)이 없습니다. Vercel → Storage에서 Upstash QStash를 이 프로젝트에 연결하고 Redeploy해 주세요.');
  const base = (env('QSTASH_URL') ?? 'https://qstash.upstash.io').replace(/\/$/, '');
  const destination = `https://${host}/api/alerts?fn=check`;
  const auth = { authorization: `Bearer ${token}` };
  const list = await fetch(`${base}/v2/schedules`, { headers: auth });
  if (list.ok) {
    const all = (await list.json().catch(() => [])) as Array<{ scheduleId: string; destination: string }>;
    for (const old of all) if (old.destination === destination) await fetch(`${base}/v2/schedules/${old.scheduleId}`, { method: 'DELETE', headers: auth });
  }
  const res = await fetch(`${base}/v2/schedules/${destination}`, {
    method: 'POST',
    headers: { ...auth, 'Upstash-Cron': minutes === 1 ? '* * * * *' : `*/${minutes} * * * *`, 'Upstash-Method': 'GET', 'Upstash-Forward-X-Scandle-Passcode': passcode },
  });
  const json = (await res.json().catch(() => null)) as { scheduleId?: string; error?: string } | null;
  if (!res.ok || !json?.scheduleId) throw new Error(`QStash 예약 오류: ${json?.error ?? res.status}`);
  return { scheduleId: json.scheduleId, destination, minutes };
}

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('cache-control', 'no-store');
  const pass = process.env.SCANDLE_PASSCODE;
  const url = new URL(req.url ?? '/', 'http://x');
  const given = req.headers['x-scandle-passcode'] ?? req.query?.key ?? url.searchParams.get('key');
  if (!pass || given !== pass) {
    res.status(401).json({ error: '접속 비밀번호가 맞지 않습니다.' });
    return;
  }
  if (!redisConfig()) {
    res.status(500).json({ error: '클라우드 저장소(Upstash Redis)가 연결되지 않았습니다.' });
    return;
  }
  const fn = String(req.query?.fn ?? url.searchParams.get('fn') ?? 'check');
  try {
    if (fn === 'schedule') {
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
      // How often to check: 5 (default), 2 or 1 minutes. 1 needs QStash's paid plan (over 1,000 a day).
      const every = Number(req.query?.every ?? url.searchParams.get('every') ?? 5);
      res.status(200).json(await schedule(host, pass, [1, 2, 5].includes(every) ? every : 5));
      return;
    }
    if (fn === 'fired') {
      // The app fired an alert: send it now unless the server already did (once) or did lately (every).
      const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as { id?: unknown; text?: unknown; every?: unknown; barTf?: unknown };
      const id = typeof body.id === 'string' ? body.id : '';
      const text = typeof body.text === 'string' ? body.text.slice(0, 1000) : '';
      if (!id || !text) {
        res.status(400).json({ error: 'id and text are required' });
        return;
      }
      const [raw] = await redis([['HGET', SERVER_STATE, id]]);
      const seen = (typeof raw === 'string' ? JSON.parse(raw) : {}) as Seen;
      const now = Date.now();
      // An "every" alert sends once per bar of its own size (apps from before bar sizes: 15 minutes).
      const barTf = typeof body.barTf === 'string' ? body.barTf : undefined;
      const recent = barTf ? firedThisBar({ barTf }, seen.firedAt, now) : seen.firedAt !== undefined && now - seen.firedAt < REPEAT_GAP;
      if (seen.done || recent) {
        res.status(200).json({ ok: true, sent: false });
        return;
      }
      await telegram(text);
      const next: Seen = { ...seen, firedAt: now, ...(body.every ? {} : { done: true }) };
      await redis([['HSET', SERVER_STATE, id, JSON.stringify(next)]]);
      res.status(200).json({ ok: true, sent: true });
      return;
    }
    if (fn === 'test') {
      await telegram('✅ s.candle 텔레그램 알림이 연결되었습니다.');
      res.status(200).json({ ok: true });
      return;
    }
    res.status(200).json(await check({ host: String(req.headers['x-forwarded-host'] ?? req.headers.host ?? ''), passcode: pass }));
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
