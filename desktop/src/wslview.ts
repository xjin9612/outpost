import type { WslSetup } from './api.js';
import { list, num, t, type Key } from './i18n.js';
import { $, btn, esc, group, icon, note, panel, primary, small, waiting, warn } from './ui.js';
import { answersFrom, build, choices, supports, SWITCHES, type Answers, type Built, type Choice, type Line, type Switch, type Use } from './wslconfig.js';

const FILE = '%UserProfile%\\.wslconfig';

let setup: WslSetup | null = null;
let ready = false;
/** setup 是第幾次讀到的 */
let shown = 0;
let answers: Answers;
let built: Built;

const HINTS: Record<Switch, Key> = { keep: 'keepHint', mirrored: 'mirroredHint', lowest: 'lowestHint' };
const NEEDS: Partial<Record<Switch, Key>> = { keep: 'keepNeeds', mirrored: 'mirroredNeeds' };
const SHARES: Record<Use, Key> = { light: 'shareLess', ide: 'shareMiddle', heavy: 'shareMore' };
const USE_NAMES: Record<Use, Key> = { light: 'useLight', ide: 'useIde', heavy: 'useHeavy' };
const RISKS = { firewall: 'riskFirewall', autoMemoryReclaim: 'riskReclaim', sparseVhd: 'riskSparse' } as const;

/** 讀取完成之前顯示等待畫面，上次的答案留到資料有變動時才重選 */
export const waitForSetup = () => void (ready = false);

const facts = (of: WslSetup | null, ...except: (keyof WslSetup)[]) => JSON.stringify({ ...of, ...Object.fromEntries(except.map(key => [key, null])) });

/** 已經有比第 order 次更新的資料 */
export const hasNewer = (order: number) => shown > order;

/** 顯示第 order 次讀到的資料；已經有更新的就沿用那一份 */
export function setSetup(next: WslSetup | null, order: number) {
  ready = true;
  if (!next || hasNewer(order)) return;
  if (facts(next, 'target') !== facts(setup, 'target')) answers = answersFrom(next);
  setup = next;
  shown = order;
}

/** 存檔後重新比對現有的檔案，答案不變。電腦的狀態也有變動時回傳 false，要重畫整頁 */
export function savedSetup(next: WslSetup, order: number): boolean {
  if (hasNewer(order)) return true;
  const same = facts(next, 'target', 'existing') === facts(setup, 'target', 'existing');
  if (!same) answers = answersFrom(next);
  setup = next;
  shown = order;
  // 等待畫面由打開這一頁的讀取結束
  if (!ready) return true;
  if (same && $('.wslconfig')) update();
  return same;
}

/** 目前的檔案內容，以及建議存到哪裡 */
export const configFile = () => ({ text: built.text, target: setup?.target ?? '' });

function specs({ memory, processors, wsl }: WslSetup): string {
  const spec = (key: Key, value: string) => `<div><dt>${t(key)}</dt><dd>${esc(value)}</dd></div>`;
  return `<dl class="specs">${spec('memory', `${num(memory)}\u00a0GB`)}${spec('processors', num(processors))}
    ${spec('wslVersion', wsl ? wsl.join('.') : t('unknown'))}</dl>`;
}

const chosen = (options: Choice[]) => options.find(({ uses }) => uses.includes(answers.use))!;

function choice({ uses, limit, spare }: Choice, { memory }: WslSetup): string {
  const use = uses[0]!;
  return `<label class="use"><span><input type="radio" name="use" value="${use}" ${uses.includes(answers.use) ? 'checked' : ''}><b>${t(SHARES[use])}</b></span>
    <small>${list(uses.map(u => t(USE_NAMES[u])))}</small>
    <span>WSL <b>${num(limit)}\u00a0GB</b></span><span>Windows <b>${num(memory - limit)}\u00a0GB</b></span>${spare ? `<small>${t('spare', { n: num(spare) })}</small>` : ''}</label>`;
}

/** 只有一種結果時直接說明，不讓人選沒有差別的選項 */
function share(setup: WslSetup, options: Choice[]): string {
  if (options.length > 1) {
    return `<h2 id="useTitle">${t('useTitle')}</h2><div class="uses" role="radiogroup" aria-labelledby="useTitle">${options.map(o => choice(o, setup)).join('')}</div>`;
  }
  const { limit } = chosen(options);
  const sizes = { total: num(setup.memory), wsl: num(limit), rest: num(setup.memory - limit) };
  return `<h2 id="useTitle">${t('shareTitle')}</h2><p class="only">${t('shareOnly', sizes)}</p>`;
}

function allocation({ memory }: WslSetup, options: Choice[]): string {
  return `<div class="meter" aria-hidden="true"><i style="width:${(chosen(options).limit / memory * 100).toFixed(1)}%"></i></div>`;
}

function option(id: Switch, able: boolean): string {
  const reason = able ? undefined : NEEDS[id];
  const needs = reason ? `<span class="needs" id="${id}Needs">${icon('lock')}${t(reason)}</span>` : '';
  return `<div class="option"><label><span><b id="${id}Name">${t(id)}</b><small id="${id}Hint">${t(HINTS[id])}</small>${needs}</span>
    <input type="checkbox" role="switch" data-switch="${id}" aria-labelledby="${id}Name" aria-describedby="${id}Hint${able ? '' : ` ${id}Needs`}"
      ${answers[id] ? 'checked' : ''} ${able ? '' : 'disabled'}></label>
    ${id === 'mirrored' ? '<div id="dockerNote"></div>' : ''}</div>`;
}

function source({ kind, text }: Line): string {
  const at = text.indexOf('=') + 1;
  return `<code class="${kind}">${kind === 'setting' ? `${esc(text.slice(0, at))}<b>${esc(text.slice(at))}</b>` : esc(text)}</code>`;
}

const changeTexts = () => built.changes.map(({ name, from, to }) => {
  if (from === null) return t('settingAdded', { name: `${name}=${to}` });
  return to === null ? t('settingDefault', { name }) : `${name} ${from} → ${to}`;
});

function changed(): string {
  const items = changeTexts();
  return `<ul class="changed" tabindex="0" aria-label="${t('settingChanges')}">${(items.length ? items : [t('settingsSame')]).map(text => `<li>${esc(text)}</li>`).join('')}</ul>`;
}

function preview({ existing }: WslSetup): string {
  const { lines, risks, suggested, kept } = built;
  const risky = risks.map(({ name, text }) => `<p><code>${esc(text)}</code> ${t(RISKS[name])}</p>`).join('');
  const body = lines.length
    ? `<pre tabindex="0" aria-labelledby="previewTitle">${lines.map(source).join('\n')}</pre>`
    : `<div class="empty">${icon('circle')}<h3>${t('defaultsFit')}</h3><p>${t('defaultsHint')}</p></div>`;
  return `<div class="line"><h2 id="previewTitle">${t('livePreview')}</h2>
      <small>${lines.length ? t(kept ? 'settingsKept' : 'settingCount', { n: num(kept || suggested) }) : ''}</small></div>
    <div class="editor"><div class="line">${icon('log')}<code>.wslconfig</code><small>${t(existing === null ? 'newFile' : 'existingFile')}</small></div>
      ${existing === null ? '' : changed()}${body}</div>
    ${risky && `<div class="warn risks" tabindex="0" role="group" aria-label="${esc(t('riskTitle'))}">${note('riskTitle', 'warn')}${risky}</div>`}`;
}

function heading(extra: string): string {
  return `<div class="heading">${small('settings', 'back', 'back')}<div class="title"><h1 tabindex="-1">${t('wslConfig')}</h1><p>${t('wslConfigHint')}</p></div>${extra}</div>`;
}

function apply({ existing }: WslSetup): string {
  if (!built.text && existing === null) return '';
  const key = !built.text ? 'applyRemove' : existing === null ? 'applyNew' : built.same ? 'applySame' : 'applyReplace';
  const [before = '', middle = '', after = ''] = t(key).split('|');
  return `<p>${esc(before)}<code>${FILE}</code>${esc(middle)}<code>wsl --shutdown</code>${esc(after)}</p>${note('applyStops', 'warn')}`;
}

export function wslView(): string {
  if (!setup || !ready) return heading('') + waiting(t('loading'));
  built = build(setup, answers);
  const able = supports(setup);
  const options = choices(setup, answers);
  return heading(specs(setup)) + panel(`<div class="columns">
      <section class="scroller asks" aria-labelledby="useTitle"><div id="share" data-options="${esc(JSON.stringify(options))}">${share(setup, options)}</div>
        <div id="allocation">${allocation(setup, options)}</div>
        ${SWITCHES.map(id => option(id, able[id])).join('')}</section>
      <section class="scroller result" aria-labelledby="previewTitle">${preview(setup)}</section></div>
    <footer><div class="apply">${apply(setup)}</div>
      ${group(btn('copyConfig', 'copy', { icon: 'copy' }) + primary('saveConfig', 'saveAs', 'save'))}</footer>
    <div id="live" class="sr" aria-live="polite"></div>`, 'work wslconfig');
}

/** 停用的狀態與提醒跟著答案改變，重畫整頁之後也要更新 */
export function syncWsl() {
  if (!setup || !ready) return;
  for (const id of ['copyConfig', 'saveConfig']) $(`[data-action=${id}]`)?.toggleAttribute('disabled', !built.text);
  $<HTMLElement>('#dockerNote')!.innerHTML = answers.mirrored && supports(setup).mirrored ? warn('dockerNetwork') : '';
}

/** 選項有變動才重畫，焦點與動畫才不會中斷 */
function update() {
  if (!setup) return;
  built = build(setup, answers);
  const options = choices(setup, answers);
  const element = $<HTMLElement>('#share')!;
  if (element.dataset.options !== JSON.stringify(options)) {
    element.dataset.options = JSON.stringify(options);
    element.innerHTML = share(setup, options);
  }
  $<HTMLElement>('#allocation')!.innerHTML = allocation(setup, options);
  $<HTMLElement>('.result')!.innerHTML = preview(setup);
  $<HTMLElement>('.apply')!.innerHTML = apply(setup);
  syncWsl();
}

function answer(change: Partial<Answers>) {
  if (!setup) return;
  answers = { ...answers, ...change };
  update();
  const parts = [
    built.text ? list(changeTexts()) || t('settingsSame') : t('defaultsFit'),
    ...built.risks.map(({ name, text }) => `${text} ${t(RISKS[name])}`),
    change.mirrored ? t('dockerNetwork') : '',
  ];
  $<HTMLElement>('#live')!.textContent = [t('previewUpdated'), ...parts].filter(Boolean).join(' ');
}

export const answerUse = (use: string) => answer({ use: use as Use });
export const answerSwitch = (input: HTMLInputElement) => answer({ [input.dataset.switch as Switch]: input.checked });
