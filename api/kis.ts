/**
 * Korea Investment & Securities (한국투자증권) Open API relay for s.candle.
 *
 * Runs as a Vercel serverless function. The browser cannot call KIS directly (no CORS), and the
 * app key and secret must never reach the browser, so this function holds them (Vercel environment
 * variables) and only exposes read-only quotes. It never calls an order or account endpoint.
 *
 * Environment variables (Vercel > Project > Settings > Environment Variables):
 *   KIS_APP_KEY, KIS_APP_SECRET   the KIS Developers app key and secret
 *   SCANDLE_PASSCODE              a password the app sends, so no one else can use this relay
 *
 * GET /api/kis?fn=candles&code=005930&tf=1D&before=<ms>&limit=300[&type=index]
 * GET /api/kis?fn=search&q=삼성
 * GET /api/kis?fn=symbol&code=005930
 * GET /api/kis?fn=ping
 */
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';

/** Vercel: calls are spaced out for KIS's per-second limit, so long histories need more than the default time. */
export const maxDuration = 60;

const BASE = 'https://openapi.koreainvestment.com:9443';
const KST = 9 * 3600_000;
const DAY = 86_400_000;

interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// ---------------------------------------------------------------- access token
// KIS issues at most one token a minute and warns against issuing them too often. A token lasts a
// day, so it is kept in memory while this instance is warm and in Upstash Redis (a key of its own,
// never synced to the app) so a cold start reuses it instead of asking KIS again.

let token: { value: string; expires: number } | null = null;
let tokenPromise: Promise<string> | null = null;

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const tok = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && tok ? { url: url.replace(/\/$/, ''), token: tok } : null;
}

/** The Redis key, tied to the app key so a new app key never reuses an old app's token. */
function tokenKey(): string {
  return `scandle:kis:token:${createHash('sha256').update(process.env.KIS_APP_KEY ?? '').digest('hex').slice(0, 12)}`;
}

async function redisCall(command: unknown[]): Promise<unknown> {
  const cfg = redisConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(command),
    });
    const json = (await res.json().catch(() => null)) as { result?: unknown } | null;
    return res.ok ? (json?.result ?? null) : null;
  } catch {
    return null; // Redis is only a cache here; without it a token is issued as before.
  }
}

async function storedToken(): Promise<{ value: string; expires: number } | null> {
  const raw = await redisCall(['GET', tokenKey()]);
  try {
    const t = typeof raw === 'string' ? (JSON.parse(raw) as { value?: unknown; expires?: unknown }) : null;
    return t && typeof t.value === 'string' && typeof t.expires === 'number' ? { value: t.value, expires: t.expires } : null;
  } catch {
    return null;
  }
}

/** Forgets the token (KIS said it expired or is invalid): the next call issues a new one. */
function dropToken(): void {
  token = null;
  void redisCall(['DEL', tokenKey()]);
}

async function getToken(): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  if (tokenPromise) return tokenPromise;
  tokenPromise = (async () => {
    const saved = await storedToken();
    if (saved && saved.expires > Date.now() + 10 * 60_000) {
      token = saved;
      return saved.value;
    }
    const res = await fetch(`${BASE}/oauth2/tokenP`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ grant_type: 'client_credentials', appkey: process.env.KIS_APP_KEY, appsecret: process.env.KIS_APP_SECRET }),
    });
    const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string; msg1?: string };
    if (!res.ok || !json.access_token) throw new Error(`한투 토큰 발급 실패: ${json.error_description ?? json.msg1 ?? res.status}`);
    token = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 86_400) * 1000 };
    const ttl = Math.max(60, Math.floor((token.expires - Date.now()) / 1000) - 60);
    await redisCall(['SET', tokenKey(), JSON.stringify(token), 'EX', ttl]);
    return token.value;
  })();
  try {
    return await tokenPromise;
  } finally {
    tokenPromise = null;
  }
}

let lastCall = 0;
async function kis(path: string, trId: string, params: Record<string, string>): Promise<any> {
  // KIS limits calls per second per app (new apps get a lower limit), and several relay instances can
  // run at once. Space calls out here and retry the "too many per second" answer a few times.
  for (let attempt = 0; ; attempt++) {
    try {
      return await kisOnce(path, trId, params);
    } catch (e) {
      const busy = e instanceof Error && /초당|EGW00201/.test(e.message);
      if (!busy || attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 300 + attempt * 300 + Math.random() * 200));
    }
  }
}

async function kisOnce(path: string, trId: string, params: Record<string, string>): Promise<any> {
  const wait = lastCall + 260 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const t = await getToken();
  const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      authorization: `Bearer ${t}`,
      appkey: process.env.KIS_APP_KEY ?? '',
      appsecret: process.env.KIS_APP_SECRET ?? '',
      tr_id: trId,
      custtype: 'P',
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || (json.rt_cd !== undefined && json.rt_cd !== '0')) {
    if (json?.msg_cd === 'EGW00123' || json?.msg_cd === 'EGW00121') dropToken(); // expired or invalid token: issue a new one next time
    throw new Error(`한투 응답 오류: ${json?.msg1 ?? res.status}`);
  }
  return json;
}

// ---------------------------------------------------------------- helpers

const ymd = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10).replace(/-/g, '');
/** "20261204" + "093000" (KST) to UTC ms. */
const kstTime = (date: string, hms = '000000') =>
  Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +hms.slice(0, 2), +hms.slice(2, 4), +hms.slice(4, 6)) - KST;
const num = (v: unknown) => Number(v ?? 0);

/** Groups bars into buckets keyed by `keyOf` (start time of the bucket). */
function group(bars: Bar[], keyOf: (t: number) => number): Bar[] {
  const out: Bar[] = [];
  for (const b of bars) {
    const k = keyOf(b.time);
    const last = out[out.length - 1];
    if (last && last.time === k) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({ ...b, time: k });
  }
  return out;
}

// ---------------------------------------------------------------- daily and longer

const PERIOD: Record<string, string> = { '1D': 'D', '1W': 'W', '1M': 'M', '6M': 'M', '1Y': 'Y' };

/** One page of daily-or-longer rows, newest first, already parsed. `next` is the date to ask for next (older). */
type Page = { bars: Bar[]; next: string | null };

const dateUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));

/**
 * Daily and longer bars. Each bar is stamped at 00:00 UTC of its date, like the crypto sources, so
 * the app's calendar buckets (weeks from Monday, months from the 1st) line up.
 */
async function periodBars(tf: string, before: number, limit: number, page: (end: string) => Promise<Page>): Promise<Bar[]> {
  const want = tf === '6M' ? limit * 6 : limit;
  let end: string | null = ymd(Math.min(before - 1, Date.now()));
  const all: Bar[] = [];
  for (let i = 0; i < 12 && end && all.length < want; i++) {
    const res = await page(end);
    if (res.bars.length === 0) break;
    all.push(...res.bars);
    end = res.next;
  }
  let bars = all.sort((a, b) => a.time - b.time).filter((b, i, arr) => i === 0 || b.time !== arr[i - 1].time);
  // KIS dates weekly bars by their first trading day and monthly bars by the first or last; snap them
  // to Monday and to the 1st so they match the app's buckets.
  if (tf === '1W') bars = group(bars, (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
  if (tf === '1M' || tf === '6M') bars = group(bars, (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); });
  if (tf === '6M') {
    // Half-years starting January and July, like TradingView.
    bars = group(bars, (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() < 6 ? 0 : 6, 1); });
  }
  return bars.filter((b) => b.time < before).slice(-limit);
}

const olderThan = (rows: Array<{ time: number }>, minRows: number): string | null =>
  rows.length < minRows ? null : ymd(Math.min(...rows.map((r) => r.time)) - KST - 1);

/** Korean stocks (J) and indexes (U): date range ending at `end`, up to 100 rows. */
function domesticPage(code: string, tf: string, index: boolean) {
  return async (end: string): Promise<Page> => {
    const params = {
      FID_COND_MRKT_DIV_CODE: index ? 'U' : 'J',
      FID_INPUT_ISCD: code,
      FID_INPUT_DATE_1: '19800101',
      FID_INPUT_DATE_2: end,
      FID_PERIOD_DIV_CODE: PERIOD[tf],
      ...(index ? {} : { FID_ORG_ADJ_PRC: '0' }),
    };
    const json = index
      ? await kis('/uapi/domestic-stock/v1/quotations/inquire-daily-indexchartprice', 'FHKUP03500100', params)
      : await kis('/uapi/domestic-stock/v1/quotations/inquire-daily-itemchartprice', 'FHKST03010100', params);
    const bars: Bar[] = [];
    for (const r of (json.output2 ?? []) as any[]) {
      if (!r?.stck_bsop_date) continue;
      const close = num(r.stck_clpr ?? r.bstp_nmix_prpr);
      if (!close) continue;
      const open = num(r.stck_oprc ?? r.bstp_nmix_oprc);
      bars.push({
        time: dateUtc(r.stck_bsop_date),
        open: open || close,
        high: num(r.stck_hgpr ?? r.bstp_nmix_hgpr) || close,
        low: num(r.stck_lwpr ?? r.bstp_nmix_lwpr) || close,
        close,
        volume: num(r.acml_vol),
      });
    }
    return { bars, next: olderThan(bars, 40) };
  };
}

/**
 * Overseas indexes (N: COMP, SPX, .DJI, NDX) and exchange rates (X: FX@KRW) through
 * inquire-daily-chartprice (FHKST03030100).
 */
export const OVERSEAS: Record<string, { market: 'N' | 'X'; code: string; name: string }> = {
  COMP: { market: 'N', code: 'COMP', name: '나스닥 종합' },
  NDX: { market: 'N', code: 'NDX', name: '나스닥 100' },
  SPX: { market: 'N', code: 'SPX', name: 'S&P 500' },
  '.DJI': { market: 'N', code: '.DJI', name: '다우존스' },
  USDKRW: { market: 'X', code: 'FX@KRW', name: '달러/원 환율' },
};

function overseasIndexPage(key: string, tf: string) {
  const o = OVERSEAS[key];
  return async (end: string): Promise<Page> => {
    const json = await kis('/uapi/overseas-price/v1/quotations/inquire-daily-chartprice', 'FHKST03030100', {
      FID_COND_MRKT_DIV_CODE: o.market,
      FID_INPUT_ISCD: o.code,
      FID_INPUT_DATE_1: '19800101',
      FID_INPUT_DATE_2: end,
      FID_PERIOD_DIV_CODE: PERIOD[tf],
    });
    const bars: Bar[] = [];
    for (const r of (json.output2 ?? []) as any[]) {
      if (!r?.stck_bsop_date) continue;
      const close = num(r.ovrs_nmix_prpr);
      if (!close) continue;
      bars.push({
        time: dateUtc(r.stck_bsop_date),
        open: num(r.ovrs_nmix_oprc) || close,
        high: num(r.ovrs_nmix_hgpr) || close,
        low: num(r.ovrs_nmix_lwpr) || close,
        close,
        volume: num(r.acml_vol),
      });
    }
    return { bars, next: olderThan(bars, 40) };
  };
}

/** US stocks and ETFs: dailyprice (HHDFS76240000) walks back from a base date, 100 rows a call. */
const US_EXCHANGES = ['NAS', 'NYS', 'AMS'] as const;
const usExchange = new Map<string, string>();

async function usRows(excd: string, symb: string, tf: string, bymd: string): Promise<any[]> {
  const json = await kis('/uapi/overseas-price/v1/quotations/dailyprice', 'HHDFS76240000', {
    AUTH: '',
    EXCD: excd,
    SYMB: symb,
    GUBN: tf === '1W' ? '1' : tf === '1M' || tf === '6M' ? '2' : '0',
    BYMD: bymd,
    MODP: '1',
  });
  return ((json.output2 ?? []) as any[]).filter((r) => r && r.xymd && num(r.clos));
}

function usPage(symb: string, tf: string) {
  return async (end: string): Promise<Page> => {
    let excd = usExchange.get(symb);
    let rows: any[] = [];
    if (excd) rows = await usRows(excd, symb, tf, end);
    else {
      // The ticker alone does not say where it trades; try NASDAQ, NYSE, then NYSE American.
      for (const x of US_EXCHANGES) {
        rows = await usRows(x, symb, tf, end);
        if (rows.length > 0) {
          excd = x;
          usExchange.set(symb, x);
          break;
        }
      }
    }
    const bars: Bar[] = rows.map((r) => {
      const close = num(r.clos);
      return {
        time: dateUtc(r.xymd),
        open: num(r.open) || close,
        high: num(r.high) || close,
        low: num(r.low) || close,
        close,
        volume: num(r.tvol),
      };
    });
    return { bars, next: olderThan(bars, 60) };
  };
}

// ---------------------------------------------------------------- minutes (up to a year back, 120 per call)

const MINUTES: Record<string, number> = { '1m': 1, '5m': 5, '15m': 15, '1h': 60, '4h': 240 };

async function minuteBars(code: string, tf: string, before: number, limit: number): Promise<Bar[]> {
  const span = MINUTES[tf];
  const want = limit * span;
  const ones: Bar[] = [];
  // Walk back from `before`: each call returns up to 120 one-minute bars ending at the given date and time.
  let cursor = Math.min(before - 1, Date.now());
  for (let i = 0; i < 25 && ones.length < want; i++) {
    const d = new Date(cursor + KST);
    const date = d.toISOString().slice(0, 10).replace(/-/g, '');
    const hms = d.toISOString().slice(11, 19).replace(/:/g, '');
    const time = hms > '153000' ? '153000' : hms < '090000' ? null : hms;
    if (!time) {
      cursor = kstTime(date) - 1 - 8 * 3600_000; // previous day, 15:59 KST
      continue;
    }
    const json = await kis('/uapi/domestic-stock/v1/quotations/inquire-time-dailychartprice', 'FHKST03010230', {
      FID_COND_MRKT_DIV_CODE: 'J',
      FID_INPUT_ISCD: code,
      FID_INPUT_HOUR_1: time,
      FID_INPUT_DATE_1: date,
      FID_PW_DATA_INCU_YN: 'Y',
      FID_FAKE_TICK_INCU_YN: '',
    });
    const rows: any[] = (json.output2 ?? []).filter((r: any) => r && r.stck_bsop_date && r.stck_cntg_hour);
    if (rows.length === 0) {
      cursor = kstTime(date) - 1 - 8 * 3600_000;
      continue;
    }
    for (const r of rows) {
      ones.push({
        time: kstTime(r.stck_bsop_date, r.stck_cntg_hour),
        open: num(r.stck_oprc),
        high: num(r.stck_hgpr),
        low: num(r.stck_lwpr),
        close: num(r.stck_prpr),
        volume: num(r.cntg_vol),
      });
    }
    const oldest = rows[rows.length - 1];
    cursor = kstTime(oldest.stck_bsop_date, oldest.stck_cntg_hour) - 60_000;
  }
  const sorted = ones.sort((a, b) => a.time - b.time).filter((b, i, arr) => b.time < before && (i === 0 || b.time !== arr[i - 1].time));
  if (span === 1) return sorted.slice(-limit);
  // Buckets counted from the 09:00 KST open, so 1h bars start at 9, 10, ... and 4h bars at 9:00 and 13:00.
  const bars = group(sorted, (t) => {
    const k = t + KST;
    const dayStart = k - (k % DAY);
    const open = dayStart + 9 * 3600_000;
    return open + Math.floor((k - open) / (span * 60_000)) * span * 60_000 - KST;
  });
  return bars.slice(-limit);
}

// ---------------------------------------------------------------- symbol list (KIS master files)

interface Listing {
  code: string;
  name: string;
  market: 'KOSPI' | 'KOSDAQ';
  group: string;
}

let listings: Listing[] | null = null;

function unzipFirst(buf: Buffer): Buffer {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const method = buf.readUInt16LE(cdOffset + 10);
  const size = buf.readUInt32LE(cdOffset + 20);
  const local = buf.readUInt32LE(cdOffset + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  return method === 0 ? data : inflateRawSync(data);
}

async function loadMaster(file: string, market: Listing['market'], tail: number): Promise<Listing[]> {
  const res = await fetch(`https://new.real.download.dws.co.kr/common/master/${file}.mst.zip`);
  if (!res.ok) throw new Error(`종목 목록을 받지 못했습니다 (${res.status})`);
  const text = new TextDecoder('euc-kr').decode(unzipFirst(Buffer.from(await res.arrayBuffer())));
  const out: Listing[] = [];
  for (const row of text.split('\n')) {
    if (row.length <= tail + 21) continue;
    const head = row.slice(0, row.length - tail);
    const code = head.slice(0, 9).trim();
    const name = head.slice(21).trim();
    if (/^[0-9A-Z]{6}$/.test(code) && name) out.push({ code, name, market, group: row.slice(row.length - tail, row.length - tail + 2) });
  }
  return out;
}

async function getListings(): Promise<Listing[]> {
  if (listings) return listings;
  const [kospi, kosdaq] = await Promise.all([loadMaster('kospi_code', 'KOSPI', 228), loadMaster('kosdaq_code', 'KOSDAQ', 222)]);
  listings = [...kospi, ...kosdaq];
  return listings;
}

const INDEXES: Listing[] = [
  { code: '0001', name: '코스피', market: 'KOSPI', group: 'IX' },
  { code: '1001', name: '코스닥', market: 'KOSDAQ', group: 'IX' },
  { code: '2001', name: '코스피200', market: 'KOSPI', group: 'IX' },
];

// ---------------------------------------------------------------- handler

export default async function handler(req: any, res: any): Promise<void> {
  res.setHeader('cache-control', 'no-store');
  const q = req.query ?? {};
  const pass = process.env.SCANDLE_PASSCODE;
  if (!process.env.KIS_APP_KEY || !process.env.KIS_APP_SECRET || !pass) {
    res.status(500).json({ error: 'Vercel 환경 변수 KIS_APP_KEY, KIS_APP_SECRET, SCANDLE_PASSCODE 를 먼저 넣어 주세요.' });
    return;
  }
  if (req.headers['x-scandle-passcode'] !== pass) {
    res.status(401).json({ error: '접속 비밀번호가 맞지 않습니다.' });
    return;
  }
  try {
    switch (q.fn) {
      case 'ping':
        await getToken();
        res.status(200).json({ ok: true });
        return;
      case 'candles': {
        const code = String(q.code ?? '').toUpperCase();
        const tf = String(q.tf ?? '1D');
        const type = String(q.type ?? 'stock');
        const before = Number(q.before) || Date.now() + DAY;
        const limit = Math.max(1, Math.min(Number(q.limit) || 300, 1000));
        let bars: Bar[];
        if (type === 'us' || type === 'overseas') {
          if (!PERIOD[tf]) throw new Error('해외 종목은 날·주·달·6달 봉만 볼 수 있습니다.');
          if (type === 'overseas') {
            if (!OVERSEAS[code]) throw new Error('지원하지 않는 해외 지수입니다.');
            bars = await periodBars(tf, before, limit, overseasIndexPage(code, tf));
          } else {
            if (!/^[A-Z][A-Z.]{0,9}$/.test(code)) throw new Error('미국 종목 티커가 올바르지 않습니다.');
            bars = await periodBars(tf, before, limit, usPage(code, tf));
          }
        } else {
          const index = type === 'index';
          if (!/^[0-9A-Z]{4,6}$/.test(code)) throw new Error('종목 코드가 올바르지 않습니다.');
          if (PERIOD[tf]) bars = await periodBars(tf, before, limit, domesticPage(code, tf, index));
          else if (MINUTES[tf] && !index) bars = await minuteBars(code, tf, before, limit);
          else throw new Error('지원하지 않는 봉 단위입니다.');
        }
        res.status(200).json({ bars });
        return;
      }
      case 'search': {
        const term = String(q.q ?? '').trim().toUpperCase();
        const all = [...INDEXES, ...(await getListings())];
        const hits = term
          ? all.filter((l) => l.code.startsWith(term) || l.name.toUpperCase().includes(term))
          : INDEXES.concat(all.filter((l) => ['005930', '000660', '373220', '005380', '035420'].includes(l.code)));
        res.status(200).json({ symbols: hits.slice(0, 50) });
        return;
      }
      case 'symbol': {
        const code = String(q.code ?? '');
        const hit = INDEXES.find((l) => l.code === code) ?? (await getListings()).find((l) => l.code === code) ?? null;
        res.status(200).json({ symbol: hit });
        return;
      }
      default:
        res.status(400).json({ error: 'unknown fn' });
    }
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
