import { api, listen, type Changes, type Download, type Environment, type Fault, type Job, type LogEntry, type Overview, type Plan, type Restored, type Status } from './api.js';
import { machine } from './art.js';
import { askClean, dockerView, endCleaning, pick, pickedKeys, resetDocker, setDocker, showKind, startCleaning, syncAll } from './docker.js';
import { ago, duration, has, LANGUAGES, list, newer, num, parseVersion, setLanguage, size, stamp, t, when, type Key, type Language } from './i18n.js';
import {
  $, $$, btn, busy, button, checks, closeDialog, command, context, count, dialog, esc, field, group, heading, icon, inline, mark, nav, note, pair, panel, primary,
  reject, row, say, segment, small, tick, unsay, waiting, warn, working,
} from './ui.js';
import { answerSwitch, answerUse, configFile, hasNewer, savedSetup, setSetup, syncWsl, waitForSetup, wslView } from './wslview.js';

type View = 'home' | 'create' | 'move' | 'progress' | 'backup' | 'details' | 'update' | 'compact' | 'docker' | 'settings' | 'logs' | 'wslconfig';
type Theme = 'system' | 'light' | 'dark';
type Page = 'basic' | 'tools' | 'extras' | 'review';
type BackupPage = 'save' | 'saved' | 'restore' | 'preview' | 'restored' | 'whole' | 'exported';
/** 讀取資料，回傳把結果放進畫面的動作 */
type Load = () => Promise<() => void>;

/** install.sh 的步驟，依執行順序 */
const TOOLS = ['base', 'cli', 'git', 'python', 'node', 'java', 'db', 'sync', 'fonts', 'shell', 'monitor', 'docker'] as const;
const REQUIRED: readonly string[] = ['base', 'cli', 'git', 'sync', 'shell'];
const OPTIONAL = TOOLS.filter(tool => !REQUIRED.includes(tool));
const PAGES: Page[] = ['basic', 'tools', 'extras', 'review'];
const SECRETS = ['password', 'repeat', 'archivePassword', 'encrypt', 'again', 'decrypt'];
/** Ubuntu 內建的帳號與群組，不能用來建立帳號 */
const RESERVED = [
  'root', 'daemon', 'bin', 'sys', 'sync', 'games', 'man', 'lp', 'mail', 'news', 'uucp', 'proxy', 'www-data', 'backup', 'list', 'irc', '_apt', 'nobody',
  'adm', 'tty', 'disk', 'kmem', 'dialout', 'fax', 'voice', 'cdrom', 'floppy', 'tape', 'sudo', 'audio', 'dip', 'operator', 'src', 'shadow', 'utmp',
  'video', 'sasl', 'plugdev', 'staff', 'users', 'nogroup', 'systemd-journal', 'systemd-network', 'systemd-resolve', 'systemd-timesync', 'messagebus',
  'syslog', 'uuidd', 'input', 'sgx', 'kvm', 'render', 'crontab', 'polkitd', 'landscape', 'netdev',
];
/** 停在這些步驟時，還可以換一個 Linux 帳號 */
const BEFORE_ACCOUNT = ['setup', 'user'];
const APP_LOG = 'app.log';
const MAX_LINES = 2000;
/** 錯誤摘要附上的紀錄行數 */
const ERROR_LINES = 20;
const KEPT_FOLDER = '~/.local/state/outpost/';
/** 提醒附上的指令 */
const REPAIRS: Record<string, string> = {
  warn_ssh: 'outpost import-ssh',
  warn_links: 'for f in ~/win ~/Downloads ~/Screenshots; do [ -e "$f" ] || rm -f "$f"; done; outpost update --only shell',
};

const emptyPlan = (): Plan => ({ account: '', location: '', tools: [...OPTIONAL], archive: '', ssh: false, gitName: '', gitEmail: '', font: false, version: '' });

let language = (localStorage.getItem('language') ?? 'system') as Language;
let theme = (localStorage.getItem('theme') ?? 'system') as Theme;
let data: Overview = { wsl: 'ok', names: [], environments: [] };
let loaded = false;
/** 環境可以更新到的正式版 */
let latest: string | null = null;
/** 已經附上安裝程式的桌面版；推送正式版之後要等建置完成才有 */
let installer: string | null = null;
/** 桌面版自己的版本，格式和正式版的 tag 相同；web 表示來源有網頁可以開啟 */
let about = { version: 'v0.0.0', web: false };
let view: View = 'home';
let back: View = 'home';
let current = '';
/** 目前畫面上輸入框的內容，換頁時清空；含密碼，不存到別處 */
let form: Record<string, string> = {};
let plan = emptyPlan();
let page: Page = 'basic';
let reached = 0;
let job: Job | null = null;
/** Ubuntu 的下載進度；沒有在下載時是 null */
let downloaded: Download | null = null;
/** Ubuntu 下載完成的比例；匯入時保持不變，進度條才不會後退 */
let fetched = 0;
/** 存好的 Ubuntu 映像檔；還沒查到時是 null */
let image: { size: number; complete: boolean } | null = null;
let lines: string[] = [];
let logOpen = false;
let status: Status | null = null;
let update: { current: string | null; latest: string; steps: string[] } | null = null;
let disk: { size: number; used: number; sparse: boolean } | null = null;
let compacting = false;
/** 正在匯出整個環境 */
let exporting = false;
/** 匯出檔目前的大小 */
let exported = 0;
/** 正在刪除的環境名稱 */
let deleting = '';
/** 壓縮、匯出、刪除與清理 Docker 開始的時間 */
let startedAt = 0;
/** 打開目前畫面的時間，用來顯示讀取資料等了多久 */
let openedAt = 0;
let backupPage: BackupPage = 'save';
let backupPlan = { folders: [] as string[], selected: [] as string[], exclude: [] as string[], keys: false, adding: false, expanded: false };
/** 建立好的備份檔，以及略過的項目 */
let saved = { path: '', left: [] as string[] };
let changes: Changes = { id: '', new: [], replace: [], skip: [] };
let restored: Restored = { new: 0, replace: 0, skip: 0, kept: null };
let logs: LogEntry[] = [];
let record = APP_LOG;
let recordLines: string[] = [];
let onlyBad = false;
/** 每次換頁加一；和開始讀取時不同，表示已經離開 */
let visit = 0;
/** 開始過幾次讀取，以及畫面上的資料是第幾次讀到的 */
let reads = 0;
let shown = 0;
/** 目前的畫面還沒讀完的資料。從日誌與設定返回時重新讀取 */
let unread: Load | undefined;
/** 畫面最後一次畫的是哪一頁與它的內容 */
let drawn: { view: View; html: string } | null = null;
let pending = false;
/** 正在等待回應、內容不能修改的畫面 */
let held: View | null = null;
/** 另存設定檔的視窗已經打開 */
let saving = false;
/** 每次讀取設定檔加一，用來分辨先後 */
let setupRead = 0;
/** 正在等待一定要讓使用者看到的結果，不能回首頁 */
let locked = false;
/** 看日誌或設定時錯過的訊息，返回時顯示 */
let missed: (() => void)[] = [];

const environment = (): Environment | undefined => data.environments.find(e => e.name === current) ?? data.environments[0];
const diskSize = (env: Environment) => (env.size === null ? t('noSize') : size(env.size));
const name = (step: string) => (has(step) ? t(step) : step);
const info = (tool: string) => (has(`${tool}Info`) ? t(`${tool}Info` as Key) : '');
const selectedTools = () => TOOLS.filter(tool => REQUIRED.includes(tool) || plan.tools.includes(tool));
const extras = () => [plan.archive, plan.ssh, plan.gitName || plan.gitEmail, plan.font].filter(Boolean).length;
const bad = (entry: LogEntry) => entry.state === 'failed' || entry.state === 'stopped';
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function newName(): string {
  const taken = new Set(data.names.map(n => n.toLowerCase()));
  let candidate = 'outpost';
  for (let i = 2; taken.has(candidate); i++) candidate = `outpost-${i}`;
  return candidate;
}

function frame() {
  setLanguage(language);
  document.documentElement.style.setProperty('--curio-scheme', theme === 'system' ? 'light dark' : theme);
}

function homeView(): string {
  if (deleting) return heading('home', '', '') + waiting(t('deleting', { name: deleting }), startedAt);
  // 剛建立的環境還不在清單裡，這時顯示別的環境會讓操作對象和畫面不同
  const missing = current !== '' && !data.environments.some(e => e.name === current);
  if (!loaded || missing) return heading('home', '', '') + waiting(t('loading'));
  if (data.wsl !== 'ok') {
    const old = data.wsl === 'old';
    return heading('home', '', '') + panel(`<div class="empty">${machine()}<h2>${t(old ? 'oldWSL' : 'noWSL')}</h2>
      <p>${t(old ? 'oldWSLHint' : 'noWSLHint')}</p>${command(old ? 'wsl --update' : 'wsl --install --no-distribution')}
      ${btn('home', 'recheck', { icon: 'refresh' })}</div>`);
  }
  const env = environment();
  if (!env) {
    return heading('home', '', '') + panel(`<div class="empty">${machine()}<h2>${t('empty')}</h2><p>${t('emptyHint')}</p>
      ${group(primary('create', 'create', 'plus') + btn('move', 'fromFile', { icon: 'folder', kind: 'quiet' }), 'stack')}</div>`);
  }
  const state = (e: Environment) => t(e.importing ? 'importing' : e.partial ? 'unfinished' : e.running ? 'running' : 'stopped');
  const items = data.environments.map(e =>
    nav(`env:${e.name}`, e.name, { note: state(e), icon: 'cube', selected: e === env, dot: e.partial ? 'wait' : e.running ? 'run' : 'off' }));
  const rail = `<nav class="rail"><h2>${t('local')}${count(items.length)}</h2>${items.join('')}</nav>`;
  // 清單讀完之前，停在哪一步、要不要輸入備份密碼都可能已經不同
  const form = env.partial && (unread ? working(t('loading')) : unfinished(env, env.partial));
  const body = form || overview(env);
  return heading('home', btn('create', 'create', { icon: 'plus' }), '') + panel(rail + body, 'split home');
}

function unfinished(env: Environment, partial: NonNullable<Environment['partial']>): string {
  const remove = btn('askDelete', 'deleteEnv', { icon: 'trash', kind: 'quiet' });
  if (env.importing) {
    return `<article class="work"><div class="scroller"><h2>${esc(env.name)}</h2><div class="status working mt">${icon('package')}${t('importing')}</div>
      <p class="mt">${t('importingHint')}</p></div><footer>${remove}${group(btn('showLog', 'showLog', { icon: 'log' }))}</footer></article>`;
  }
  const archive = partial.plan.archive && !partial.restored ? field('archivePassword', { label: 'archivePass', password: true }) : '';
  const account = BEFORE_ACCOUNT.includes(partial.step)
    ? field('account', { value: partial.plan.account, hint: 'accountHint', room: 'badAccount' }) : '';
  // 搬移沿用原本的帳號，用不到密碼
  const secrets = partial.kind === 'move' ? '' : account + field('password', { label: 'linuxPass', password: true, hint: 'pwdHint' }) + archive;
  return `<article class="work"><div class="scroller"><h2>${esc(env.name)}</h2>${warn('stoppedHint', { step: name(partial.step) })}
    <p class="mt">${t('resumeHint')}</p>
    <div class="mt">${secrets}</div></div>
    <footer>${remove}${group(btn('showLog', 'showLog', { icon: 'log' }) + primary('resume', 'resume', 'right', 'end'))}</footer></article>`;
}

function overview(env: Environment): string {
  const fact = (symbol: string, key: Key, value: string, action: string, cls = '') =>
    `<div>${icon(symbol)}<span>${t(key)}</span><b class="${cls}">${esc(value)}</b>${action}</div>`;
  const tile = (action: string, key: Key, symbol: string) => btn(action, key, { icon: symbol, cls: 'wide tile', extra: 'data-arrow="M9 5l7 7-7 7"' });
  const known = env.version !== null && parseVersion(env.version) !== null;
  const upgrade = latest !== null && (!known || newer(latest, env.version!))
    ? button('update', t('upgrade', { v: latest }), { icon: 'update', cls: 'soft wide' })
    : `<span class="ok">${latest ? icon('circle') + t('latest') : ''}</span>`;
  return `<article class="overview"><div class="hero"><div><h2>${esc(env.name)}</h2><div class="os">Ubuntu 26.04 LTS<i></i>WSL 2<i></i>${t(env.running ? 'running' : 'stopped')}</div>
    ${group(primary('terminal', 'terminal', 'terminal') + btn('askDelete', 'deleteEnv', { icon: 'trash', kind: 'quiet' }))}</div>${machine()}</div>
    <div class="facts">
      ${fact('package', 'version', known ? env.version! : t('unknown'), upgrade)}
      ${fact('drive', 'used', diskSize(env), btn('compact', 'compactShort', { icon: 'compact', cls: 'soft wide' }))}
      ${fact('backup', 'lastBackup', env.lastBackup ? ago(env.lastBackup) : t('never'), btn('backup', 'backup', { icon: 'backup', cls: 'soft wide' }), env.lastBackup ? 'text' : 'text never')}
    </div>
    <div class="tiles">${tile('details', 'details', 'details')}${tile('docker', 'cleanDocker', 'container')}</div></article>`;
}

const pageNote = (target: Page): string => {
  if (target === 'basic') return 'Ubuntu 26.04 LTS';
  if (target === 'tools') return t('toolCounts', { a: num(REQUIRED.length), b: num(plan.tools.length), c: num(OPTIONAL.length) });
  if (target === 'extras') return extras() ? t('counts', { n: num(extras()) }) : t('none');
  return '';
};

function createView(): string {
  const at = PAGES.indexOf(page);
  const titles: Record<Page, [Key, string]> = {
    basic: ['basicNav', 'cube'], tools: ['toolNav', 'tools'], extras: ['extraNav', 'folder'], review: ['reviewNav', 'review'],
  };
  const items = PAGES.map((target, i) => {
    const [title, symbol] = titles[target];
    return nav(`page:${target}`, t(title), { note: pageNote(target), icon: i < at ? 'circle' : symbol, selected: i === at, disabled: i > reached });
  });
  const footer = (at ? '' : btn('move', 'fromFile', { icon: 'folder', kind: 'quiet' }))
    + group((at ? btn('prev', 'prev', { icon: 'back' }) : btn('home', 'cancel'))
      + (page === 'review' ? primary('install', 'install', 'download') : primary('next', 'next', 'right', 'end')));
  const step = `<span class="stepOf">${t('stepOf', { a: num(at + 1), b: num(PAGES.length) })}</span>`;
  return heading('create', step) + panel(`<nav class="rail createNav">${items.join('')}<div id="order" ${reached < PAGES.length - 1 ? '' : 'hidden'}>${note('inOrder')}</div></nav>
    <article class="work ${page}"><div class="scroller"><h2 tabindex="-1">${t(page)}</h2>${createPage()}</div><footer>${footer}</footer></article>`, 'split');
}

const placeFields = () => pair(
  field('name', { value: form.name, hint: 'nameHint', room: 'badName' }),
  fileField('location', 'folder', { placeholder: t('byWSL'), hint: 'locHint', room: 'badPath' }),
);

function moveView(): string {
  return heading('fromFile', '') + panel(`<div class="scroller"><p>${t('moveHint')}</p>
    <div class="mt">${fileField('archive', 'file', { label: 'moveFile' })}</div>${placeFields()}<div class="mt">${note('moveNote')}</div></div>
    <footer>${group(btn('home', 'cancel') + primary('startMove', 'startMove', 'download'))}</footer>`, 'work');
}

function createPage(): string {
  switch (page) {
    case 'basic':
      return placeFields() + '<div class="rule"></div>' + field('account', { value: form.account, hint: 'accountHint', room: 'badAccount' })
        + pair(field('password', { label: 'linuxPass', password: true, hint: 'pwdHint' }), field('repeat', { label: 'confirm', password: true }));
    case 'tools':
      return `<h3>${t('required')}</h3><p>${list(REQUIRED.map(name))}</p><h3 class="mt">${t('optional')}</h3>
        ${checks('tools', OPTIONAL.map(tool => [name(tool), info(tool)]), plan.tools.map(name), 'tools')}${note('fixed')}`;
    case 'extras':
      return fileField('archive', 'file') + field('archivePassword', { label: 'archivePass', password: true })
        + pair(field('gitName', { value: form.gitName }), field('gitEmail', { value: form.gitEmail, room: 'badMail' }))
        + checks('extras', [[t('ssh')], [t('nerd')]], [plan.ssh ? t('ssh') : '', plan.font ? t('nerd') : ''].filter(Boolean));
    case 'review': {
      const chosen: [unknown, Key][] = [[plan.archive, 'archive'], [plan.ssh, 'ssh'], [plan.gitName || plan.gitEmail, 'identity'], [plan.font, 'nerd']];
      const values: [Key, string][] = [['archive', plan.archive], ['gitName', plan.gitName], ['gitEmail', plan.gitEmail]];
      return row('name', form.name ?? '') + row('location', plan.location || t('byWSL')) + row('account', plan.account)
        + row('toolNav', list(selectedTools().map(name)))
        + row('extraNav', list(chosen.filter(([on]) => on).map(([, key]) => t(key))) || t('none'))
        + values.filter(([, value]) => value).map(([key, value]) => row(key, value)).join('');
    }
  }
}

function fileField(id: string, what: 'file' | 'folder' | 'save', options: Parameters<typeof field>[1] = {}): string {
  return `<div class="file">${field(id, { value: form[id], ...options })}${small(`pick:${id}:${what}`, what === 'file' ? 'choose' : 'browse', 'folder')}</div>`;
}

function timeline(active: Job): string {
  return active.steps.map((step, i) => {
    const passed = i < active.index || active.state === 'done';
    const state = passed ? (active.skipped.includes(step) ? 'skipped' : 'done') : i === active.index ? active.state : 'pending';
    const mark = { done: icon('check'), skipped: icon('warn'), failed: icon('close') }[state as string] ?? '';
    return `<li class="${state}" ${i === active.index ? 'aria-current="step"' : ''}><i>${mark}</i><span>${esc(name(step))}</span><small>${t(state)}</small></li>`;
  }).join('');
}

/** 建立新的環境，不是修改現有的 */
const isNew = ({ kind }: Job) => kind === 'create' || kind === 'move';

function currentTask(active: Job): string {
  const step = active.steps[active.index] ?? '';
  if (active.state === 'done') return t(isNew(active) ? 'finished' : 'updated');
  if (active.state === 'failed') return t('paused', { step: name(step) });
  if (step === 'setup' && downloaded !== null) return t('doUbuntu');
  if (step === 'setup' && active.kind === 'move') return t('doMove');
  const key = `do${capital(step)}`;
  return has(key) ? t(key) : t('doing', { tool: name(step) });
}

/** 失敗的說明；raw 是沒有對應說明時的原始訊息 */
function diagnose(error: string): { code: string; text: string; raw: string } {
  const [, code = '', detail = ''] = /^([a-z]+):(.*)$/s.exec(error) ?? [];
  const key = `fault${capital(code)}`;
  if (code === '' || !has(key)) return { code: '', text: t('faultGeneric'), raw: error };
  return { code, text: t(key, { detail: detail.split(', ').map(name).join(', ') }), raw: '' };
}

function problem(error: string): string {
  const { code, text, raw } = diagnose(error);
  const message = raw && `<div><p>${t('lastMessage')}</p><code>${esc(raw)}</code></div>`;
  return `<div class="problem bad"><div class="line"><p class="note">${icon('warn')}<span>${esc(text)}</span></p>${small('copyError', 'copyError', 'copy')}</div>${message}
    ${code === 'changed' ? '' : `<p>${t('kept')}</p>`}</div>`;
}

function downloadSize(): string {
  if (!downloaded) return '';
  const { bytes, total } = downloaded;
  return total ? t('downloadOf', { size: size(bytes), total: size(total), percent: num(Math.floor(bytes / total * 100)) }) : t('downloadSize', { size: size(bytes) });
}

/** 下載時進度條在建立 WSL 這一步之內跟著前進 */
const progressValue = ({ index, steps }: Job) => index + (steps[index] === 'setup' ? fetched : 0);

const stepCount = ({ index, steps }: Job) => t('stepCount', { done: num(index), total: num(steps.length) });

function elapsed(active: Job): string {
  const time = t('elapsed', { time: duration((active.finished ?? Date.now()) - active.started) });
  return active.state === 'done' ? time : `${stepCount(active)} · ${time}`;
}

function headline(active: Job): string {
  const { state } = active;
  const symbol = state === 'done' ? 'circle' : state === 'failed' ? 'warn' : 'package';
  const notes = [...active.skipped.map(step => `skip_${step}`), ...new Set(active.warnings.map(w => `warn_${w}`))];
  const items = notes.map(key => `<div><p>${esc(name(key))}</p>${REPAIRS[key] ? command(REPAIRS[key]) : ''}</div>`).join('');
  const warnings = items && `<div class="problem warn">${note('warningTitle', 'warn')}${items}</div>`;
  const detail = state === 'failed' ? problem(active.error ?? '') : state === 'done' ? `<p>${esc(t('ready', { name: active.name }))}</p>${warnings}`
    : downloaded === null ? '' : `<p id="downloaded">${downloadSize()}</p>`;
  const bar = state === 'done' ? '' : `<progress max="${active.steps.length}" value="${progressValue(active)}" aria-label="${stepCount(active)}"></progress>`;
  return `<div class="status ${state}">${icon(symbol)}${t(state)}</div><h2 aria-live="polite">${esc(currentTask(active))}</h2>
    <p id="elapsed">${elapsed(active)}</p>${bar}${detail}`;
}

function jobButtons(active: Job): string {
  if (active.state === 'working') return btn('askStop', 'stopInstall', { icon: 'close' });
  if (active.state === 'failed') {
    const { code } = diagnose(active.error ?? '');
    // 帳號在首頁更換，搬移檔也要重新選；直接重試會得到相同的結果
    if (code === 'account' || code === 'foreign') return btn('showLog', 'showLog', { icon: 'log' }) + primary('leave', 'toHome', 'home');
    const next = code === 'changed' ? primary('reconfirm', 'reconfirm', 'update') : primary('retry', 'retry', 'refresh');
    return btn('leave', 'later') + btn('showLog', 'showLog', { icon: 'log' }) + next;
  }
  return btn('leave', 'toHome', { icon: 'home' }) + (active.warnings.length || active.skipped.length ? btn('showLog', 'showLog', { icon: 'log' }) : '')
    + primary('terminal', 'terminal', 'terminal');
}

const jobActions = (active: Job) => group(jobButtons(active));

function level(line: string): [string, string] {
  if (/^[\d:]+ +(✗|ERROR|E:)/.test(line)) return ['error', line];
  return [/^[\d:]+ +WARN/.test(line) ? 'warn' : 'info', line];
}

function progressView(): string {
  if (!job) return waiting(t('loading'));
  const arrow = `data-arrow="${logOpen ? 'up' : 'down'}"`;
  return heading(isNew(job) ? 'progress' : 'updating', context(job.name), '') + panel(`
    <ol class="rail timeline" tabindex="0" aria-label="${t('stepList')}">${timeline(job)}</ol>
    <article class="work job ${job.state}"><div class="scroller">
      <div class="jobtop"><div id="headline">${headline(job)}</div>${machine()}</div>
      <div class="logArea">${btn('toggleLog', 'logs', { icon: 'terminal', cls: 'wide tile', extra: arrow })}
        <curio-logs plain ${logOpen ? '' : 'hidden'}>${inline(lines.map(level))}</curio-logs></div></div>
      <footer id="jobActions" data-state="${job.state}">${jobActions(job)}</footer></article>`, 'split progress');
}

function paintJob() {
  const actions = $<HTMLElement>('#jobActions');
  if (view !== 'progress' || !job || !actions) return;
  $('.timeline')!.innerHTML = timeline(job);
  $('.job')!.className = `work job ${job.state}`;
  $('#headline')!.innerHTML = headline(job);
  if (actions.dataset.state !== job.state) {
    const focused = actions.contains(document.activeElement);
    actions.innerHTML = jobActions(job);
    actions.dataset.state = job.state;
    if (focused) $('#jobActions curio-button:last-child')?.$('button').focus();
  }
  if (logOpen) $<CurioLogs>('curio-logs')?.follow();
  track();
}

/** 讓目前的步驟保持在看得到的範圍 */
function track() {
  const box = $<HTMLElement>('.timeline');
  const item = box?.querySelector<HTMLElement>('[aria-current]');
  if (!box || !item) return;
  if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight - 12 || item.offsetTop < box.scrollTop) {
    box.scrollTop = item.offsetTop - box.clientHeight * 0.4;
  }
}

const envHeading = (key: Key) => heading(key, context(current));
const starting = (key: Key) => envHeading(key) + waiting(t('starting', { name: current }), openedAt);
const secondary = (key: Key, body: string, foot = '') =>
  envHeading(key) + panel(`<div class="scroller">${body}</div>${foot ? `<footer>${group(foot)}</footer>` : ''}`, 'work');

function detailsView(): string {
  if (!status) return starting('details');
  const { steps } = status;
  const rows = TOOLS.map(tool => {
    const { state, selected, versions } = steps[tool] ?? { state: 'missing' as const, selected: false, versions: [] };
    const complete = state === 'complete';
    const known = versions.map(([title, found]) => (found.length ? `${title} ${found.join(' / ')}` : t('noVersion', { name: title })));
    // 需要處理的：選過但沒有裝完整，或查不到版本
    const alert = complete ? versions.some(([, found]) => !found.length) : selected;
    const text = complete ? list(known) || t('installed')
      : selected ? t(state === 'skipped' ? 'skipped' : 'incomplete') : [t('missing'), info(tool)].filter(Boolean).join(' · ');
    const action: Key = complete ? 'repair' : selected ? 'finish' : 'append';
    return `<div class="toolRow ${alert ? 'alert' : complete ? 'good' : ''}">${icon(alert ? 'warn' : complete ? 'circle' : 'package')}<b>${name(tool)}</b>
      <span>${esc(text)}</span>${btn(`tool:${tool}`, action, { icon: action === 'append' ? 'plus' : 'refresh', cls: 'wide' })}</div>`;
  });
  return secondary('details', `<div class="toolGrid">${rows.join('')}</div>`);
}

function updateView(): string {
  if (!update) return starting('update');
  const known = update.current !== null && parseVersion(update.current) !== null;
  if (known && !newer(update.latest, update.current!)) {
    return secondary('update', row('current', update.current!) + note('latest', 'circle'), btn('home', 'toHome', { icon: 'home' }));
  }
  const changed = update.steps.length ? update.steps.map(name) : [t('noChanges')];
  return secondary('update', `<p class="jump"><span>${known ? esc(update.current) : t('unknown')}</span>${icon('right')}<b>${esc(update.latest)}</b></p>
    <h2 class="mt">${t('changesTo')}</h2><ul class="chips">${changed.map(text => `<li>${esc(text)}</li>`).join('')}</ul>
    <div class="mt">${field('password', { label: 'linuxPass', password: true, hint: 'pwdHint' })}</div>`, btn('home', 'cancel') + primary('startUpdate', 'startUpdate', 'update'));
}

const sparseOff = () => `wsl --terminate ${current}; wsl --manage ${current} --set-sparse false`;

function compactView(): string {
  if (compacting) return secondary('compact', busy('compact', disk?.sparse ? 'trimming' : 'compacting', 'compactBusy', startedAt));
  if (!disk) return starting('compact');
  const free = Math.max(0, disk.size - disk.used);
  const part = disk.size ? Math.min(100, disk.used / disk.size * 100) : 100;
  const amount = (key: Key, bytes: number, cls = '') => `<p class="${cls}"><span>${t(key)}</span><b>${size(bytes)}</b></p>`;
  const sparse = `${note('trimNote')}<div class="warn mt">${note('sparseRisk', 'warn', { size: size(disk.size) })}
    <div class="steps"><p>${t('sparseSteps')}</p>${command(sparseOff())}</div></div>`;
  return secondary('compact', `<div class="meter" aria-hidden="true"><i style="width:${part.toFixed(1)}%"></i></div>
    <div class="legend">${amount('actual', disk.used, 'used')}${amount('reclaim', free, 'free')}${amount('virtual', disk.size)}</div>${disk.sparse ? sparse : warn('stopWarn')}`,
    btn('home', 'cancel') + primary('goCompact', disk.sparse ? 'goTrim' : 'goCompact', 'compact'));
}

function saveForm(): string {
  const { folders, selected, exclude, keys, adding, expanded } = backupPlan;
  return `<div class="backupGrid"><div><div class="line"><h2>${t('sources')}</h2>${adding ? '' : btn('addDir', 'addDir', { icon: 'plus', kind: 'quiet' })}</div>
    ${checks('source', folders.map(folder => [folder]), selected, 'paths')}
    ${adding ? `<div class="file">${field('dir', { placeholder: '~/', room: 'badDir' })}${btn('add', 'add', { icon: 'plus' })}</div>` : ''}
    <div class="rule"></div>${checks('keys', [[t('keys')]], keys ? [t('keys')] : [], 'paths')}
    <details ${expanded ? 'open' : ''}><summary>${t('exclude')}${count(exclude.length)}${icon('down')}</summary>
    <curio-tags plain id="exclude" label="${t('exclude')}">${inline(exclude)}</curio-tags></details>${note('backupOnce')}</div>
    <div><h2>${t('secret')}</h2>${fileField('destination', 'save', { room: 'err_exists' })}
    ${field('encrypt', { label: 'encryption', password: true })}${field('again', { label: 'confirm', password: true })}</div></div>`;
}

function restoreForm(): string {
  if (backupPage === 'restore') {
    return `<div class="restoreGrid"><div><h2>${t('unlock')}</h2>${fileField('archive', 'file', { label: 'archiveFile' })}
      ${field('decrypt', { label: 'archivePass', password: true })}${note('previewHint')}</div>${machine()}</div>`;
  }
  const rows = (kind: 'new' | 'replace' | 'skip', symbol: string) => changes[kind].map(path => `<div class="${kind}"><b>${icon(symbol)}${t(kind)}</b>
    <code>~/${esc(path)}</code>${kind === 'skip' ? `<small>${t('conflict')}</small>` : ''}</div>`).join('');
  return `<h2>${t('changes')}</h2><div class="changes">${rows('new', 'plus')}${rows('replace', 'refresh')}${rows('skip', 'warn')}</div>
    ${changes.replace.length ? `<div class="move"><p>${t('keptIn')}</p><code>${KEPT_FOLDER}</code></div>` : ''}`;
}

function wholeForm(): string {
  return `<h2>${t('whole')}</h2><p>${t('wholeHint')}</p><div class="mt">${fileField('whole', 'save', { label: 'destination', room: 'err_exists' })}</div>
    ${warn('wholeSecret')}<div class="mt">${note('wholeSize')}</div>`;
}

const exportedSize = () => t('exportedSize', { size: size(exported) });

function backupView(): string {
  if (exporting) {
    return secondary('backup', busy('package', 'exporting', 'exportBusy', startedAt, `<p id="exported">${exportedSize()}</p>`));
  }
  if (!status) return starting('backup');
  const finished = (key: Key, text: string, path: string, more = '') => envHeading('backup') + panel(`<div class="empty">${icon('circle')}<h2>${t(key)}</h2>
    <p>${text}</p>${path ? `<code>${esc(path)}</code>` : ''}${more}${primary('home', 'toHome', 'home')}</div>`);
  if (backupPage === 'saved') {
    const left = saved.left.length ? `<p>${t('notSaved')}</p><code>${saved.left.map(esc).join('<br>')}</code>` : '';
    return finished('saved', t('savedTo'), saved.path, left);
  }
  if (backupPage === 'restored') {
    const total = t('result', { a: num(restored.new), b: num(restored.replace), c: num(restored.skip) });
    return finished('restored', restored.kept ? `${total}<br>${t('keptIn')}` : total, restored.kept ?? '');
  }
  if (backupPage === 'exported') return finished('exported', t('exportedTo'), saved.path, `<p>${t('wholeSecret')}</p>`);
  const tab: Key = backupPage === 'save' ? 'saveTab' : backupPage === 'whole' ? 'wholeTab' : 'restoreTab';
  const tabs = `<curio-tabs plain options="${[t('saveTab'), t('restoreTab'), t('wholeTab')].join(',')}" value="${t(tab)}"></curio-tabs>`;
  const body = { save: saveForm, restore: restoreForm, preview: restoreForm, whole: wholeForm }[backupPage]();
  const alert = { save: warn('warning'), whole: warn('exportStops'), restore: '', preview: '' }[backupPage];
  const buttons = {
    save: btn('home', 'cancel') + primary('startBackup', 'startBackup', 'lock'),
    restore: btn('home', 'cancel') + primary('preview', 'preview', 'right', 'end'),
    whole: btn('home', 'cancel') + primary('exportAll', 'exportAll', 'package'),
    preview: btn('editFile', 'back', { icon: 'back' }) + (changes.new.length || changes.replace.length ? primary('restore', 'restore', 'backup') : ''),
  }[backupPage];
  return envHeading('backup') + panel(`${tabs}<div class="scroller" role="tabpanel">${body}</div>
    <footer>${alert}<span role="alert" id="alert"></span>${group(buttons)}</footer>`, 'work backup');
}

function settingsView(): string {
  const setting = (key: 'lang' | 'theme', options: [string, string][], selected: string) =>
    `<div class="pref"><b>${t(key)}</b>${segment(key, [['system', t('system')], ...options], selected, t(key))}</div>`;
  return heading('settings', '', 'return') + panel(`<div class="settings">${setting('lang', Object.entries(LANGUAGES), language)}
    ${setting('theme', [['light', t('light')], ['dark', t('dark')]], theme)}
    <div class="pref entry"><b>${t('wslConfig')}</b><div><span>${t('wslConfigEntry')}</span>${btn('wslconfig', 'openConfig', { icon: 'right' })}</div></div>
    <div class="pref entry image">${imageText()}</div>
    <div class="pref about">${aboutText()}</div></div>`);
}

function imageText(): string {
  const text = image?.size ? t(image.complete ? 'imageSaved' : 'imagePartial', { size: size(image.size) }) : t('imageNone');
  const action = image?.size ? btn('clearImage', 'deleteImage', { icon: 'trash' }) : '';
  return `<b tabindex="-1">${t('image')}</b><div><span>${text}</span>${action}</div>`;
}

/** 可以下載的桌面版新版，沒有時是空字串 */
const newRelease = () => (installer !== null && newer(installer, about.version) ? installer : '');

/** 有新版時在設定按鈕加上紅點 */
function markSettings() {
  const release = newRelease();
  const label = release ? t('settingsNew', { v: release }) : t('settings');
  const settings = $('.prefs');
  if (!settings || settings.title === label) return;
  settings.classList.toggle('new', release !== '');
  settings.title = label;
  settings.setAttribute('label', label);
  settings.update();
}

function aboutText(): string {
  const release = newRelease();
  const action = release ? button(`openWeb:${release}`, t('openRelease', { v: release }), { icon: 'download', cls: 'new' })
    : btn('openWeb', 'openProject', { icon: 'open' });
  // 版本寫在按鈕上；沒有網頁可以開啟時才用文字說明
  const text = release && !about.web ? `<small>${t('newApp', { v: release })}</small>` : '';
  return `<b>${t('about')}</b><div><span>outpost ${esc(about.version)}</span>${about.web ? action : text}</div>`;
}

const recordTitle = (entry: LogEntry) => t(`log${capital(entry.kind)}` as Key, { name: entry.name });
const recordNote = (entry: LogEntry) => t('logNote', { state: t(entry.state), time: when(entry.at) });
const recordIcon = (entry: LogEntry) =>
  entry.state === 'failed' ? 'warn' : ({ create: 'cube', move: 'cube', update: 'update', tool: 'tools', compact: 'compact', docker: 'container', delete: 'trash' }[entry.kind] ?? 'backup');

function logsView(): string {
  const entry = logs.find(e => e.id === record);
  const items = logs.filter(e => !onlyBad || bad(e))
    .map(e => nav(`record:${e.id}`, recordTitle(e), { note: recordNote(e), icon: recordIcon(e), selected: e.id === record }));
  if (!onlyBad) items.unshift(nav(`record:${APP_LOG}`, t('appLog'), { icon: 'log', selected: record === APP_LOG }));
  const filter = segment('onlyBad', [['all', t('allLogs')], ['bad', t('badLogs')]], onlyBad ? 'bad' : 'all', t('logPage'));
  return heading('logPage', '', 'return') + panel(`<nav class="rail logRail" aria-label="${t('logPage')}">${filter}
      ${items.join('') || `<p class="none">${t('noBad')}</p>`}</nav>
    <article class="work"><div class="scroller logView"><div><h2 tabindex="-1">${esc(entry ? recordTitle(entry) : t('appLog'))}</h2>
      <p>${entry ? esc(recordNote(entry)) : ''}</p></div>
      <curio-terminal plain no-rerun>${inline(recordLines)}</curio-terminal>${note('logPrivacy')}</div>
      <footer>${group(btn('openLogs', 'openFolder', { icon: 'folder' }) + primary('copyLog', 'copyLog', 'copy'))}</footer></article>`, 'split logsPage');
}

const views: Record<View, () => string> = {
  home: homeView, create: createView, move: moveView, progress: progressView, backup: backupView, details: detailsView, update: updateView, compact: compactView,
  docker: () => dockerView(current), settings: settingsView, logs: logsView,
  wslconfig: wslView,
};

function render(focus?: 'heading' | 'section') {
  const scrolled = drawn?.view === view ? $('.rail')?.scrollTop : 0;
  drawn = { view, html: views[view]() };
  const main = $('main')!;
  main.innerHTML = drawn.html;
  restoreFields(main);
  markSettings();
  tick();
  // 路徑常比欄位長，停留時顯示完整內容
  for (const element of $$('.file curio-field')) element.title = form[element.id] ?? '';
  if (view === 'progress') {
    track();
    $('[data-action=toggleLog]')?.$('button').setAttribute('aria-expanded', String(logOpen));
    scrollToEnd('curio-logs');
  }
  if (view === 'logs') scrollToEnd('curio-terminal');
  if (view === 'docker') syncAll();
  if (view === 'wslconfig') syncWsl();
  hold();
  const rail = $('.rail');
  if (rail && scrolled) rail.scrollTop = scrolled;
  if (focus === 'heading') $<HTMLElement>('h1')?.focus({ preventScroll: true });
  if (focus === 'section') $<HTMLElement>('.scroller h2')?.focus({ preventScroll: true });
}

/** 放回 box 裡輸入過、但不寫在 HTML 裡的內容 */
function restoreFields(box: HTMLElement) {
  for (const element of box.querySelectorAll<CurioElement>('curio-field[type=password], #account')) {
    const value = form[element.id];
    if (value !== undefined) element.value = value;
  }
}

/** 背景讀取完成後更新畫面。只換掉 parts 裡內容有變的區塊，其他區塊的輸入、焦點與捲動位置不變 */
function repaint(parts = ['.rail', '.home > :last-child']) {
  const html = views[view]();
  if (html === drawn?.html) return;
  const parse = (text: string) => {
    const box = document.createElement('template');
    box.innerHTML = text;
    return box.content;
  };
  const before = parse(drawn?.html ?? '');
  const after = parse(html);
  if (!parts.every(part => before.querySelector(part) && after.querySelector(part))) return render('heading');
  drawn = { view, html };
  const chosen = (page: DocumentFragment) => page.querySelector<HTMLElement>('[data-current=true]')?.dataset.action;
  const same = chosen(before) === chosen(after);
  for (const part of parts) {
    const next = after.querySelector<HTMLElement>(part)!;
    if (before.querySelector(part)!.isEqualNode(next)) continue;
    const old = $(part)!;
    const focused = old.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const scroller = (box: HTMLElement) => box.querySelector('.scroller') ?? box;
    const top = scroller(old).scrollTop;
    old.replaceWith(next);
    restoreFields(next);
    if (same || part === '.rail') scroller(next).scrollTop = top;
    if (!focused) continue;
    const button = same && [...next.querySelectorAll<CurioElement>('curio-button')].find(e => e.dataset.action === focused.dataset.action);
    const title = same && focused.matches('h2') ? next.querySelector('h2') : null;
    (button ? button.$('button') : title ?? $('h1'))?.focus({ preventScroll: true });
  }
}

/** 等待回應期間可能已經打開日誌或設定，返回時才重畫 */
function refresh(focus: 'heading' | 'section' = 'heading') {
  if (!isAside(view)) render(focus);
}

function hold() {
  for (const element of $$<HTMLElement>('.scroller, curio-tabs')) element.inert = held === view;
}

/** 等待回應時不能修改 owner 畫面的內容，結果才會對應到送出的內容。開始時可能正在看日誌或設定，所以由呼叫端指定 */
async function keep<T>(owner: View, run: () => Promise<T>): Promise<T> {
  const focused = document.activeElement as CurioElement | null;
  held = owner;
  hold();
  try {
    return await run();
  } finally {
    held = null;
    hold();
    if (focused?.matches('curio-field') && focused.isConnected && document.activeElement === document.body) focused.$('input').focus();
  }
}

/** 等待期間不能回首頁，離開會看不到結果 */
async function lock<T>(run: () => Promise<T>): Promise<T> {
  locked = true;
  try {
    return await run();
  } finally {
    locked = false;
    unsay(t('waitForResult'));
  }
}

/** 可以從任何畫面打開，不影響原本畫面的內容 */
const isAside = (target: View) => target === 'logs' || target === 'settings' || target === 'wslconfig';

/** 正在看日誌或設定時，返回後再顯示一次 */
function tell(show: () => void) {
  show();
  if (isAside(view)) missed.push(show);
}

function scrollToEnd(selector: string) {
  const box = $(selector)?.$('.s');
  if (box) box.scrollTop = box.scrollHeight;
}

const isFault = (error: unknown): error is Fault => typeof error === 'object' && error !== null && 'code' in error;
const faultCode = (error: unknown) => (isFault(error) ? error.code : '');

function explain(error: unknown): string {
  if (!isFault(error)) return t('err_system', { detail: String(error) });
  const key = `err_${error.code}`;
  return has(key) ? t(key, { detail: error.detail }) : t('err_system', { detail: `${error.code} ${error.detail}` });
}

const load = <T>(get: () => Promise<T>, set: (value: T) => void): Load => async () => {
  const value = await get();
  return () => set(value);
};

/** 讀取期間換頁，或畫面已經有較新的資料時，不採用結果也不回報錯誤，回傳 false */
async function read(task: Load): Promise<boolean> {
  const own = visit;
  const order = ++reads;
  const usable = () => own === visit && order > shown;
  try {
    const apply = await task();
    if (!usable()) return false;
    shown = order;
    if (!isAside(view)) unread = undefined;
    apply();
    return true;
  } catch (error) {
    if (usable()) throw error;
    return false;
  }
}

const readHome = load(() => api.overview(), next => {
  data = next;
  loaded = true;
  const shown = environment()?.name ?? '';
  if (shown !== current) form = {};
  current = shown;
});

/** 換到指定的畫面。actions 不可等待它完成，等待期間其他按鈕沒有作用 */
async function go(target: View, task?: Load) {
  visit++;
  if (!isAside(target)) {
    missed = [];
    form = {};
    unread = task;
    openedAt = Date.now();
  }
  view = target;
  render('heading');
  if (task) await fill(task);
}

/** 讀取目前畫面的資料並顯示 */
async function fill(task: Load) {
  const target = view;
  try {
    if (!(await read(task))) return;
    if (target === 'home') repaint();
    else render('heading');
  } catch (error) {
    say(explain(error));
    if (isAside(target)) void go('settings');
    else if (target === 'home') render('heading');
    else home();
  }
}

function home() {
  status = null;
  void go('home', readHome).then(checkLatest);
  void checkInstaller();
}

/** 等待回應之後換到 target。正在看日誌或設定時，返回後才換 */
function arrive(target: View, task?: Load) {
  if (!isAside(view)) return void go(target, task);
  back = target;
  form = {};
  missed = [];
  unread = task;
}

async function checkLatest() {
  const found = await api.latest();
  if (found === latest) return;
  latest = found;
  if (view === 'home') repaint();
}

async function checkInstaller() {
  installer = await api.installer();
  markSettings();
  const row = $<HTMLElement>('.about');
  if (view !== 'settings' || !row) return;
  const focused = row.contains(document.activeElement);
  row.innerHTML = aboutText();
  if (focused) row.querySelector<CurioElement>('curio-button')?.$('button')?.focus();
}

async function checkImage() {
  image = await api.savedImage().catch(() => null);
  const row = $<HTMLElement>('.image');
  if (view !== 'settings' || !row) return;
  const focused = row.contains(document.activeElement);
  row.innerHTML = imageText();
  // 按鈕可能已經不在，焦點留在這一列
  if (focused) (row.querySelector<CurioElement>('curio-button')?.$('button') ?? row.querySelector('b'))?.focus();
}

/** 日誌與設定返回時回到原本的畫面，輸入的內容還在 */
function aside(target: 'logs' | 'settings' | 'wslconfig', task?: Load) {
  if (!isAside(view)) back = view;
  void go(target, task);
}

function goBack() {
  const messages = missed;
  missed = [];
  visit++;
  view = back;
  render('heading');
  for (const show of messages) show();
  if (unread) void fill(unread);
  else void revisit();
}

/** choose 從清單挑出要打開的日誌，預設是目前這一份 */
const readLogs = (choose: (entries: LogEntry[]) => string | undefined = () => record): Load => async () => {
  const entries = await api.listLogs();
  const id = choose(entries);
  const next = entries.some(e => e.id === id) ? id! : APP_LOG;
  const text = await api.readLog(next).catch(() => []);
  return () => {
    logs = entries;
    record = next;
    recordLines = text;
  };
};

/** 操作結束時更新清單上的狀態 */
async function refreshLogs() {
  if (view !== 'logs') return;
  const entries = await api.listLogs().catch(() => null);
  if (!entries || view !== 'logs') return;
  logs = entries;
  repaint(['.rail', '.logView > :first-child']);
}

async function watch() {
  await listen<null>('idle', () => void refreshLogs());
  await listen<Job>('job', next => {
    const before = job?.state;
    job = next;
    if (next.state === 'working') {
      if ($('#stopEffect')) $('#stopEffect')!.textContent = stopEffect(next);
    } else {
      if (before === 'working' && next.state !== 'stopped') announce(next);
      if ($('#stopEffect')) closeDialog();
    }
    paintJob();
  });
  await listen<{ log: string; line: string }>('line', ({ log, line }) => {
    if (log === job?.log) {
      lines.push(line);
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      if (view === 'progress') $<CurioLogs>('curio-logs')?.add(...level(line));
    }
    if (view === 'logs' && log === record) {
      recordLines.push(line);
      $<CurioTerminal>('curio-terminal')?.write(line);
    }
  });
  await listen<Download | null>('downloaded', next => {
    const toggled = (next === null) !== (downloaded === null);
    downloaded = next;
    if (next?.total) fetched = Math.min(1, next.bytes / next.total);
    const text = $('#downloaded');
    if (toggled) paintJob();
    else if (text && job) {
      text.textContent = downloadSize();
      $<HTMLProgressElement>('#headline progress')!.value = progressValue(job);
    }
  });
  await listen<Download | null>('exported', next => {
    if (!next) return;
    exported = next.bytes;
    const text = $('#exported');
    if (text) text.textContent = exportedSize();
  });
  await listen<string>('closing', what => (what === 'job' ? askStop(true) : blockClose()));
}

function announce(finished: Job) {
  if (document.hasFocus()) return;
  const step = name(finished.steps[finished.index] ?? '');
  void api.notify('outpost', t(finished.state === 'done' ? 'notifyDone' : 'notifyFailed', { name: finished.name, step }));
}

function stopEffect(active: Job): string {
  const step = active.steps[active.index] ?? '';
  return step === 'setup' && !active.created ? t(active.kind === 'move' ? 'stopMove' : 'stopSetup') : t('stopStep', { step: name(step) });
}

function askStop(closing = false) {
  if (!job) return;
  dialog({
    title: t(closing ? 'stillWorking' : 'stopTitle'),
    body: `<p id="stopEffect">${esc(stopEffect(job))}</p>`,
    actions: (closing ? btn('stopClose', 'stopClose') : btn('stopNow', 'stopNow')) + primary('dismiss', 'stay'),
    focus: '[data-action=dismiss]',
  });
}

function blockClose() {
  dialog({ title: t('cannotClose'), body: `<p>${t('busyClose')}</p>`, actions: primary('dismiss', 'understood'), focus: '[data-action=dismiss]' });
}

/** 送出之後不能取消或回首頁，否則看起來已經取消，工作仍會開始 */
async function startJob(run: () => Promise<void>) {
  const cancel = (off: boolean) => $('#dialog [data-action=dismiss]')?.toggleAttribute('disabled', off);
  cancel(true);
  try {
    lines = [];
    logOpen = false;
    fetched = 0;
    await lock(async () => {
      await run();
      job = await api.job();
    });
  } catch (error) {
    if (faultCode(error) === 'password') return tell(() => reject('password', 'err_password'));
    throw error;
  } finally {
    cancel(false);
  }
  if ($<HTMLDialogElement>('#dialog')!.open) closeDialog();
  arrive('progress');
}

/** 停止並離開目前的工作，回傳它最後的狀態 */
async function abandon(): Promise<Job | null> {
  await api.stop();
  const last = job;
  current = last?.name ?? current;
  job = null;
  if ($<HTMLDialogElement>('#dialog')!.open) closeDialog();
  home();
  return last;
}

/** 密碼可以只有空白，其他欄位不行 */
const need = (id: string): boolean => Boolean(SECRETS.includes(id) ? form[id] : form[id]?.trim()) || reject(id, 'need');

function matching(id: string, repeat: string): boolean {
  if (!form[id]) return reject(id, 'need');
  return form[repeat] === form[id] || reject(repeat, form[repeat] ? 'mismatch' : 'need');
}

function checkAccount(): boolean {
  const account = form.account?.trim() ?? '';
  if (!need('account')) return false;
  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(account)) return reject('account', 'badAccount');
  return !RESERVED.includes(account) || reject('account', 'reserved');
}

/** 改過內容之後，後面的頁面要重新確認 */
function invalidate() {
  const at = PAGES.indexOf(page);
  if (view !== 'create' || reached <= at) return;
  reached = at;
  for (const target of PAGES.slice(at + 1)) $(`[data-action="page:${target}"]`)?.toggleAttribute('disabled', true);
  $<HTMLElement>('#order')!.hidden = false;
}

/** 檢查新環境的名稱與安裝位置 */
async function checkPlace(owner: View): Promise<boolean> {
  const name = form.name?.trim() ?? '';
  const location = form.location?.trim() ?? '';
  if (!/^[A-Za-z0-9][\w.-]*$/.test(name)) return reject('name', 'badName');
  if (data.names.some(n => n.toLowerCase() === name.toLowerCase())) return reject('name', 'duplicate');
  if (location && !(await keep(owner, () => api.checkLocation(location)))) {
    tell(() => reject('location', 'badPath'));
    return false;
  }
  form.name = name;
  return true;
}

/** 檢查目前這一頁，正確時把內容收進 plan */
async function checkPage(): Promise<boolean> {
  const value = (id: string) => form[id]?.trim() ?? '';
  if (page === 'basic') {
    if (!(await checkPlace('create'))) return false;
    if (!checkAccount()) return false;
    if (!matching('password', 'repeat')) return false;
    Object.assign(plan, { location: value('location'), account: value('account') });
  }
  if (page === 'extras') {
    if (value('archive') && !need('archivePassword')) return false;
    if (!value('archive') && form.archivePassword) return reject('archive', 'need');
    if (value('gitEmail') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('gitEmail'))) return reject('gitEmail', 'badMail');
    Object.assign(plan, { archive: value('archive'), gitName: value('gitName'), gitEmail: value('gitEmail') });
  }
  return true;
}

function showPage(target: Page) {
  page = target;
  reached = Math.max(reached, PAGES.indexOf(target));
  refresh('section');
}

const actions: Record<string, (id: string, extra: string, trigger?: CurioElement) => void | Promise<void>> = {
  home: () => (locked ? say(t('waitForResult')) : home()),
  leave: async () => void (await abandon()),
  env: id => {
    current = id;
    form = {};
    render();
    $('[data-current=true]')?.$('button').focus({ preventScroll: true });
  },
  terminal: async () => {
    await api.terminal(job?.name ?? current);
    // WSL 啟動需要一點時間，稍後再更新狀態
    setTimeout(() => void revisit(), 3000);
  },
  settings: () => {
    aside('settings');
    void checkInstaller();
    void checkImage();
  },
  clearImage: async () => {
    try {
      await api.clearImage();
      say(t('imageCleared'));
    } finally {
      await checkImage();
    }
  },
  openWeb: id => api.openWeb(id || null),
  wslconfig: () => {
    const own = ++setupRead;
    waitForSetup();
    aside('wslconfig', async () => {
      const next = await api.wslSetup().catch(error => {
        if (hasNewer(own)) return null;
        throw error;
      });
      return () => setSetup(next, own);
    });
  },
  copyConfig: async () => {
    await navigator.clipboard.writeText(configFile().text).then(() => say(t('configCopied')), () => say(t('configCopyFailed')));
  },
  saveConfig: async () => {
    if (saving) return;
    saving = true;
    try {
      const { text, target } = configFile();
      const path = await api.pick('save', target);
      if (!path) return;
      await api.saveConfig(path, text);
      say(t('configSaved', { path }));
      const own = ++setupRead;
      const next = await api.wslSetup().catch(() => null);
      if (next) {
        if (!savedSetup(next, own) && view === 'wslconfig') render('heading');
      } else if (own === setupRead) say(t('configSavedOnly', { path }));
    } finally {
      saving = false;
    }
  },
  return: goBack,

  create: () => {
    plan = emptyPlan();
    page = 'basic';
    reached = 0;
    void go('create');
    form.name = newName();
    render('heading');
  },
  move: () => {
    void go('move');
    form.name = newName();
    render('heading');
  },
  startMove: async () => {
    if (!need('archive') || !(await lock(() => checkPlace('move')))) return;
    const plan = { archive: form.archive!.trim(), location: form.location?.trim() ?? '' };
    await startJob(() => api.start({ kind: 'move', name: form.name!, plan, password: '' }));
  },
  prev: () => showPage(PAGES[PAGES.indexOf(page) - 1] ?? 'basic'),
  next: async () => {
    if (await checkPage()) showPage(PAGES[PAGES.indexOf(page) + 1] ?? 'review');
  },
  page: async id => {
    const target = id as Page;
    if (PAGES.indexOf(target) < PAGES.indexOf(page) || (await checkPage())) showPage(target);
  },
  install: () => startJob(() => api.start({
    kind: 'create',
    name: form.name ?? '',
    plan: { ...plan, tools: selectedTools() },
    password: form.password ?? '',
    archivePassword: form.archivePassword ?? '',
  })),
  resume: async () => {
    form.account ??= environment()?.partial?.plan.account ?? '';
    if ($('#account') && !checkAccount()) return;
    if ($('#password') && !need('password') || ($('#archivePassword') && !need('archivePassword'))) return;
    await startJob(() => api.resume(current, form.password ?? '', form.archivePassword ?? '', $('#account') ? form.account!.trim() : ''));
  },
  retry: async () => {
    await api.retry();
    job = await api.job();
    paintJob();
  },
  askStop: () => askStop(),
  dismiss: closeDialog,
  stopNow: async () => {
    const last = await abandon();
    if (last?.steps[last.index] === 'setup' && !last.created) say(last.warnings.includes('left') ? t('leftAlone', { name: last.name }) : t('startOver'));
  },
  stopClose: async () => {
    await api.stop();
    await api.quit();
  },
  toggleLog: () => {
    logOpen = !logOpen;
    const trigger = $('[data-action=toggleLog]')!;
    trigger.dataset.arrow = logOpen ? 'up' : 'down';
    trigger.update();
    trigger.$('button').setAttribute('aria-expanded', String(logOpen));
    $<HTMLElement>('curio-logs')!.hidden = !logOpen;
    scrollToEnd('curio-logs');
  },

  details: () => {
    status = null;
    void go('details', load(() => api.details(current), next => (status = next)));
  },
  tool: id => {
    form.password = '';
    dialog({
      title: t('toolPassword'),
      body: `<p>${esc(t('toolPasswordHint', { name: name(id) }))}</p>${field('password', { label: 'linuxPass', password: true })}`,
      actions: btn('dismiss', 'cancel') + primary(`startTool:${id}`, 'confirmInstall'),
      focus: '#password',
    });
  },
  startTool: async id => {
    if (need('password')) await startJob(() => api.start({ kind: 'tool', name: current, plan: { tools: [id] }, password: form.password! }));
  },
  update: () => {
    update = null;
    void go('update', load(() => api.checkUpdate(current), next => (update = next)));
  },
  startUpdate: async () => {
    if (need('password')) await startJob(() => api.start({ kind: 'update', name: current, plan: { version: update!.latest }, password: form.password! }));
  },
  reconfirm: async () => {
    const target = job?.name ?? current;
    await api.stop();
    job = null;
    current = target;
    await actions.update!('', '');
  },
  compact: () => {
    disk = null;
    void go('compact', load(() => api.disk(current), next => (disk = next)));
  },
  copyCommand: async (_id, _extra, trigger) => {
    if (!trigger) return;
    const copied = await navigator.clipboard.writeText(trigger.previousElementSibling!.textContent!).then(() => true, () => false);
    const text = t(copied ? 'commandCopied' : 'commandCopyFailed');
    mark(trigger, text, copied ? 'circle' : 'warn');
    say(text);
  },
  goCompact: async () => {
    compacting = true;
    startedAt = Date.now();
    render('heading');
    let result = () => {};
    try {
      const sparse = disk?.sparse ?? false;
      await api.compact(current, sparse);
      const done = t(sparse ? 'trimmed' : 'compacted');
      result = () => say(done);
    } catch (error) {
      if (faultCode(error) !== 'readonly') throw error;
      result = explainReadonly;
      if (isAside(view)) say(t('readonlyTitle'));
    } finally {
      compacting = false;
      status = null;
      arrive('home', readHome);
    }
    if (result === explainReadonly && isAside(view)) missed.push(result);
    else tell(result);
  },

  askDelete: () => {
    const env = environment();
    if (!env) return;
    form.confirmName = '';
    const [before = '', after = ''] = t('deleteTitle', { name: '|' }).split('|');
    dialog({
      title: t('deleteTitle', { name: env.name }),
      titleHtml: `${esc(before)}${esc(env.name)}<button type="button" class="copy" data-action="copyName" aria-label="${t('copyName')}" title="${t('copyName')}">${icon('copy')}</button>${esc(after)}`,
      body: `${warn('deleteWarn')}<div class="facing">${row('location', env.folder)}${row('used', diskSize(env))}
        ${row('lastBackup', env.lastBackup ? ago(env.lastBackup) : t('never'))}</div>${field('confirmName', { label: 'confirmName', room: 'badConfirm' })}`,
      actions: btn('dismiss', 'cancel') + btn(`goDelete:${env.guid}`, 'deleteNow', { icon: 'trash', kind: 'primary', cls: 'danger' }),
      focus: '#confirmName',
    });
  },
  copyName: async () => {
    // 訊息列在對話框後面，結果改顯示在按鈕與欄位上
    const copied = await navigator.clipboard.writeText(environment()?.name ?? '').then(() => true, () => false);
    if (!copied) return void reject('confirmName', 'copyNameFailed');
    const copy = $<HTMLElement>('#dialog .copy');
    if (copy) copy.innerHTML = icon('check');
    copy?.setAttribute('aria-label', t('nameCopied'));
    const input = $('#confirmName')?.$<HTMLInputElement>('input');
    input?.focus();
    input?.select();
  },
  goDelete: async guid => {
    const env = data.environments.find(e => e.guid === guid);
    if (!env) return closeDialog();
    if (form.confirmName !== env.name) return void reject('confirmName', 'badConfirm', { name: env.name });
    closeDialog();
    deleting = env.name;
    startedAt = Date.now();
    render('heading');
    let left: string | null = null;
    try {
      left = await api.delete(env.name, guid);
      data.environments = data.environments.filter(e => e !== env);
      current = environment()?.name ?? '';
    } finally {
      deleting = '';
      arrive('home', readHome);
    }
    // arrive 會清掉錯過的訊息，所以最後才顯示
    const path = left;
    if (path === null) return tell(() => say(t('deleted', { name: env.name })));
    const show = () => explainLeft(env.name, path);
    if (isAside(view)) missed.push(show);
    else show();
  },

  docker: () => {
    resetDocker();
    void go('docker', load(() => api.dockerList(current), setDocker));
  },
  dockerKind: id => {
    showKind(id);
    render('section');
  },
  askClean: () => (pickedKeys().length ? askClean() : say(t('selectOne'))),
  goClean: async () => {
    closeDialog();
    startCleaning();
    render('heading');
    let result = null;
    try {
      result = await lock(() => api.dockerClean(current, pickedKeys()));
    } finally {
      endCleaning(result);
      if (view === 'docker') render('heading');
    }
  },
  cleanLog: () => aside('logs', readLogs(entries => entries.find(e => e.kind === 'docker')?.id)),

  backup: () => {
    status = null;
    backupPage = 'save';
    void go('backup', load(() => Promise.all([api.details(current), api.backupFolder()]), ([next, folder]) => {
      status = next;
      const { include, exclude } = next.backup;
      backupPlan = { folders: [...include], selected: [...include], exclude: [...exclude], keys: false, adding: false, expanded: false };
      const file = `${folder}\\${current}-${stamp()}`;
      form.destination = `${file}.tar.gz.age`;
      form.whole = `${file}-whole.tar.gz`;
    }));
  },
  addDir: () => {
    backupPlan.adding = true;
    render();
    $('#dir')?.$('input').focus();
  },
  add: () => {
    const dir = form.dir?.trim().replace(/\/$/, '') ?? '';
    if (!dir.startsWith('~/') || dir.slice(2).split('/').some(part => ['', '.', '..'].includes(part))) return void reject('dir', 'badDir');
    if (backupPlan.folders.includes(dir) || dir === '~/.ssh') return void reject('dir', 'dupDir');
    backupPlan.folders.push(dir);
    backupPlan.selected.push(dir);
    backupPlan.adding = false;
    form.dir = '';
    render();
    $('[data-action=addDir]')?.$('button').focus();
  },
  startBackup: async () => {
    if (backupPlan.adding && form.dir?.trim()) return actions.add!('', '');
    const { selected, exclude, keys } = backupPlan;
    if (!selected.length && !keys) return void ($('#alert')!.textContent = t('selectOne'));
    if (!need('destination') || !matching('encrypt', 'again')) return;
    const path = form.destination!.trim();
    // 空字串表示清單可以是空的，不改用設定檔的內容
    const options = [...['', ...selected].flatMap(v => ['--include', v]), ...['', ...exclude].flatMap(v => ['--exclude', v])];
    if (keys) options.push('--with-ssh');
    try {
      saved = { path, left: await lock(() => keep('backup', () => api.backup(current, path, options, form.encrypt!))) };
    } catch (error) {
      const code = faultCode(error);
      if (code === 'exists' || code === 'folder') return tell(() => reject('destination', `err_${code}`));
      throw error;
    }
    form.encrypt = form.again = '';
    backupPage = 'saved';
    refresh();
  },
  exportAll: async () => {
    if (!need('whole')) return;
    const path = form.whole!.trim();
    const { guid } = environment()!;
    exporting = true;
    startedAt = Date.now();
    exported = 0;
    render('heading');
    let taken: Key | null = null;
    try {
      await lock(() => api.exportAll(current, guid, path));
      saved = { path, left: [] };
      backupPage = 'exported';
    } catch (error) {
      const code = faultCode(error);
      if (code !== 'exists' && code !== 'folder') throw error;
      taken = `err_${code}`;
    } finally {
      exporting = false;
      refresh();
    }
    if (taken) tell(() => reject('whole', taken));
  },
  preview: async () => void (await previewRestore()),
  editFile: () => {
    backupPage = 'restore';
    render('heading');
  },
  restore: () => lock(async () => {
    try {
      restored = await keep('backup', () => api.restore(current, form.archive!.trim(), form.decrypt!, changes.id));
    } catch (error) {
      if (faultCode(error) !== 'changed') throw error;
      // 原本的清單已經不正確，先回到輸入的畫面；重新預覽成功才再次確認
      backupPage = 'restore';
      refresh();
      if (await previewRestore()) tell(() => say(explain(error)));
      return;
    }
    form.decrypt = '';
    backupPage = 'restored';
    refresh();
  }),
  pick: async (id, what) => {
    const path = await api.pick(what as 'file' | 'folder' | 'save', form[id]);
    const element = $(`#${id}`);
    if (!path || !element) return;
    form[id] = path;
    element.value = path;
    element.title = path;
    element.removeAttribute('error');
    invalidate();
  },

  // 從進度畫面進去時，直接打開這次的紀錄
  logs: () => (view === 'progress' ? actions.showLog!('', '') : aside('logs', readLogs())),
  showLog: () => {
    onlyBad = false;
    aside('logs', readLogs(() => job?.log ?? environment()?.partial?.log ?? record));
  },
  record: async id => {
    if (await read(readLogs(() => id))) render('section');
  },
  copyLog: async () => {
    await navigator.clipboard.writeText(recordLines.join('\n')).then(() => say(t('copied')), () => say(t('copyFailed')));
  },
  copyError: async () => {
    if (!job) return;
    const step = name(job.steps[job.index] ?? '');
    const { text: reason, raw } = diagnose(job.error ?? '');
    const text = [`outpost ${about.version}`, t('paused', { step }), raw || reason, '', ...lines.slice(-ERROR_LINES)].join('\n');
    await navigator.clipboard.writeText(text).then(() => say(t('copiedError')), () => say(t('copyFailed')));
  },
  openLogs: () => api.openLogs(),
};

function explainReadonly() {
  dialog({
    title: t('readonlyTitle'),
    body: `<p>${t('readonlyHint')}</p>${command('wsl --shutdown')}`,
    actions: primary('dismiss', 'understood'),
    focus: '[data-action=dismiss]',
  });
}

function explainLeft(name: string, path: string) {
  dialog({
    title: t('leftTitle', { name }),
    body: `<p>${t('leftHint')}</p><p><code>${esc(path)}</code></p>`,
    actions: primary('dismiss', 'understood'),
    focus: '[data-action=dismiss]',
  });
}

/** 預覽還原。有項目可以確認時回傳 true */
async function previewRestore(): Promise<boolean> {
  if (!need('archive') || !need('decrypt')) return false;
  try {
    changes = await keep('backup', () => api.preview(current, form.archive!.trim(), form.decrypt!));
  } catch (error) {
    const field = { password: 'decrypt', file: 'archive' }[faultCode(error)];
    if (!field) throw error;
    tell(() => reject(field, `err_${faultCode(error)}` as Key));
    return false;
  }
  if (!changes.new.length && !changes.replace.length && !changes.skip.length) {
    tell(() => say(t('noneToRestore')));
    return false;
  }
  backupPage = 'preview';
  refresh();
  return true;
}

async function revisit() {
  if (view === 'home' && (await read(readHome))) repaint();
}

async function act(action: string, trigger?: CurioElement) {
  if (pending) return;
  pending = true;
  // 很快就完成的操作不顯示等待狀態
  const busy = setTimeout(() => trigger?.toggleAttribute('busy', true), 150);
  const [key = '', id = '', extra = ''] = action.split(':');
  const from = view;
  try {
    await actions[key]?.(id, extra, trigger);
  } catch (error) {
    const show = () => say(explain(error));
    if (isAside(from)) show();
    else tell(show);
  } finally {
    clearTimeout(busy);
    trigger?.removeAttribute('busy');
    pending = false;
  }
}

/** 其他操作還在進行時也能用 */
const ALWAYS = ['dismiss', 'logs', 'settings', 'return', 'home', 'askStop', 'wslconfig', 'copyConfig', 'saveConfig'];

document.addEventListener('action', event => {
  const trigger = event.target as CurioElement;
  const { action } = trigger.dataset;
  if (!action) return;
  if (ALWAYS.includes(action)) void Promise.resolve(actions[action]!('', '')).catch(error => say(explain(error)));
  else void act(action, trigger);
});

document.addEventListener('click', event => {
  const copy = (event.target as Element).closest<CurioElement>('button.copy');
  if (copy) void act(copy.dataset.action!, copy);
});

document.addEventListener('input', event => {
  const element = event.target as CurioElement;
  if (!element.matches('curio-field')) return;
  form[element.id] = element.$<HTMLInputElement>('input').value;
  if (element.matches('.file curio-field')) element.title = form[element.id]!;
  element.removeAttribute('error');
  invalidate();
});

// 連按 Esc 時，瀏覽器不讓 cancel 事件阻止關閉，所以從按鍵攔下。焦點不在對話框裡時 Esc 也會關閉它，所以聽整個頁面
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('#dialog [data-action=dismiss]')?.hasAttribute('disabled')) event.preventDefault();
});

// Esc 與按鈕都會觸發 close，但事件較晚送達，這時可能已經打開另一個對話框
$<HTMLDialogElement>('#dialog')!.addEventListener('close', event => {
  const box = event.target as HTMLDialogElement;
  if (box.open) return;
  if (box.querySelector('#password')) form.password = '';
  box.replaceChildren();
});

// 不顯示 WebView2 的瀏覽器選單，也不讓快捷鍵重新整理或列印，重新整理會清掉輸入的內容
document.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('keydown', event => {
  if (event.key === 'F5' || (event.ctrlKey && !event.altKey && ['r', 'p'].includes(event.key.toLowerCase()))) event.preventDefault();
});

document.addEventListener('keydown', event => {
  const element = event.target as CurioElement;
  if (event.isComposing || event.key !== 'Enter' || !element.matches('curio-field')) return;
  if ((event.composedPath()[0] as Element).tagName !== 'INPUT') return;
  event.preventDefault();
  if (element.id === 'dir') return void act('add');
  const box = element.closest('dialog, .panel');
  box?.querySelector<CurioElement>('curio-button[kind=primary]')?.$('button').click();
});

document.addEventListener('toggle', event => {
  const element = event.target as Element;
  if (element.matches('details')) backupPlan.expanded = (element as HTMLDetailsElement).open;
}, true);

function choose(element: CurioElement) {
  const { key } = element.dataset;
  const value = element.dataset.values?.split(',')[element.at] ?? '';
  if (key === 'onlyBad') {
    onlyBad = value === 'bad';
    const shown = logs.find(e => e.id === record);
    const first = logs.find(bad);
    if (onlyBad && first && !(shown && bad(shown))) void act(`record:${first.id}`);
    else render();
    return;
  }
  if (key === 'lang') localStorage.setItem('language', (language = value as Language));
  if (key === 'theme') localStorage.setItem('theme', (theme = value as Theme));
  frame();
  render();
  $(`[data-key=${key}]`)?.$('[aria-checked=true]').focus({ preventScroll: true });
}

function select(element: CurioElement, values: string[]) {
  if (element.id === 'tools') plan.tools = OPTIONAL.filter(tool => values.includes(name(tool)));
  if (element.id === 'extras') Object.assign(plan, { ssh: values.includes(t('ssh')), font: values.includes(t('nerd')) });
  if (element.id === 'keys') backupPlan.keys = values.length > 0;
  if (element.id === 'source') backupPlan.selected = values;
  if ($('#alert')) $('#alert')!.textContent = '';
  const target = view === 'create' ? $(`[data-action="page:${page}"]`) : null;
  if (!target) return;
  target.dataset.note = pageNote(page);
  target.update();
}

document.addEventListener('change', event => {
  const element = event.target as CurioElement;
  const { detail } = event as CustomEvent<{ value?: string; values?: string[]; tags?: string[] }>;
  if (element.matches('.picks input')) pick(event.target as HTMLInputElement);
  else if (element.matches('[data-switch]')) answerSwitch(event.target as HTMLInputElement);
  else if (element.matches('.use input')) answerUse((event.target as HTMLInputElement).value);
  else if (element.matches('curio-segment')) choose(element);
  else if (element.matches('curio-choice')) select(element, detail.values ?? []);
  else if (element.matches('curio-tags')) {
    backupPlan.exclude = detail.tags ?? [];
    $('summary .count')!.textContent = num(backupPlan.exclude.length);
  } else if (element.matches('curio-tabs')) {
    const next: BackupPage = detail.value === t('saveTab') ? 'save' : detail.value === t('wholeTab') ? 'whole' : 'restore';
    if (next === backupPage || (backupPage === 'preview' && next === 'restore')) return;
    form.encrypt = form.again = form.decrypt = '';
    backupPage = next;
    render();
    $('curio-tabs')?.$('[aria-selected=true]').focus({ preventScroll: true });
  }
});

window.addEventListener('languagechange', () => {
  if (language !== 'system') return;
  frame();
  render();
});
window.addEventListener('focus', () => void revisit());
// 背景匯入完成時沒有通知
setInterval(() => data.environments.some(env => env.importing) && void revisit(), 5000);
setInterval(() => {
  if (view === 'progress' && job?.state === 'working') $('#elapsed')!.textContent = elapsed(job);
  tick();
}, 1000);

frame();
render();
await watch();
about = await api.about();
job = await api.job();
if (job) {
  lines = await api.readLog(job.log).catch(() => []);
  void go('progress');
} else {
  home();
}
