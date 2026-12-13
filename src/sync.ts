/**
 * Cloud sync (api/sync.ts): what this browser keeps in local storage — drawings, folders,
 * watchlist, layout, canvas and tool settings, imported CSV data — is copied to the user's own
 * Upstash database and back, so every browser and phone shows the same charts.
 *
 * Each key carries the time it last changed here; the newer side wins, key by key. API keys, the
 * Provider API keys travel too; the relay passcode, caches and the drawing clipboard stay here.
 */
import { h } from './ui/dom';
import { createModal } from './ui/modal';

const META_KEY = 'scandle.sync.meta';
const DIRTY_KEY = 'scandle.sync.dirty';
const OFF_KEY = 'scandle.sync.off';
/** Set once this browser has taken the cloud's copy; before that, the cloud wins every key it has. */
const JOINED_KEY = 'scandle.sync.joined';
/** What a pull replaced here, so it can be put back. */
const BACKUP_KEY = 'scandle.sync.backup';
const MAX_BACKUP_CHARS = 2_000_000;
const PASS_KEY = 'kandle:apikey:kis';
const ENDPOINT = '/api/sync';
/** Vercel functions accept bodies up to about 4.5 MB; stay well under it per request. */
const MAX_BATCH_CHARS = 3_000_000;

export function isSyncedKey(key: string): boolean {
  if (key.startsWith('kandle:')) {
    // Data-provider keys (Twelve Data, Alpaca …) travel too, so a new device fills them in. The KIS
    // entry holds the passcode that unlocks sync itself, and the KIS keys live in Vercel anyway.
    if (key === PASS_KEY) return false;
    return !/^kandle:(symbols\d*|probe|agent|side-panel)(:|$)/.test(key);
  }
  if (key.startsWith('kandle.')) return true;
  if (key.startsWith('scandle.')) return !/^scandle\.(sync\.|drawing-clipboard|selbar\.pos)/.test(key);
  return false;
}

type Status = 'off' | 'idle' | 'syncing' | 'error';
let status: Status = 'off';
let lastError = '';
let lastSynced = 0;
const listeners = new Set<() => void>();
const setStatus = (s: Status, err = '') => {
  status = s;
  lastError = err;
  if (s === 'idle') lastSynced = Date.now();
  for (const fn of listeners) fn();
};

const ls = () => window.localStorage;
const readJson = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(ls().getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
};

let meta: Record<string, number> = {};
let dirty = new Set<string>();
let applying = false;
let pushTimer = 0;
const rawSet = Storage.prototype.setItem;
const rawRemove = Storage.prototype.removeItem;

const saveMeta = () => rawSet.call(ls(), META_KEY, JSON.stringify(meta));
const saveDirty = () => rawSet.call(ls(), DIRTY_KEY, JSON.stringify([...dirty]));

export function syncPasscode(): string | null {
  return readJson<{ passcode?: string }>(PASS_KEY, {}).passcode || null;
}

const joined = () => ls().getItem(JOINED_KEY) === '1';
const enabled = () => !!syncPasscode() && ls().getItem(OFF_KEY) !== '1' && joined();

function touched(key: string): void {
  if (applying || !isSyncedKey(key)) return;
  meta[key] = Date.now();
  dirty.add(key);
  saveMeta();
  saveDirty();
  if (enabled()) {
    clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => void push(), 1500);
  }
}

/** Notices every change the app makes to local storage. */
function watchStorage(): void {
  Storage.prototype.setItem = function (key: string, value: string) {
    const before = this === ls() ? this.getItem(key) : null;
    rawSet.call(this, key, value);
    if (this === ls() && before !== value) touched(key);
  };
  Storage.prototype.removeItem = function (key: string) {
    const had = this === ls() && this.getItem(key) !== null;
    rawRemove.call(this, key);
    if (had) touched(key);
  };
}

async function call(method: 'GET' | 'POST', body?: unknown, fn = ''): Promise<any> {
  const res = await fetch(fn ? `${ENDPOINT}?fn=${fn}` : ENDPOINT, {
    method,
    headers: { 'x-scandle-passcode': syncPasscode() ?? '', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? `동기화 서버 오류 (${res.status})`);
  return json;
}

let pushing: Promise<void> | null = null;
async function push(): Promise<void> {
  if (!enabled() || dirty.size === 0) return;
  if (pushing) return pushing;
  pushing = (async () => {
    setStatus('syncing');
    try {
      const keys = [...dirty];
      let batch: Record<string, { t: number; v: string | null }> = {};
      let size = 0;
      const flush = async () => {
        if (Object.keys(batch).length === 0) return;
        await call('POST', { items: batch });
        for (const k of Object.keys(batch)) if ((meta[k] ?? 0) <= batch[k].t) dirty.delete(k);
        saveDirty();
        batch = {};
        size = 0;
      };
      for (const k of keys) {
        const v = ls().getItem(k);
        const len = (v?.length ?? 0) + k.length + 40;
        if (size + len > MAX_BATCH_CHARS) await flush();
        batch[k] = { t: meta[k] ?? Date.now(), v };
        size += len;
      }
      await flush();
      setStatus('idle');
    } catch (e) {
      setStatus('error', e instanceof Error ? e.message : String(e));
    } finally {
      pushing = null;
    }
  })();
  return pushing;
}

/** Takes newer items from the cloud and queues local ones the cloud lacks. Returns the keys that changed here. */
async function pull(join = false): Promise<string[]> {
  if (!syncPasscode() || ls().getItem(OFF_KEY) === '1' || (!joined() && !join)) return [];
  setStatus('syncing');
  try {
    const { items } = (await call('GET')) as { items: Record<string, { t: number; v: string | null }> };
    const changed: string[] = [];
    const first = !joined();
    const backup = readJson<Record<string, string>>(BACKUP_KEY, {});
    let backedUp = false;
    applying = true;
    try {
      for (const [k, it] of Object.entries(items ?? {})) {
        if (!isSyncedKey(k)) continue;
        if (first) dirty.delete(k);
        else if (dirty.has(k)) continue;
        if (first || it.t > (meta[k] ?? 0)) {
          const old = ls().getItem(k);
          if (old === it.v) {
            meta[k] = it.t;
            continue;
          }
          if (old !== null && !k.includes(':csv:data') && old.length < MAX_BACKUP_CHARS) {
            backup[k] = old;
            backedUp = true;
          }
          if (it.v === null) rawRemove.call(ls(), k);
          else rawSet.call(ls(), k, it.v);
          meta[k] = it.t;
          changed.push(k);
        }
      }
    } finally {
      applying = false;
    }
    // The app picks up settings that arrive after it has started (a slow first pull).
    if (changed.length) window.dispatchEvent(new CustomEvent('scandle:synced', { detail: changed }));
    if (backedUp) {
      let size = 0;
      const kept: Record<string, string> = {};
      for (const [k, v] of Object.entries(backup).reverse()) {
        if (size + v.length > MAX_BACKUP_CHARS) break;
        kept[k] = v;
        size += v.length;
      }
      try {
        rawSet.call(ls(), BACKUP_KEY, JSON.stringify(kept));
      } catch {
        /* storage full: no backup this time */
      }
    }
    rawSet.call(ls(), JOINED_KEY, '1');
    // What only this browser has (a first sync, or edits made offline) goes up.
    for (let i = 0; i < ls().length; i++) {
      const k = ls().key(i);
      if (!k || !isSyncedKey(k)) continue;
      const remote = items?.[k];
      if (!remote || (meta[k] ?? 0) > remote.t) {
        if (!meta[k]) meta[k] = Date.now();
        dirty.add(k);
      }
    }
    saveMeta();
    saveDirty();
    setStatus('idle');
    void push();
    return changed;
  } catch (e) {
    setStatus('error', e instanceof Error ? e.message : String(e));
    return [];
  }
}

/** Another device's chart position alone is no reason to reload this one. */
const worthReload = (keys: string[]) => keys.some((k) => !/^kandle:(layout|multichart)$/.test(k));

/**
 * Starts sync before the app reads local storage, so it opens with the latest charts. Waits at
 * most `waitMs` for the cloud; a slow network just means this session starts from local data.
 */
export async function startSync(waitMs = 4000): Promise<void> {
  meta = readJson<Record<string, number>>(META_KEY, {});
  dirty = new Set(readJson<string[]>(DIRTY_KEY, []));
  watchStorage();
  // Browsers that already synced before the join step existed keep their place.
  if (!joined() && Object.keys(meta).length > 0 && syncPasscode() && ls().getItem('scandle.sync.v2') === null && ls().getItem(DIRTY_KEY) !== null) {
    rawSet.call(ls(), JOINED_KEY, '1');
  }
  rawSet.call(ls(), 'scandle.sync.v2', '1');
  if (enabled()) await Promise.race([pull(), new Promise((r) => setTimeout(r, waitMs))]);
  else setStatus('off');
  // Back in the tab: take what other devices changed meanwhile, reloading when this chart changed.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      void push();
      return;
    }
    void pull().then((keys) => {
      if (worthReload(keys)) window.location.reload();
    });
  });
  window.addEventListener('pagehide', () => void push());
  // After the chart has settled, and after other devices' last backup time has arrived.
  setTimeout(() => maybeRemindBackup(), 4000);
  window.addEventListener('online', () => void push());
}

/** Topbar button: cloud state, and the dialog to turn sync on or sync now. */
export function createSyncButton(): HTMLElement {
  const btn = h('button', { class: 'icon-btn sync-btn', 'aria-label': '클라우드 동기화' }) as HTMLButtonElement;
  const paint = () => {
    const icons: Record<Status, string> = { off: '☁︎', idle: '☁︎', syncing: '⟳', error: '⚠' };
    btn.textContent = icons[status];
    btn.classList.toggle('on', status === 'idle' || status === 'syncing');
    btn.classList.toggle('err', status === 'error');
    btn.title =
      status === 'off'
        ? '클라우드 동기화 꺼짐 (눌러서 켜기)'
        : status === 'error'
          ? `동기화 오류: ${lastError}`
          : status === 'syncing'
            ? '동기화 중…'
            : `동기화됨 ${lastSynced ? new Date(lastSynced).toLocaleTimeString() : ''}`;
  };
  listeners.add(paint);
  paint();
  btn.addEventListener('click', () => openSyncDialog());
  return btn;
}

const isKeyEntry = (k: string) => k.startsWith('kandle:apikey:');

/** Everything sync carries, as a file. API keys only when asked for. */
function exportBackup(withKeys: boolean): number {
  const items: Record<string, string> = {};
  for (let i = 0; i < ls().length; i++) {
    const k = ls().key(i);
    if (!k || !isSyncedKey(k) || (!withKeys && isKeyEntry(k))) continue;
    items[k] = ls().getItem(k) ?? '';
  }
  const data = { app: 's.candle', kind: 'backup', exportedAt: new Date().toISOString(), items };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `s.candle-백업-${new Date().toISOString().slice(0, 10)}.json` }) as HTMLAnchorElement;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  ls().setItem(BACKUP_LAST, String(Date.now()));
  return Object.keys(items).length;
}

// ---------------------------------------------------------------- backup reminder
// A local backup (a file kept on the computer itself), apart from the cloud. On a PC a reminder
// comes up once the chosen period has passed since the last backup file; phones are left alone.
const BACKUP_EVERY = 'scandle.backup.every';
const BACKUP_LAST = 'scandle.backup.last';
const BACKUP_SNOOZE = 'scandle.backup.snooze';
const DAY = 86_400_000;
type BackupEvery = 'off' | 'week' | 'month';
const backupEvery = (): BackupEvery => {
  const v = ls().getItem(BACKUP_EVERY);
  return v === 'off' || v === 'month' ? v : 'week';
};
const periodMs = (e: BackupEvery) => (e === 'month' ? 30 : 7) * DAY;

export function maybeRemindBackup(force = false): void {
  const every = backupEvery();
  if (!force) {
    if (every === 'off' || window.matchMedia('(max-width: 640px)').matches) return;
    if (sessionStorage.getItem('scandle.backup.shown') === '1') return;
    const now = Date.now();
    const last = Number(ls().getItem(BACKUP_LAST)) || 0;
    const snooze = Number(ls().getItem(BACKUP_SNOOZE)) || 0;
    if (now - last < periodMs(every) || now < snooze) return;
  }
  sessionStorage.setItem('scandle.backup.shown', '1');
  const last = Number(ls().getItem(BACKUP_LAST)) || 0;
  const span = every === 'month' ? '한 달' : '일주일';
  const modal = createModal('정기 백업 알림', { className: 'modal-small backup-remind' });
  const quiet = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const state = h('p', { class: 'small' });
  const close = () => {
    if (quiet.checked) ls().setItem(BACKUP_SNOOZE, String(Date.now() + periodMs(every === 'off' ? 'week' : every)));
    modal.close();
    modal.root.remove();
  };
  modal.body.append(
    h('p', {}, last ? `마지막 백업 파일: ${Math.floor((Date.now() - last) / DAY)}일 전 (${new Date(last).toLocaleDateString()})` : '아직 백업 파일을 내려받은 적이 없습니다.'),
    h('p', { class: 'muted small' }, '클라우드와 별도로 백업 파일을 이 컴퓨터에 저장해 두세요(로컬 백업). 클라우드에 문제가 생기거나 잘못 덮어써져도 이 파일로 되돌릴 수 있습니다. 드로잉·관심종목·메모·설정이 들어가고, API 키는 빠집니다.'),
    state,
    h(
      'div',
      { class: 'modal-actions' },
      h('button', {
        class: 'btn btn-primary',
        onclick: () => {
          const n = exportBackup(false);
          state.textContent = `${n}개 항목을 파일로 내려받았습니다.`;
        },
      }, '백업 파일 내려받기'),
    ),
    h(
      'div',
      { class: 'modal-actions backup-remind-foot' },
      h('label', { class: 'small' }, quiet, ` ${span}간 보지 않기`),
      h('span', { class: 'se-spacer' }),
      h('button', { class: 'btn', onclick: close }, '확인'),
    ),
  );
  modal.open();
}

/** Puts a backup file back: its keys replace these, and sync (when on) spreads them. */
function importBackup(state: HTMLElement): void {
  const input = h('input', { type: 'file', accept: '.json,application/json' }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as { kind?: string; items?: Record<string, unknown> };
      const entries = Object.entries(data.items ?? {}).filter(([k, v]) => isSyncedKey(k) && typeof v === 'string') as Array<[string, string]>;
      if (data.kind !== 'backup' || entries.length === 0) {
        state.textContent = 's.candle 백업 파일이 아닙니다.';
        return;
      }
      if (!window.confirm(`'${file.name}'의 ${entries.length}개 항목(드로잉·관심종목·설정 등)으로 지금 내용을 바꿉니다. 계속할까요?`)) return;
      for (const [k, v] of entries) ls().setItem(k, v);
      state.textContent = `${entries.length}개 항목을 복원했습니다. 새로고침합니다…`;
      await push();
      setTimeout(() => window.location.reload(), 800);
    } catch {
      state.textContent = '파일을 읽지 못했습니다.';
    }
  });
  input.click();
}

/** 텔레그램 알림: a test message through /api/alerts, and how the server checks run. */
function telegramSection(state: HTMLElement): HTMLElement {
  const test = async () => {
    state.textContent = '텔레그램으로 시험 메시지를 보내는 중…';
    try {
      const res = await fetch('/api/alerts?fn=test', { headers: { 'x-scandle-passcode': syncPasscode() ?? '' } });
      const json = await res.json().catch(() => null);
      state.textContent = res.ok ? '보냈습니다. 텔레그램을 확인해 보세요.' : `오류: ${json?.error ?? res.status}`;
    } catch (e) {
      state.textContent = `오류: ${e instanceof Error ? e.message : String(e)}`;
    }
  };
  // How often the server checks: 2 minutes fits QStash's free 1,000 messages a day (720);
  // every minute (1,440 a day) needs its pay-as-you-go plan.
  const every = h(
    'select',
    { class: 'text-input', 'aria-label': '확인 간격', title: '서버가 알림을 확인하는 간격' },
    h('option', { value: '5' }, '5분마다'),
    h('option', { value: '2' }, '2분마다 (무료 한도 안)'),
    h('option', { value: '1' }, '1분마다 (QStash 유료 필요)'),
  ) as HTMLSelectElement;
  every.value = '2';
  const makeSchedule = async () => {
    state.textContent = 'QStash 예약을 만드는 중…';
    try {
      const res = await fetch(`/api/alerts?fn=schedule&every=${every.value}`, { headers: { 'x-scandle-passcode': syncPasscode() ?? '' } });
      const json = await res.json().catch(() => null);
      state.textContent = res.ok
        ? `예약을 만들었습니다. 이제 ${json?.minutes ?? every.value}분마다 알림을 확인합니다.${every.value === '1' ? ' QStash 무료 요금제(하루 1,000건)로는 하루 중간에 멈추니, Upstash에서 사용량 요금제로 바꿔 주세요.' : ''}`
        : `오류: ${json?.error ?? res.status}`;
    } catch (e) {
      state.textContent = `오류: ${e instanceof Error ? e.message : String(e)}`;
    }
  };
  return h(
    'div',
    { class: 'sync-telegram' },
    h('p', { class: 'muted small' }, '텔레그램 알림: 창을 닫아도 바이낸스·바이비트·비트스탬프·코인베이스·OKX·크라켄·한투·Twelve Data 종목의 가격·선 알림이 텔레그램으로 옵니다. 동기화가 켜져 있어야 하고, Vercel에 텔레그램 봇 정보와 예약 실행(QStash)을 설정해야 합니다. 간격을 바꾸려면 고른 뒤 [예약 만들기]를 다시 누르세요(기존 예약을 바꿉니다).'),
    h(
      'div',
      { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', onclick: () => void test() }, '텔레그램 시험 메시지'),
      every,
      h('button', { class: 'btn btn-ghost', title: 'Upstash QStash에 고른 간격으로 알림을 확인하는 예약을 만듭니다', onclick: () => void makeSchedule() }, '예약 만들기'),
    ),
  );
}

function backupSection(state: HTMLElement): HTMLElement {
  const withKeys = h('input', { type: 'checkbox' }) as HTMLInputElement;
  return h(
    'div',
    { class: 'sync-backup' },
    h('p', { class: 'muted small' }, '파일 백업: 드로잉·폴더·관심종목·메모·설정·CSV를 파일 하나로 저장하고, 그 파일로 되돌립니다. 동기화를 켜지 않아도 쓸 수 있습니다.'),
    h('label', { class: 'small' }, withKeys, ' API 키도 포함 (파일을 남에게 주지 마세요)'),
    h(
      'div',
      { class: 'backup-every small' },
      h('span', {}, '정기 백업 알림 (PC)'),
      (() => {
        const sel = h('select', { class: 'text-input' },
          ...([['off', '끄기'], ['week', '매주'], ['month', '매달']] as const).map(([v, t]) => h('option', { value: v, selected: backupEvery() === v }, t)),
        ) as HTMLSelectElement;
        sel.addEventListener('change', () => {
          ls().setItem(BACKUP_EVERY, sel.value);
          ls().removeItem(BACKUP_SNOOZE);
        });
        return sel;
      })(),
      h('button', { class: 'btn btn-ghost', onclick: () => maybeRemindBackup(true) }, '알림 미리 보기'),
    ),
    h(
      'div',
      { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', onclick: () => (state.textContent = `${exportBackup(withKeys.checked)}개 항목을 파일로 저장했습니다.`) }, '파일로 내보내기'),
      h('button', { class: 'btn btn-ghost', onclick: () => importBackup(state) }, '파일에서 복원'),
    ),
  );
}

/** Lets the user pick a past moment and put the cloud (and this browser) back to it. */
function historySection(state: HTMLElement): HTMLElement {
  const box = h('div', { class: 'sync-history' });
  const select = h('select', { class: 'text-input' }) as HTMLSelectElement;
  const go = h('button', { class: 'btn btn-ghost', disabled: true }, '이 시점으로 되돌리기') as HTMLButtonElement;
  const load = h('button', { class: 'btn btn-ghost' }, '이전 시점 목록 보기') as HTMLButtonElement;
  load.addEventListener('click', async () => {
    if (!enabled()) return;
    load.disabled = true;
    try {
      const { points } = (await call('GET', undefined, 'points')) as { points: number[] };
      select.replaceChildren(...points.map((t) => h('option', { value: String(t) }, new Date(t).toLocaleString())));
      go.disabled = points.length === 0;
      if (points.length === 0) state.textContent = '저장된 이전 시점이 아직 없습니다.';
    } catch (e) {
      state.textContent = `오류: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      load.disabled = false;
    }
  });
  go.addEventListener('click', async () => {
    const at = Number(select.value);
    if (!at || !window.confirm(`${new Date(at).toLocaleString()} 직후 상태로 모든 기기를 되돌립니다. 계속할까요?`)) return;
    go.disabled = true;
    try {
      await push();
      const { restored } = (await call('POST', { at }, 'restore')) as { restored: number };
      rawRemove.call(ls(), JOINED_KEY);
      await pull(true);
      state.textContent = `${restored}개 항목을 되돌렸습니다. 새로고침합니다…`;
      setTimeout(() => window.location.reload(), 800);
    } catch (e) {
      state.textContent = `오류: ${e instanceof Error ? e.message : String(e)}`;
      go.disabled = false;
    }
  });
  box.append(h('p', { class: 'muted small' }, '되돌리기: 클라우드에 남은 변경 이력(항목별 최근 40개, 30일)으로 원하는 시점의 상태로 돌아갑니다. 이 기능을 넣은 뒤의 변경부터 기록됩니다.'), h('div', { class: 'modal-actions' }, load), select, h('div', { class: 'modal-actions' }, go));
  return box;
}

export function openSyncDialog(): void {
  const modal = createModal('클라우드 동기화', {
    className: 'modal-small',
    onClose: () => {
      listeners.delete(paint);
      modal.root.remove();
    },
  });
  const pass = h('input', { class: 'text-input', type: 'password', placeholder: '접속 비밀번호 (SCANDLE_PASSCODE)', autocomplete: 'off' }) as HTMLInputElement;
  pass.value = syncPasscode() ?? '';
  const state = h('p', { class: 'small' });
  const history = historySection(state);
  const paint = () => {
    state.textContent =
      status === 'off'
        ? '꺼져 있습니다.'
        : status === 'error'
          ? `오류: ${lastError}`
          : status === 'syncing'
            ? '동기화 중…'
            : `켜져 있습니다. 마지막 동기화 ${lastSynced ? new Date(lastSynced).toLocaleString() : '-'}`;
  };
  listeners.add(paint);
  paint();
  const turnOn = async () => {
    const value = pass.value.trim();
    if (!value) return;
    const current = readJson<Record<string, string>>(PASS_KEY, {});
    rawSet.call(ls(), PASS_KEY, JSON.stringify({ ...current, passcode: value }));
    rawRemove.call(ls(), OFF_KEY);
    const keys = await pull(true);
    if (status === 'idle' && keys.length > 0) {
      state.textContent = '다른 기기의 차트를 받았습니다. 새로고침합니다…';
      setTimeout(() => window.location.reload(), 800);
    }
  };
  modal.body.append(
    h('p', { class: 'muted small' }, '드로잉·폴더·관심종목·설정·불러온 CSV를 내 Vercel 저장소에 올려, 다른 브라우저와 휴대폰에서도 같은 차트를 봅니다. 한투에 넣은 접속 비밀번호와 같은 비밀번호입니다. 트웰브 데이터 등 API 키도 함께 옮겨 새 기기에 자동으로 채웁니다(한투 키는 Vercel에 있어 따로 필요 없습니다).'),
    h('p', { class: 'muted small' }, '자동 동기화: 켜 두면 따로 누를 것이 없습니다. 무언가 바꾸면 1.5초 뒤 자동으로 올리고, 창을 닫거나 다른 앱으로 넘어갈 때와 인터넷이 다시 연결될 때도 올립니다. 이 창으로 돌아오면 다른 기기에서 바꾼 것을 받아 옵니다. 정해진 몇 분 주기는 없고, 바꿀 때마다 올립니다.'),
    pass,
    state,
    h(
      'div',
      { class: 'modal-actions' },
      ...(enabled()
        ? [
            h('button', {
              class: 'btn btn-ghost',
              onclick: () => {
                rawSet.call(ls(), OFF_KEY, '1');
                setStatus('off');
              },
            }, '끄기'),
            h('button', { class: 'btn btn-primary', onclick: () => void turnOn() }, '지금 동기화'),
          ]
        : [h('button', { class: 'btn btn-primary', onclick: () => void turnOn() }, '켜기')]),
    ),
    h(
      'div',
      { class: 'modal-actions sync-one-row' },
      h('button', {
        class: 'btn btn-ghost',
        title: '이 브라우저의 드로잉·관심종목·설정을 가장 최신으로 표시해 클라우드와 다른 기기에 퍼뜨립니다.',
        onclick: () => {
          if (!enabled()) return;
          const now = Date.now();
          for (let i = 0; i < ls().length; i++) {
            const k = ls().key(i);
            if (k && isSyncedKey(k)) {
              meta[k] = now;
              dirty.add(k);
            }
          }
          saveMeta();
          saveDirty();
          void push().then(() => {
            state.textContent = status === 'idle' ? '이 브라우저의 내용으로 클라우드를 덮어썼습니다.' : state.textContent;
          });
        },
      }, '이 브라우저 내용 올리기'),
      h('button', {
        class: 'btn btn-ghost',
        title: '동기화로 덮어쓰기 전의 이 브라우저 내용(관심종목·드로잉·설정)을 되살리고 클라우드에도 올립니다.',
        onclick: () => {
          const backup = readJson<Record<string, string>>(BACKUP_KEY, {});
          const keys = Object.keys(backup);
          if (keys.length === 0) {
            state.textContent = '되살릴 이전 데이터가 없습니다.';
            return;
          }
          for (const k of keys) ls().setItem(k, backup[k]);
          rawRemove.call(ls(), BACKUP_KEY);
          state.textContent = `${keys.length}개 항목을 되살렸습니다. 새로고침합니다…`;
          void push().finally(() => setTimeout(() => window.location.reload(), 800));
        },
      }, '덮어쓰기 전 데이터 되살리기'),
    ),
    history,
    telegramSection(state),
    backupSection(state),
  );
  modal.open();
  pass.focus();
}

/** For the More menu on phones: the cloud state in words. */
export function syncStatusText(): string {
  return status === 'off' ? '클라우드 동기화 (꺼짐)' : status === 'error' ? '클라우드 동기화 (오류)' : status === 'syncing' ? '클라우드 동기화 (동기화 중)' : '클라우드 동기화 (켜짐)';
}
