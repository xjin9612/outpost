import { en } from './locales/en.js';
import { zhTW, type Key } from './locales/zh-TW.js';

export type { Key };

/** 每種語言用自己的寫法，不隨介面語言改變，看不懂目前介面的人才找得到自己的語言 */
export const LANGUAGES = { zh: '繁體中文', en: 'English' };
export type Language = 'system' | keyof typeof LANGUAGES;

let language: Language = 'system';

export function setLanguage(value: Language) {
  language = value;
  document.documentElement.lang = locale();
}

export function locale(): 'zh-TW' | 'en' {
  const chinese = language === 'zh' || (language === 'system' && navigator.language.startsWith('zh'));
  return chinese ? 'zh-TW' : 'en';
}

export const has = (key: string): key is Key => key in zhTW;

export function t(key: Key, data: Record<string, string> = {}): string {
  const text = (locale() === 'en' ? en : zhTW)[key];
  return text.replace(/\{(\w+)\}/g, (_, name: string) => data[name] ?? '');
}

/** 這句話在每一種語言的寫法 */
export const every = (key: Key) => [zhTW[key], en[key]];

export const num = (value: number) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(value);

/** 數值與單位以不換行空格相連，不會拆到兩行 */
export function size(bytes: number): string {
  const [value, unit] = bytes >= 1024 ** 3 ? [bytes / 1024 ** 3, 'GB'] : [bytes / 1024 ** 2, 'MB'];
  return `${num(value)}\u00a0${unit}`;
}

export const list = (items: string[]) => items.join(locale() === 'en' ? ', ' : '、');

/** 主、次、修訂號，最後一項表示正式版；認不出的標籤是 null */
export function parseVersion(tag: string): number[] | null {
  const found = /^v(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(tag);
  return found && [...found.slice(1, 4).map(Number), found[4] ? 0 : 1];
}

/** version 是否比 than 新；預覽版比同號的正式版舊，認不出時不算 */
export function newer(version: string, than: string): boolean {
  const [a, b] = [parseVersion(version), parseVersion(than)];
  if (!a || !b) return false;
  const at = a.findIndex((part, i) => part !== b[i]);
  return at >= 0 && a[at]! > b[at]!;
}

export const when = (at: number) =>
  new Intl.DateTimeFormat(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

export function ago(at: number): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(at)) / 864e5);
  return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(-days, 'day');
}

export function duration(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

/** 檔名用的日期與時間，例如 20260102-150405 */
export function stamp(): string {
  const now = new Date();
  const parts = [now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()].map(v => String(v).padStart(2, '0'));
  return `${now.getFullYear()}${parts[0]}${parts[1]}-${parts.slice(2).join('')}`;
}

window.t = (key, data) => (has(key) ? t(key, data) : key);
window.num = num;
