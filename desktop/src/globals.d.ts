/** curiobox 的元件是一般的 script，載入後放在 window 上 */
interface CurioElement extends HTMLElement {
  $<T extends HTMLElement = HTMLElement>(selector: string): T;
  update(): void;
  value: string;
  at: number;
}

interface CurioLogs extends CurioElement {
  add(level: string, line: string): void;
  follow(): void;
}

interface CurioTerminal extends CurioElement {
  write(line: string): void;
}

declare const Curio: {
  esc(value: unknown): string;
  icon(path: string): string;
};

interface Window {
  /** 元件用來取得文字與數字格式 */
  t: (key: string, data?: Record<string, string>) => string;
  num: (value: number) => string;
  __TAURI_INTERNALS__: {
    invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
    transformCallback(callback: (event: { payload: never }) => void): number;
  };
}
