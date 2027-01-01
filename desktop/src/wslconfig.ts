import type { WslSetup } from './api.js';
import { every, num, t } from './i18n.js';

export const USES = ['light', 'ide', 'heavy'] as const;
export type Use = (typeof USES)[number];
export const SWITCHES = ['keep', 'mirrored', 'lowest'] as const;
export type Switch = (typeof SWITCHES)[number];
export type Answers = { use: Use } & Record<Switch, boolean>;

/** 由這一頁決定的設定。comment 是寫在它上方的說明 */
const MANAGED = {
  memory: { section: 'wsl2', name: 'memory', comment: 'configMemory' },
  processors: { section: 'wsl2', name: 'processors', comment: 'configProcessors' },
  mirrored: { section: 'wsl2', name: 'networkingMode', comment: 'configMirrored' },
  keep: { section: 'general', name: 'instanceIdleTimeout', comment: 'configKeep' },
  lowest: { section: 'experimental', name: 'autoMemoryReclaim', comment: 'configLowest' },
} as const;
type Managed = keyof typeof MANAGED;
const IDS = Object.keys(MANAGED) as Managed[];
/** 各個開關打開時寫入的值 */
const VALUES: Record<Switch, string> = { keep: '-1', mirrored: 'mirrored', lowest: 'gradual' };
/** 留給 Windows 的記憶體（GB） */
const RESERVE: Record<Use, number> = { light: 8, ide: 12, heavy: 16 };
/** WSL 最多使用的比例 */
const SHARE = 0.75;
/** 留給 Windows 的邏輯處理器；處理器更少的電腦不限制 */
const SPARE = 2;
const ENOUGH = 4;
/** `[general] instanceIdleTimeout` 從這一版開始支援 */
const KEEP_FROM = [2, 5, 4];
/** Windows 11 22H2 */
const MIRRORED_FROM = 22621;
/** WSL 也接受這些設定寫在 [experimental]，和寫在 [wsl2] 是同一項 */
const MOVED = ['networkingmode', 'firewall', 'dnstunneling', 'autoproxy'];

/** 檔案裡的一行；用反斜線接續的設定，連同後面幾行算同一項 */
interface Entry {
  /** other 是 WSL 看不懂而略過的內容 */
  kind: 'section' | 'comment' | 'setting' | 'other' | 'blank';
  text: string;
  /** 所在區段與名稱，小寫，例如 wsl2.memory */
  id: string;
  name: string;
  value: string;
  /** 同一行後面的註釋 */
  tail: string;
  /** 這一頁決定的內容，其他是使用者原有的 */
  own: boolean;
}

export interface Line {
  kind: 'section' | 'comment' | 'setting' | 'kept' | 'blank';
  text: string;
}

export type Risk = 'firewall' | 'autoMemoryReclaim' | 'sparseVhd';

export interface Change {
  name: string;
  /** 原本沒有這項設定時是 null */
  from: string | null;
  /** 改用預設值時是 null */
  to: string | null;
}

/** 結果相同的用法合併成一個選擇 */
export interface Choice {
  uses: Use[];
  /** WSL 的記憶體上限（GB） */
  limit: number;
  /** 留給 Windows 的邏輯處理器；這一頁沒有限制時是 0 */
  spare: number;
}

export interface Built {
  /** 沒有任何內容時是空字串 */
  text: string;
  lines: Line[];
  risks: { name: Risk; text: string }[];
  changes: Change[];
  /** 建議與原有的設定數量 */
  suggested: number;
  kept: number;
  /** 和現有的檔案完全相同，包括註釋 */
  same: boolean;
}

const lower = (text: string) => text.toLowerCase();
const identify = (section: string, name: string) =>
  `${lower(section) === 'experimental' && MOVED.includes(lower(name)) ? 'wsl2' : lower(section)}.${lower(name)}`;
const idOf = (id: Managed) => identify(MANAGED[id].section, MANAGED[id].name);

const ESCAPES: Record<string, string> = { '\\': '\\', '"': '"', b: '\b', n: '\n', t: '\t', '\n': '' };

/** 從 at 開始讀等號後面的值，規則和 WSL 的 configfile.cpp 相同。end 是這一項結束的位置，語法錯誤時 value 是 null */
function readValue(text: string, at: number): { value: string | null; end: number; tail: string } {
  const lineEnd = (from: number) => (text.indexOf('\n', from) + 1 || text.length + 1) - 1;
  let value = '';
  let length = 0;
  let quoted = false;
  for (; at < text.length && text[at] !== '\n'; at++) {
    const char = text[at]!;
    if (char === '#' && !quoted) return { value: value.slice(0, length), end: lineEnd(at), tail: text.slice(at, lineEnd(at)) };
    if (char === '\\') {
      const escaped = ESCAPES[text[++at] ?? ''];
      if (escaped === undefined) return { value: null, end: lineEnd(at), tail: '' };
      value += escaped;
    } else if (char === '"') quoted = !quoted;
    else value += char;
    if (char !== ' ' && char !== '\t') length = value.length;
  }
  return { value: quoted ? null : value.slice(0, length), end: at, tail: '' };
}

function parse(text: string): Entry[] {
  const entries: Entry[] = [];
  let section = '';
  for (let at = 0; at <= text.length;) {
    const end = (text.indexOf('\n', at) + 1 || text.length + 1) - 1;
    const line = text.slice(at, end);
    const entry: Entry = { kind: 'other', text: line, id: '', name: '', value: '', tail: '', own: false };
    const head = /^[ \t]*\[([a-z][a-z0-9]*)(\][ \t]*(?:#[^]*)?$)?/i.exec(line);
    const pair = /^[ \t]*([a-z][a-z0-9]*)[ \t]*=[ \t]*/i.exec(line);
    let next = end;
    if (/^[ \t]*$/.test(line)) entry.kind = 'blank';
    else if (/^[ \t]*#/.test(line)) entry.kind = 'comment';
    else if (head) {
      if (head[2] === undefined) {
        // 標題有語法錯誤時，WSL 換掉目前區段的名稱，長度不變，後面的設定大多不再有效
        section = head[1]!.slice(0, section.length).padEnd(section.length, '\0');
      } else {
        section = head[1]!;
        entry.kind = 'section';
        entry.name = lower(section);
      }
    } else if (pair) {
      const read = readValue(text, at + pair[0].length);
      next = read.end;
      entry.text = text.slice(at, next);
      if (read.value !== null) Object.assign(entry, { kind: 'setting', id: identify(section, pair[1]!), name: pair[1], value: read.value, tail: read.tail });
    }
    entries.push(entry);
    at = next + 1;
  }
  return entries;
}

/** WSL 遇到重複的設定時，只採用第一個 */
const find = (entries: Entry[], id: string) => entries.find(entry => entry.kind === 'setting' && entry.id === id);

const UNITS: Record<string, number> = { '': 1, B: 1, K: 2 ** 10, M: 2 ** 20, G: 2 ** 30, T: 2 ** 40 };

function bytes(value: string): number | null {
  const [, amount, unit = ''] = /^[ \t\n]*\+?(\d+)(B|[KMGT]B?)?$/.exec(value) ?? [];
  return amount === undefined ? null : Number(amount) * UNITS[unit.charAt(0)]!;
}

/** 和 WSL 相同：0 開頭是八進位，0x 開頭是十六進位 */
function integer(value: string): number | null {
  const [, sign, hex, octal, decimal] = /^[ \t\n]*([+-]?)(?:0x([\da-f]+)|(0[0-7]*)|([1-9]\d*))$/i.exec(value) ?? [];
  const digits = hex ?? octal ?? decimal;
  const number = digits === undefined ? NaN : (sign === '-' ? -1 : 1) * parseInt(digits, hex ? 16 : octal ? 8 : 10);
  return number >= -(2 ** 31) && number < 2 ** 31 ? number : null;
}

/** 換成可以比較的寫法。WSL 看不懂的值保留原文，才不會當成和正確的值相同 */
function normal(id: string, value: string): string {
  const read = id === idOf('memory') ? bytes(value) : id === idOf('processors') || id === idOf('keep') ? integer(value) : null;
  if (read !== null) return String(read);
  return id === idOf('mirrored') || id === idOf('lowest') ? lower(value) : value;
}

const holds = (entry: Entry | undefined, value: string) => entry !== undefined && normal(entry.id, entry.value) === normal(entry.id, value);

/** 這台電腦能不能使用各個選項。還沒安裝 WSL 時不限制，新裝的一定是新版；已經安裝但讀不到版本時，當作不支援 */
export function supports({ wsl, installed, windows }: WslSetup): Record<Switch, boolean> {
  const at = wsl?.findIndex((part, i) => part !== KEEP_FROM[i]) ?? -1;
  const recent = wsl ? at < 0 || wsl[at]! > KEEP_FROM[at]! : !installed;
  return { keep: recent, mirrored: windows >= MIRRORED_FROM, lowest: true };
}

/** 建議的記憶體上限（GB）。不超過一半時是 null，沿用 WSL 的預設值 */
export function suggestMemory(total: number, use: Use): number | null {
  const value = Math.floor(Math.min(total - RESERVE[use], total * SHARE));
  return value > total / 2 ? value : null;
}

const suggestProcessors = (total: number, use: Use) => (use === 'heavy' && total > ENOUGH ? total - SPARE : null);

/** 各項設定要改成的值；null 是移除，沒有列出的不動 */
function decide(setup: WslSetup, answers: Answers, entries: Entry[]): Partial<Record<Managed, string | null>> {
  const memory = suggestMemory(setup.memory, answers.use);
  const plan: Partial<Record<Managed, string | null>> = { memory: memory === null ? null : `${memory}GB` };
  const processors = suggestProcessors(setup.processors, answers.use);
  const current = find(entries, idOf('processors'));
  const count = current ? integer(current.value) ?? 0 : 0;
  if (processors !== null) {
    // 原本就給得更少時不調高
    if (count <= 0 || count >= processors) plan.processors = String(processors);
  } else if (count === suggestProcessors(setup.processors, 'heavy')) plan.processors = null;
  const able = supports(setup);
  for (const id of SWITCHES) {
    if (!able[id]) continue;
    if (answers[id]) plan[id] = VALUES[id];
    // 其他值是使用者自己選的，關掉選項時保留
    else if (holds(find(entries, idOf(id)), VALUES[id])) plan[id] = null;
  }
  return plan;
}

/** 從現有的檔案推回答案。存檔後再打開，建議不會改變 */
export function answersFrom(setup: WslSetup): Answers {
  const entries = parse(clean(setup.existing ?? ''));
  const on = (id: Switch) => holds(find(entries, idOf(id)), VALUES[id]);
  const answers = (use: Use): Answers => ({ use, keep: on('keep'), mirrored: on('mirrored'), lowest: on('lowest') });
  if (!setup.existing?.trim()) return { ...answers('ide'), keep: setup.existing === null && supports(setup).keep };
  // 多種用法的建議都和現有的相同，或都不同時，選中間的
  const fits = (use: Use) => {
    const plan = decide(setup, answers(use), entries);
    return (['memory', 'processors'] as const).every(id => {
      const entry = find(entries, idOf(id));
      return plan[id] === undefined || (plan[id] === null ? !entry : holds(entry, plan[id]));
    });
  };
  return answers((['ide', 'light', 'heavy'] as const).find(fits) ?? 'ide');
}

function describe(id: Managed, value: string, setup: WslSetup): string {
  const total = id === 'processors' ? setup.processors : setup.memory;
  return `# ${t(MANAGED[id].comment, { total: num(total), rest: num(total - parseInt(value, 10)) })}`;
}

/** 是不是這一頁寫的說明，不論當時的語言與數字 */
function described(id: Managed, entry: Entry | undefined): boolean {
  return entry?.kind === 'comment' && every(MANAGED[id].comment).some(text => {
    const pattern = text.split(/\{\w+\}/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\d.,]+');
    return new RegExp(`^# ${pattern}$`).test(entry.text.trim());
  });
}

const made = (kind: Entry['kind'], text: string, more: Partial<Entry> = {}): Entry =>
  ({ kind, text, id: '', name: '', value: '', tail: '', own: true, ...more });

/** 移除這一頁決定的值；移除之後，後面重複的設定會開始生效 */
function remove(entries: Entry[], id: Managed, value: string | null) {
  for (let entry; (entry = find(entries, idOf(id))) && (value === null || holds(entry, value));) {
    const at = entries.indexOf(entry);
    const above = described(id, entries[at - 1]) ? 1 : 0;
    entries.splice(at - above, 1 + above, ...(entry.tail ? [made('comment', entry.tail, { own: false })] : []));
    if (entry.tail) continue;
    let from = at - above;
    while (entries[from - 1]?.kind === 'blank') from--;
    // 區段裡已經沒有內容時，標題也移除
    const next = entries.findIndex((entry, i) => i >= from && entry.kind !== 'blank');
    const title = entries[from - 1];
    if (title?.kind === 'section' && !title.text.includes('#') && (next < 0 || entries[next]!.kind === 'section')) {
      let start = from - 1;
      // 後面沒有別的區段時，也移除前面的空白行，只留檔案結尾的換行
      if (next < 0) while (entries[start - 1]?.kind === 'blank') start--;
      const end = next >= 0 ? next : entries.length - (entries.at(-1)!.kind === 'blank' ? 1 : 0);
      entries.splice(start, end - start);
    }
  }
}

function put(entries: Entry[], id: Managed, value: string, setup: WslSetup) {
  const comment = made('comment', describe(id, value, setup));
  const { section, name } = MANAGED[id];
  const entry = find(entries, idOf(id));
  if (entry) {
    const at = entries.indexOf(entry);
    if (described(id, entries[at - 1])) entries[at - 1] = comment;
    else if (!holds(entry, value)) entries.splice(at, 0, comment);
    if (!holds(entry, value)) Object.assign(entry, { value, text: `${entry.name}=${value}${entry.tail && ` ${entry.tail}`}` });
    entry.own = true;
    return;
  }
  const lines = [comment, made('setting', `${name}=${value}`, { id: idOf(id), name, value })];
  let at = entries.findIndex(e => e.kind === 'section' && e.name === section);
  if (at < 0) {
    const ending = entries.at(-1)?.kind === 'blank' ? [made('blank', '')] : [];
    while (entries.at(-1)?.kind === 'blank') entries.pop();
    if (entries.length) entries.push(made('blank', ''));
    entries.push(made('section', `[${section}]`, { name: section }), ...lines, ...ending);
    return;
  }
  const next = entries.findIndex((e, i) => i > at && e.kind === 'section');
  let end = next < 0 ? entries.length : next;
  while (entries[end - 1]!.kind === 'blank') end--;
  // 標題之後先放這一頁決定的，再放原有的
  for (at++; at < end && entries[at]!.own; at++);
  entries.splice(at, 0, ...lines);
}

function compare(before: Entry[], after: Entry[]): Change[] {
  const ids = new Set([...before, ...after].filter(entry => entry.kind === 'setting').map(entry => entry.id));
  return [...ids].flatMap(id => {
    const [from, to] = [find(before, id), find(after, id)];
    return from && holds(to, from.value) ? [] : [{ name: (to ?? from)!.name, from: from?.value ?? null, to: to?.value ?? null }];
  });
}

function findRisks(entries: Entry[]): Built['risks'] {
  const risky = (section: string, name: Risk, values: string[]) => {
    const entry = find(entries, identify(section, name));
    return entry && values.includes(lower(entry.value)) ? [{ name, text: `${entry.name}=${entry.value}` }] : [];
  };
  // 使用鏡像網路時，WSL 不管這項設定，一律啟用防火牆
  const firewall = holds(find(entries, idOf('mirrored')), VALUES.mirrored) ? [] : risky('wsl2', 'firewall', ['false', '0']);
  return [...firewall, ...risky('experimental', 'autoMemoryReclaim', ['disabled']), ...risky('experimental', 'sparseVhd', ['true', '1'])];
}

/** 檔案以反斜線結尾時那一行無效，補上空白才不會因為後面多了換行而生效 */
const clean = (text: string) => text.replace(/\r\n/g, '\n').replace(/\\$/, '\\ ');

/** 依電腦、答案與現有檔案，產生完整的檔案內容。現有檔案只改這一頁決定的設定，其他一字不動 */
export function build(setup: WslSetup, answers: Answers): Built {
  const existing = clean(setup.existing ?? '');
  const before = parse(existing);
  const after = parse(existing);
  const plan = decide(setup, answers, before);
  for (const id of IDS) {
    const value = plan[id];
    if (value === null) remove(after, id, id === 'memory' ? null : id === 'processors' ? String(suggestProcessors(setup.processors, 'heavy')) : VALUES[id]);
    else if (value !== undefined) put(after, id, value, setup);
  }
  const joined = after.map(entry => entry.text).join('\n');
  const text = joined.trim() && joined;
  while (after.at(-1)?.kind === 'blank') after.pop();
  const lines = after.map(({ kind, text, own }): Line =>
    ({ kind: kind === 'section' || kind === 'blank' || (own && (kind === 'comment' || kind === 'setting')) ? kind : 'kept', text }));
  const settings = after.filter(entry => entry.kind === 'setting');
  const suggested = settings.filter(entry => entry.own).length;
  const result = parse(text);
  return {
    text, lines, risks: findRisks(result), changes: compare(before, result), suggested, kept: settings.length - suggested,
    same: setup.existing !== null && text === existing,
  };
}

export function choices(setup: WslSetup, answers: Answers): Choice[] {
  const entries = parse(clean(setup.existing ?? ''));
  const found = new Map<string, Choice>();
  for (const use of USES) {
    const { text } = build(setup, { ...answers, use });
    const same = found.get(text);
    if (same) {
      same.uses.push(use);
      continue;
    }
    const { processors } = decide(setup, { ...answers, use }, entries);
    found.set(text, { uses: [use], limit: suggestMemory(setup.memory, use) ?? setup.memory / 2, spare: processors ? SPARE : 0 });
  }
  return [...found.values()];
}
