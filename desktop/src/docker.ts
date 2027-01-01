import type { Cleaned, DockerItem, DockerKind, DockerUsage } from './api.js';
import { machine } from './art.js';
import { num, size, t, type Key } from './i18n.js';
import { $, $$, btn, button, clock, context, dialog, esc, group, heading, icon, nav, note, panel, primary, waiting, warn } from './ui.js';

interface Kind {
  id: DockerKind;
  title: Key;
  hint: Key;
  icon: string;
}

const KINDS: Kind[] = [
  { id: 'untagged', title: 'kindUntagged', hint: 'hintUntagged', icon: 'package' },
  { id: 'cache', title: 'kindCache', hint: 'hintCache', icon: 'refresh' },
  { id: 'image', title: 'kindImage', hint: 'hintImage', icon: 'cube' },
  { id: 'volume', title: 'kindVolume', hint: 'hintVolume', icon: 'drive' },
];
/** 一開始就勾選的類別：刪除後不影響使用 */
const SAFE: DockerKind[] = ['untagged', 'cache'];

let usage: DockerUsage | null = null;
let kind: DockerKind = 'untagged';
let picked = new Set<string>();
/** 開始清理的時間；沒有在清理時是 0 */
let cleaning = 0;
let cleaned: Cleaned | null = null;

const of = (id: DockerKind) => usage?.items.filter(item => item.kind === id) ?? [];
const chosen = () => usage?.items.filter(item => picked.has(item.key)) ?? [];
const sum = (items: DockerItem[]) => size(items.reduce((total, item) => total + item.size, 0));
const shared = () => usage?.server?.includes('Docker Desktop') ?? false;
const kindNote = (items: DockerItem[]) => {
  const selected = items.filter(item => picked.has(item.key));
  const data = { a: num(selected.length), n: num(items.length), size: sum(selected.length ? selected : items) };
  return items.length ? t(selected.length ? 'pickedCount' : 'itemCount', data) : t('noItems');
};
const summary = () => t('picked', { n: num(chosen().length), size: sum(chosen()) });

export function resetDocker() {
  usage = cleaned = null;
  picked = new Set();
}

export function setDocker(next: DockerUsage) {
  usage = next;
  picked = new Set(next.items.filter(item => SAFE.includes(item.kind)).map(item => item.key));
  kind = KINDS.find(({ id }) => of(id).length)?.id ?? 'untagged';
}

export const pickedKeys = () => [...picked];
export const showKind = (id: string) => void (kind = id as DockerKind);

export function startCleaning() {
  cleaning = Date.now();
}

/** result 是 null 時表示沒有完成，回到清單 */
export function endCleaning(result: Cleaned | null) {
  cleaning = 0;
  cleaned = result;
}

function row(item: DockerItem): string {
  const { key, name, created } = item;
  const date = created ? `<small>${esc(t('created', { date: created }))}</small>` : '';
  const title = item.kind === 'cache' ? t('kindCache') : name;
  return `<li><label><input type="checkbox" data-key="${esc(key)}" ${picked.has(key) ? 'checked' : ''}>
    <span><b>${esc(title)}</b>${date}</span><strong>${size(item.size)}</strong></label></li>`;
}

function empty(name: string, symbol: string, title: Key, text: string, actions: string): string {
  return heading('cleanDocker', context(name)) + panel(`<div class="empty">${symbol && icon(symbol)}<h2>${t(title)}</h2>${text}
    ${group(actions)}</div>`);
}

function result(name: string, { removed, failed, freed }: Cleaned): string {
  const text = `<p>${t('cleanedResult', { n: num(removed), size: size(freed) })}</p>${failed ? `<p>${t('cleanedFailed', { n: num(failed) })}</p>` : ''}
    <p>${t(shared() ? 'desktopDisk' : 'thenCompact')}</p>`;
  const actions = (failed ? btn('cleanLog', 'showLog', { icon: 'log' }) : '') + (shared() ? '' : btn('compact', 'compactShort', { icon: 'compact' }));
  return empty(name, failed ? 'warn' : 'circle', 'cleaned', text, actions + primary('home', 'toHome', 'home'));
}

export function dockerView(name: string): string {
  if (cleaning) {
    return heading('cleanDocker', context(name)) + panel(`<div class="empty" aria-busy="true">${machine()}<h2>${t('cleaningDocker')}</h2>
      ${clock(cleaning)}${warn('cleanBusy')}</div>`);
  }
  if (cleaned) return result(name, cleaned);
  if (!usage) return heading('cleanDocker', context(name)) + waiting(t('starting', { name }));
  const again = btn('docker', 'recheck', { icon: 'refresh' });
  if (usage.reason === 'missing') return empty(name, 'container', 'noDocker', `<p>${t('noDockerHint')}</p>`, primary('details', 'details', 'details'));
  if (usage.reason) return empty(name, 'warn', 'offlineDocker', `<code>${esc(usage.detail ?? '')}</code>`, again);
  if (!usage.items.length) return empty(name, 'circle', 'cleanDone', '', btn('home', 'toHome', { icon: 'home' }));

  const rail = KINDS.map(({ id, title, icon: symbol }) => {
    const items = of(id);
    return nav(`dockerKind:${id}`, t(title), { note: kindNote(items), icon: symbol, selected: id === kind, disabled: !items.length });
  }).join('');
  const { title, hint } = KINDS.find(({ id }) => id === kind)!;
  const items = of(kind);
  const all = items.length > 1 ? `<label class="pickAll"><input type="checkbox" id="pickAll"><span>${t('pickAll')}</span></label>` : '';
  return heading('cleanDocker', context(name)) + panel(`<nav class="rail" aria-label="${t('cleanDocker')}">${rail}${shared() ? note('sharedDocker') : ''}</nav>
    <article class="work"><div class="scroller picks"><h2 tabindex="-1">${t(title)}</h2>${kind === 'volume' ? warn(hint) : note(hint)}
      ${all}<ul>${items.map(row).join('')}</ul></div>
      <footer><span id="picked" aria-live="polite">${summary()}</span>${group(btn('home', 'cancel') + primary('askClean', 'clean', 'trash'))}</footer></article>`, 'split docker');
}

/** 勾選有變動時只更新數字，清單不重畫，捲動位置才不會跑掉 */
export function pick(input: HTMLInputElement) {
  const boxes = input.id === 'pickAll' ? $$<HTMLInputElement>('.picks li input') : [input];
  for (const box of boxes) {
    box.checked = input.checked;
    if (input.checked) picked.add(box.dataset.key!);
    else picked.delete(box.dataset.key!);
  }
  $<HTMLElement>('#picked')!.textContent = summary();
  const target = $(`[data-action="dockerKind:${kind}"]`)!;
  target.dataset.note = kindNote(of(kind));
  target.update();
  syncAll();
}

/** 部分勾選的狀態只能由程式設定，每次重畫之後要再設一次 */
export function syncAll() {
  const all = $<HTMLInputElement>('#pickAll');
  if (!all) return;
  const count = of(kind).filter(item => picked.has(item.key)).length;
  all.checked = count === of(kind).length;
  all.indeterminate = count > 0 && !all.checked;
}

export function askClean() {
  const groups = KINDS.map(({ id, title }) => ({ title, items: chosen().filter(item => item.kind === id) })).filter(({ items }) => items.length)
    .map(({ title, items }) => `<li><b>${t('cleanLine', { kind: t(title), n: num(items.length), size: sum(items) })}</b>
      ${items[0]!.kind === 'cache' ? '' : `<ul>${items.map(item => `<li><span>${esc(item.name)}</span><strong>${size(item.size)}</strong></li>`).join('')}</ul>`}</li>`);
  const danger = chosen().some(item => item.kind === 'volume');
  dialog({
    title: t('cleanTitle'),
    body: `<ul class="targets" tabindex="0">${groups.join('')}</ul>${danger ? warn('warnVolume') : ''}${shared() ? note('sharedDocker') : ''}`,
    actions: btn('dismiss', 'cancel') + (danger
      ? button('goClean', t('deleteForever', { n: num(chosen().length) }), { icon: 'trash', kind: 'primary', cls: 'danger' })
      : primary('goClean', 'clean', 'trash')),
    focus: '[data-action=dismiss]',
  });
}
