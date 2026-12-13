import type { Chart } from 'klinecharts';
import { CSV_SOURCE_ID } from '../data/csv';
import type { ActiveIndicator } from '../ui/indicatorPanel';
import { h } from '../ui/dom';
import { createModal } from '../ui/modal';
import { withName } from '../symbolNames';
import { ACTIVE_ONLY_KEY, LINES_KEY } from './lines';
import { alertBarTf, barTfLabel, describeAlert, drawingLabel, LINE_OVERLAYS, type Alert, type AlertEngine } from './engine';
import { TIMEFRAMES } from '../data/timeframes';
import { notificationPermission } from './notify';

const SOURCE_NAMES: Record<string, string> = { binance: 'Binance', bybit: 'Bybit', kis: '한국투자증권', twelvedata: 'Twelve Data', coinbase: 'Coinbase', okx: 'OKX', kraken: 'Kraken', bitstamp: 'Bitstamp', alpaca: 'Alpaca', polygon: 'Polygon', csv: 'CSV' };

export const BELL_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';

export interface AlertsPanelOptions {
  engine: AlertEngine;
  chart: () => Chart;
  symbol: () => { source: string; symbol: string };
  /** The main chart's timeframe now: the default bar size of "every" alerts. */
  timeframe: () => string;
  indicators: () => ActiveIndicator[];
  /** Creates an alert with the same rules as the agent's set_alert tool. */
  create: (params: Record<string, unknown>) => Promise<unknown>;
  toast: (message: string, kind?: 'info' | 'error') => void;
}

const DRAWINGS_GROUP = 'drawings';

/** The "Alerts" topbar button and the alert manager dialog. */
/**
 * The Telegram note under the alert form: open the first time, then it stays the way the user
 * left it (folded or open).
 */
/** Chart line settings: show alert lines, and only the alerts that are on. */
function lineSettings(): HTMLElement {
  const box = (key: string, label: string) => {
    const c = h('input', { type: 'checkbox' }) as HTMLInputElement;
    c.checked = localStorage.getItem(key) !== '0';
    c.addEventListener('change', () => localStorage.setItem(key, c.checked ? '1' : '0'));
    return h('label', { class: 'al-line-opt small' }, c, ` ${label}`);
  };
  return h('div', { class: 'al-line-opts' }, box(LINES_KEY, '차트에 알림 선 보이기'), box(ACTIVE_ONLY_KEY, '켜진 알림만'));
}

function telegramNote(): HTMLElement {
  const KEY = 'scandle.alerts.telegramNote';
  const details = document.createElement('details');
  details.className = 'al-telegram muted small';
  details.open = localStorage.getItem(KEY) !== 'closed';
  details.title =
    '텔레그램 연결 방법\n1) 텔레그램 @BotFather에서 /newbot으로 봇을 만들고 토큰을 받습니다.\n2) 봇에게 메시지를 한 번 보낸 뒤 getUpdates로 채팅 ID를 찾습니다.\n3) Vercel 환경 변수 TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID를 넣고 Redeploy합니다.\n4) Vercel Storage에서 Upstash QStash를 연결하고, ☁ 창에서 간격(2분 권장)을 고른 뒤 [예약 만들기]를 누릅니다.\n자세한 순서는 저장소 README에 있습니다.';
  details.append(
    h('summary', {}, '📨 텔레그램으로 받기'),
    h('p', {}, '클라우드 동기화가 켜져 있으면 바이낸스·바이비트·비트스탬프·코인베이스·OKX·크라켄·한투(국장 장중)·Twelve Data(미장 장중, 금·은·외환은 항상, 5분마다)의 가격·선 알림이 창을 닫아도 텔레그램으로 옵니다(☁ 창에서 고른 간격으로 확인). 지표 알림과 지표 조건이 붙은 알림은 창이 열려 있을 때만 울립니다. 연결 방법은 이 상자에 마우스를 올려 보세요.'),
  );
  details.addEventListener('toggle', () => localStorage.setItem(KEY, details.open ? 'open' : 'closed'));
  return details;
}

export function createAlertsPanel(options: AlertsPanelOptions) {
  const modal = createModal('알림', { className: 'modal-small alerts-modal' });
  const select = (label: string, items: Array<[string, string]>) =>
    h('select', { class: 'text-input al-input', 'aria-label': label }, ...items.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;

  const type = select('알림 종류', [
    ['price', '가격'],
    ['drawing', '그린 선'],
    ['indicator', '지표'],
  ]);
  const condition = select('조건', [
    ['crosses', '교차'],
    ['crosses_up', '상향 돌파'],
    ['crosses_down', '하향 돌파'],
    ['touches', '닿을 때'],
  ]);
  const level = h('input', { class: 'text-input al-input', type: 'number', step: 'any', 'aria-label': '가격', placeholder: '가격' }) as HTMLInputElement;
  const drawing = select('드로잉', []);
  const indicator = select('지표', []);
  const line = select('지표 선', []);
  const frequency = select('빈도', [
    ['once', '한 번만'],
    ['every_time', '매번 (봉당 한 번)'],
  ]);
  const barTf = select('기준 봉', []);
  const fillBarTfs = (value: string) => {
    barTf.replaceChildren(...TIMEFRAMES.map((tf) => h('option', { value: tf.id }, barTfLabel(tf.id))));
    barTf.value = TIMEFRAMES.some((tf) => tf.id === value) ? value : '15m';
  };
  const message = h('input', { class: 'text-input al-input', type: 'text', maxlength: 200, placeholder: '메시지 (선택)', 'aria-label': '메시지' }) as HTMLInputElement;
  const list = h('div', { class: 'al-list' });
  // 다중 조건: "그리고 RSI > 50" rows; the alert fires only when all of them hold too.
  const filtersBox = h('div', { class: 'al-filters' });
  const subjects = (): Array<[string, string]> => {
    const out: Array<[string, string]> = [['price', '가격']];
    const chart = options.chart();
    for (const i of options.indicators()) {
      const ind = chart.getIndicators({ id: i.id })[0];
      for (const f of ind?.figures ?? []) out.push([`${i.id}|${f.key}`, `${i.params.length ? `${i.name} ${i.params.join(', ')}` : i.name} · ${f.key}`]);
    }
    return out;
  };
  const addFilterRow = (preset?: { subject: string; op: string; level: number }) => {
    if (filtersBox.children.length >= 3) return options.toast('조건은 3개까지 더할 수 있습니다', 'error');
    const subject = select('조건 대상', subjects());
    const op = select('비교', [
      ['above', '보다 위'],
      ['below', '보다 아래'],
    ]);
    const value = h('input', { class: 'text-input al-input', type: 'number', step: 'any', placeholder: '값', 'aria-label': '값' }) as HTMLInputElement;
    const rowEl = h(
      'div',
      { class: 'al-filter' },
      h('span', { class: 'al-label' }, '그리고'),
      subject,
      op,
      value,
      h('button', { class: 'icon-btn tiny', type: 'button', title: '조건 빼기', 'aria-label': '조건 빼기', onclick: () => rowEl.remove(), html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' }),
    );
    if (preset) {
      if (![...subject.options].some((o) => o.value === preset.subject)) subject.append(h('option', { value: preset.subject }, '(차트에 없는 지표)'));
      subject.value = preset.subject;
      op.value = preset.op;
      value.value = String(preset.level);
    }
    filtersBox.append(rowEl);
  };
  const addFilterBtn = h('button', { class: 'btn small btn-ghost al-add-filter', type: 'button', title: '이 조건도 함께 맞을 때만 울리게 합니다', onclick: () => addFilterRow() }, '+ 그리고 조건 추가');
  const permissionNote = h('p', { class: 'muted small al-note' });
  const renderPermission = () => {
    const state = notificationPermission();
    if (options.symbol().source === CSV_SOURCE_ID) {
      permissionNote.textContent = '이 차트는 가져온 CSV 데이터라 갱신되지 않아 알림이 울리지 않습니다.';
      return;
    }
    permissionNote.textContent =
      state === 'denied'
        ? '이 사이트의 브라우저 알림이 막혀 있어, 앱 안에 표시하고 소리를 냅니다.'
        : state === 'unsupported'
          ? '이 브라우저는 알림을 지원하지 않아, 앱 안에 표시하고 소리를 냅니다.'
          : state === 'default'
            ? '첫 알림을 만들 때 알림 표시 권한을 묻습니다. 알림은 이 탭이 열려 있는 동안만 동작합니다.'
            : '이 탭이 열려 있는 동안 동작하며, 알림·메시지·소리로 알려 줍니다.';
  };

  const row = (label: string, control: HTMLElement, cls = '') => h('label', { class: `al-row ${cls}` }, h('span', { class: 'al-label' }, label), control);
  const levelRow = row('가격', level);
  const drawingRow = row('라인', drawing);
  const indicatorRow = row('지표', indicator);
  const lineRow = row('라인', line);
  const barTfRow = row('기준 봉', barTf);
  barTfRow.title = '매번 알림이 이 봉 하나에 한 번까지만 울립니다. 차트 시간 단위를 바꿔도 그대로입니다.';
  const syncFrequency = () => {
    barTfRow.hidden = frequency.value !== 'every_time';
  };
  frequency.addEventListener('change', syncFrequency);

  // 수정: the alert being edited, or null when the form makes a new one.
  let editing: Alert | null = null;
  const submitBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, '알림 만들기');
  const editNote = h('div', { class: 'al-edit-note small', hidden: true });
  const cancelBtn = h('button', { class: 'btn btn-ghost', type: 'button', hidden: true, onclick: () => stopEditing() }, '취소');
  const stopEditing = () => {
    editing = null;
    submitBtn.textContent = '알림 만들기';
    editNote.hidden = true;
    cancelBtn.hidden = true;
    message.value = '';
    filtersBox.replaceChildren();
    level.value = '';
    fillBarTfs(options.timeframe());
    syncForm();
    renderList();
  };

  const fillDrawings = () => {
    const chart = options.chart();
    const lines = chart.getOverlays({ groupId: DRAWINGS_GROUP }).filter((o) => o.currentStep === -1 && LINE_OVERLAYS.has(o.name));
    const precision = chart.getSymbol()?.pricePrecision ?? 2;
    drawing.replaceChildren(
      ...(lines.length === 0
        ? [h('option', { value: '' }, '이 차트에 선이 없습니다. 먼저 수평선이나 추세선을 그리세요.')]
        : lines.map((o) => {
            const values = o.points.map((p) => (typeof p.value === 'number' ? p.value.toFixed(precision) : '?'));
            return h('option', { value: o.id }, `${drawingLabel(o.name)} ${values.join(' to ')}`);
          })),
    );
  };

  const fillLines = () => {
    const chart = options.chart();
    const ind = chart.getIndicators({ id: indicator.value })[0];
    const keys = ind ? ind.figures.map((f) => f.key) : [];
    line.replaceChildren(...keys.map((k) => h('option', { value: k }, k)));
  };

  const fillIndicators = () => {
    const active = options.indicators();
    indicator.replaceChildren(
      ...(active.length === 0
        ? [h('option', { value: '' }, '차트에 지표가 없습니다')]
        : active.map((i) => h('option', { value: i.id }, i.params.length ? `${i.name} ${i.params.join(', ')}` : i.name))),
    );
    fillLines();
  };

  const syncForm = () => {
    const t = type.value;
    levelRow.hidden = t === 'drawing';
    drawingRow.hidden = t !== 'drawing';
    indicatorRow.hidden = t !== 'indicator';
    lineRow.hidden = t !== 'indicator';
    if (t === 'drawing') fillDrawings();
    if (t === 'indicator') fillIndicators();
    if (t === 'price' && !level.value) {
      const bars = options.chart().getDataList();
      const last = bars[bars.length - 1];
      if (last) level.value = String(last.close);
    }
  };
  type.addEventListener('change', () => {
    level.value = '';
    syncForm();
  });
  indicator.addEventListener('change', fillLines);

  const submit = async () => {
    const params: Record<string, unknown> = {
      type: type.value,
      condition: condition.value,
      frequency: frequency.value,
    };
    if (frequency.value === 'every_time') params.bar_tf = barTf.value;
    if (editing) params.replace_id = editing.id;
    if (message.value.trim()) params.message = message.value.trim();
    const also: Array<Record<string, unknown>> = [];
    for (const rowEl of filtersBox.children) {
      const [subject, op] = rowEl.querySelectorAll('select') as unknown as [HTMLSelectElement, HTMLSelectElement];
      const input = rowEl.querySelector('input') as HTMLInputElement;
      const v = Number(input.value);
      if (input.value.trim() === '' || !Number.isFinite(v)) {
        options.toast('추가 조건의 값을 입력하세요', 'error');
        input.focus();
        return;
      }
      const [id, lineKey] = subject.value.split('|');
      also.push(subject.value === 'price' ? { op: op.value, level: v } : { indicator_id: id, indicator_line: lineKey, op: op.value, level: v });
    }
    if (also.length) params.also = also;
    if (type.value !== 'drawing') {
      const v = Number(level.value);
      if (level.value.trim() === '' || !Number.isFinite(v)) {
        options.toast('가격을 입력하세요', 'error');
        level.focus();
        return;
      }
      params.level = v;
    }
    if (type.value === 'drawing') {
      if (!drawing.value) return options.toast('먼저 수평선이나 추세선을 그리세요', 'error');
      params.drawing_id = drawing.value;
    }
    if (type.value === 'indicator') {
      if (!indicator.value) return options.toast('먼저 지표를 추가하세요', 'error');
      params.indicator_id = indicator.value;
      params.indicator_line = line.value;
    }
    try {
      await options.create(params);
      const edited = editing !== null;
      message.value = '';
      filtersBox.replaceChildren();
      if (edited) stopEditing();
      setTimeout(renderPermission, 1500);
      options.toast(edited ? '알림을 수정했습니다' : '알림을 만들었습니다');
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  modal.body.append(
    h(
      'form',
      {
        class: 'al-form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          void submit();
        },
      },
      row('알림 대상', type),
      levelRow,
      drawingRow,
      indicatorRow,
      lineRow,
      row('조건', condition),
      filtersBox,
      h('div', { class: 'al-row' }, h('span', { class: 'al-label' }), addFilterBtn),
      row('조건', frequency),
      barTfRow,
      row('메시지', message),
      editNote,
      h('div', { class: 'modal-actions' }, cancelBtn, submitBtn),
      permissionNote,
      telegramNote(),
      lineSettings(),
    ),
    h('div', { class: 'col-title' }, '내 알림'),
    list,
  );

  const badge = h('span', { class: 'al-badge', hidden: true });
  const button = h(
    'button',
    { class: 'tb-btn', title: '알림', onclick: () => open() },
    h('span', { html: BELL_ICON }),
    h('span', { class: 'tb-label' }, '알림'),
    badge,
  );

  /** Fills the form with an alert to change it. */
  const startEditing = (a: Alert) => {
    const here = options.symbol();
    const sameChart = here.source === a.source && here.symbol === a.symbol;
    if (!sameChart && a.kind !== 'price') {
      options.toast(`선·지표 알림은 그 종목(${withName(a.source, a.symbol)}) 차트를 열고 수정해 주세요`, 'error');
      return;
    }
    editing = a;
    type.value = a.kind;
    level.value = a.level !== undefined ? String(a.level) : '';
    syncForm();
    if (a.kind === 'drawing' && a.drawing?.id) drawing.value = a.drawing.id;
    if (a.kind === 'indicator' && a.indicator?.id) {
      indicator.value = a.indicator.id;
      fillLines();
      line.value = a.indicator.line;
    }
    condition.value = a.condition;
    frequency.value = a.frequency === 'every' ? 'every_time' : 'once';
    fillBarTfs(alertBarTf(a));
    syncFrequency();
    message.value = a.message ?? '';
    filtersBox.replaceChildren();
    for (const f of a.also ?? []) addFilterRow({ subject: f.indicator ? `${f.indicator.id}|${f.indicator.line}` : 'price', op: f.op, level: f.level });
    submitBtn.textContent = '수정 저장';
    editNote.textContent = `수정 중: ${withName(a.source, a.symbol)} 알림. 저장하면 다시 켜집니다.`;
    editNote.hidden = false;
    cancelBtn.hidden = false;
    renderList();
    modal.body.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderList = () => {
    const alerts = options.engine.list().sort((a, b) => b.createdAt - a.createdAt);
    const activeCount = alerts.filter((a) => a.active).length;
    badge.hidden = activeCount === 0;
    badge.textContent = String(activeCount);
    list.replaceChildren(
      ...(alerts.length === 0
        ? [h('div', { class: 'empty' }, '아직 알림이 없습니다.')]
        : alerts.map((a) => {
            const status = a.active ? '켜짐' : a.triggeredAt ? '울림' : '일시정지';
            const state = a.active ? 'active' : a.triggeredAt ? 'triggered' : 'paused';
            // The symbol on its own line, the full condition under it (wrapping, never cut off).
            const cond = describeAlert(a).replace(`${a.symbol} `, '');
            const freq = a.frequency === 'every' ? `매번 (${barTfLabel(alertBarTf(a))}당 1회)` : '한 번만';
            return h(
              'div',
              { class: `al-item al-${state}${editing?.id === a.id ? ' al-editing' : ''}` },
              h(
                'div',
                { class: 'al-main', title: '눌러서 수정', onclick: () => startEditing(a) },
                h('div', { class: 'al-sym' }, withName(a.source, a.symbol)),
                h('div', { class: 'al-cond' }, cond),
                h('div', { class: 'muted small al-meta' }, `${SOURCE_NAMES[a.source] ?? a.source} · ${freq} · ${status}`, a.message ? ` · 메모: ${a.message}` : ''),
                a.triggerCount ? h('div', { class: 'muted small' }, `${a.triggerCount}회 울림 · 마지막 ${new Date(a.triggeredAt!).toLocaleString()}`) : null,
              ),
              h(
                'div',
                { class: 'al-actions' },
                h('button', { class: 'btn small', title: '이 알림 수정', onclick: () => startEditing(a) }, '수정'),
                h(
                  'button',
                  {
                    class: 'btn small',
                    title: a.active ? '일시정지' : '다시 켜기',
                    onclick: () => options.engine.setActive(a.id, !a.active),
                  },
                  a.active ? '일시정지' : '다시 켜기',
                ),
                h(
                  'button',
                  {
                    class: 'btn small btn-ghost',
                    title: '알림 지우기',
                    'aria-label': '알림 지우기',
                    onclick: () => {
                      if (editing?.id === a.id) stopEditing();
                      options.engine.remove(a.id);
                    },
                  },
                  '지우기',
                ),
              ),
            );
          })),
    );
  };

  options.engine.onChange(renderList);
  renderList();

  function open(): void {
    renderPermission();
    if (!editing) {
      fillBarTfs(options.timeframe());
      syncFrequency();
    }
    syncForm();
    renderList();
    modal.open();
  }

  return { button, open, refresh: renderList };
}
