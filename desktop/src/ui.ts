import { machine, paths } from './art.js';
import { duration, has, num, t, type Key } from './i18n.js';

export const $ = <T extends HTMLElement = CurioElement>(selector: string) => document.querySelector<T>(selector);
export const $$ = <T extends HTMLElement = CurioElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
export const esc = Curio.esc;

const glyph = (name: string) => (paths as Record<string, string>)[name] ?? name;
export const icon = (name: string) => Curio.icon(glyph(name));

interface ButtonOptions {
  icon?: string;
  kind?: 'primary' | 'second' | 'quiet';
  cls?: string;
  extra?: string;
}

export function button(action: string, label: string, options: ButtonOptions = {}): string {
  const { icon = '', kind = 'second', cls = '', extra = '' } = options;
  return `<curio-button look="swiss" kind="${kind}" class="${cls}" data-action="${esc(action)}" label="${esc(label)}" icon="${icon && glyph(icon)}" ${extra}></curio-button>`;
}

export const btn = (action: string, key: Key, options?: ButtonOptions) => button(action, t(key), options);
/** 在複製按鈕上顯示結果，5 秒後恢復；對話框打開時，下方的訊息在它後面，也不會念出來 */
export function mark(element: CurioElement, text: string, name: string) {
  const show = (label: string, symbol: string) => {
    element.setAttribute('icon', glyph(symbol));
    element.setAttribute('label', label);
    element.title = label;
    element.update();
  };
  show(text, name);
  clearTimeout(Number(element.dataset.timer));
  element.dataset.timer = String(setTimeout(() => show(t('copy'), 'copy'), 5000));
}
export const primary = (action: string, key: Key, icon = '', cls = '') => btn(action, key, { icon, kind: 'primary', cls });
export const small = (action: string, key: Key, icon: string, cls = '') => btn(action, key, { icon, cls, extra: `only title="${esc(t(key))}"` });

/** 同一組按鈕等寬，以最長的為準 */
export const group = (buttons: string, cls = '') => `<div class="buttons ${cls}">${buttons}</div>`;
/** 讓使用者自己執行的指令，附上複製按鈕 */
export const command = (text: string) => `<div class="line command"><code>${esc(text)}</code>${small('copyCommand', 'copy', 'copy')}</div>`;

interface NavOptions {
  note?: string;
  icon: string;
  selected: boolean;
  dot?: string;
  disabled?: boolean;
}

export function nav(action: string, title: string, { note = '', icon, selected, dot = '', disabled }: NavOptions): string {
  const extra = `data-current="${selected}" data-note="${esc(note)}" data-dot="${dot}" ${disabled ? 'disabled' : ''}`;
  return button(action, title, { icon, cls: `wide nav ${dot ? 'env' : ''}`, extra });
}

export const count = (value: number) => `<span class="count">${num(value)}</span>`;
export const context = (name: string) => `<span class="context">${icon('cube')}<bdi>${esc(name)}</bdi></span>`;
/** 頁面標題，附上日誌與設定的按鈕 */
export function heading(key: Key, extra = '', back = 'home'): string {
  const logs = key === 'logPage' ? '' : btn('logs', 'logPage', { icon: 'log', kind: 'quiet' });
  const settings = key === 'settings' ? '' : small('settings', 'settings', 'settings', 'prefs');
  return `<div class="heading">${back ? small(back, 'back', 'back') : ''}<h1 tabindex="-1">${t(key)}</h1>${extra}${logs}${settings}</div>`;
}
export const note = (key: Key, name = 'info', data?: Record<string, string>) =>
  `<p class="note">${icon(name)}<span>${esc(t(key, data))}</span></p>`;
export const warn = (key: Key, data?: Record<string, string>) => `<div class="warn">${note(key, 'warn', data)}</div>`;
export const row = (key: Key, value: string) => `<div class="row"><span>${t(key)}</span><strong>${esc(value)}</strong></div>`;
export const panel = (content: string, cls = '') => `<section class="panel ${cls}">${content}</section>`;
export const pair = (a: string, b: string) => `<div class="pair">${a}${b}</div>`;
/** 等待超過 2 秒時顯示已經過的時間。since 是開始的時間 */
export const clock = (since: number) => `<p class="clock" data-since="${since}"></p>`;
export function tick() {
  for (const element of $$<HTMLElement>('.clock')) {
    const passed = Date.now() - Number(element.dataset.since);
    element.textContent = passed < 2000 ? '' : t('elapsed', { time: duration(passed) });
  }
}
/** 已經開始、畫面上只剩等待的操作；more 是隨著進度改變的內容 */
export const busy = (name: string, key: Key, warning: Key, since: number, more = '') =>
  `<div class="busy"><div class="status working">${icon(name)}${t(key)}</div>${more}${clock(since)}${warn(warning)}</div>`;
export const working = (text: string, since = 0) => `<div class="empty" aria-busy="true">${machine()}<p>${esc(text)}</p>${since ? clock(since) : ''}</div>`;
export const waiting = (text: string, since = 0) => panel(working(text, since));
export const inline = (items: unknown) =>
  `<script type="application/json">${JSON.stringify({ items }).replace(/</g, '\\u003c')}</script>`;

interface FieldOptions {
  value?: string;
  label?: Key;
  hint?: Key;
  placeholder?: string;
  password?: boolean;
  /** 最長的錯誤訊息，先保留它的高度 */
  room?: Key;
}

export function field(id: string, options: FieldOptions = {}): string {
  const { value = '', label = has(id) ? id : 'name', hint, placeholder = '', password, room = password ? 'mismatch' : 'need' } = options;
  return `<curio-field look="swiss" id="${id}" type="${password ? 'password' : 'text'}" label="${t(label)}"
    value="${password ? '' : esc(value)}" placeholder="${esc(placeholder)}" hint="${hint ? t(hint) : ''}" data-room="${t(room)}"></curio-field>`;
}

export function checks(id: string, options: [string, string?][], selected: string[], cls = ''): string {
  return `<curio-choice look="swiss" label="" class="${cls}" id="${id}" value="${esc(JSON.stringify(selected))}">${inline(options)}</curio-choice>`;
}

export function segment(key: string, options: [string, string][], selected: string, label: string): string {
  const current = options.find(([value]) => value === selected)?.[1] ?? '';
  return `<curio-segment plain data-key="${key}" data-values="${options.map(o => o[0])}" options="${options.map(o => o[1])}" value="${current}" label="${esc(label)}"></curio-segment>`;
}

/** 在欄位下方顯示錯誤並移過去，回傳 false 讓檢查函式直接回傳 */
export function reject(id: string, key: Key, data?: Record<string, string>): false {
  const element = $(`#${id}`);
  if (!element) return false;
  element.setAttribute('error', t(key, data));
  const input = element.$<HTMLInputElement>('input');
  input.focus();
  input.select();
  element.scrollIntoView({ block: 'nearest' });
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.animate({ transform: ['none', 'translateX(-3px)', 'translateX(3px)', 'none'] }, 150);
  }
  return false;
}

let timer = 0;
export function say(text: string) {
  const box = $<HTMLElement>('#message')!;
  box.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => (box.textContent = ''), 5000);
}

/** 訊息說的事已經結束時提早收起來；已經換成別的訊息時不動 */
export function unsay(text: string) {
  const box = $<HTMLElement>('#message')!;
  if (box.textContent === text) box.textContent = '';
}

interface DialogOptions {
  title: string;
  /** 標題裡有按鈕時的 HTML；title 仍是念出來的文字 */
  titleHtml?: string;
  body: string;
  actions: string;
  focus: string;
}

export function dialog({ title, titleHtml = esc(title), body, actions, focus }: DialogOptions) {
  const box = $<HTMLDialogElement>('#dialog')!;
  box.innerHTML = `<h2 id="dialogTitle" aria-label="${esc(title)}">${titleHtml}</h2>${body}<div class="line">${group(actions)}</div>`;
  if (!box.open) box.showModal();
  $(`#dialog ${focus}`)?.$('button, input').focus();
}

export const closeDialog = () => $<HTMLDialogElement>('#dialog')!.close();
