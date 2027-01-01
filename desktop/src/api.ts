/** 後端命令的型別，與 src-tauri/src 的結構一致 */
export interface Plan {
  account: string;
  location: string;
  tools: string[];
  archive: string;
  ssh: boolean;
  gitName: string;
  gitEmail: string;
  font: boolean;
  /** 更新時使用者確認過的版本 */
  version: string;
}

export interface Environment {
  name: string;
  /** WSL 的識別碼；刪掉再建立同名的環境時不同 */
  guid: string;
  /** 虛擬硬碟所在的資料夾 */
  folder: string;
  running: boolean;
  /** WSL 1 沒有虛擬硬碟，是 null */
  size: number | null;
  version: string | null;
  lastBackup: number | null;
  partial: { kind: JobKind; step: string; plan: Plan; log: string; restored: boolean } | null;
  /** Windows 正在背景匯入，完成前不能繼續或刪除 */
  importing: boolean;
}

export interface Overview {
  wsl: 'ok' | 'old' | 'missing';
  names: string[];
  environments: Environment[];
}

/** move 是從搬移檔建立 */
export type JobKind = 'create' | 'move' | 'update' | 'tool';
export type JobState = 'working' | 'done' | 'failed' | 'stopped';

export interface Job {
  kind: JobKind;
  name: string;
  steps: string[];
  index: number;
  state: JobState;
  started: number;
  finished: number | null;
  error: string | null;
  warnings: string[];
  /** 執行過但沒有安裝的步驟，完成檢查之後才有內容 */
  skipped: string[];
  /** WSL 已經建立，停止後會保留 */
  created: boolean;
  log: string;
}

/** Ubuntu 的下載進度，或匯出檔目前的大小；查不到檔案大小時 total 是 null */
export interface Download {
  bytes: number;
  total: number | null;
}

export interface Status {
  version: string | null;
  /** versions 是工具名稱與實際安裝的版本，查不到版本時清單是空的 */
  steps: Record<string, { state: 'complete' | 'missing' | 'skipped'; selected: boolean; versions: [string, string[]][] }>;
  backup: { include: string[]; exclude: string[] };
}

export interface Changes {
  /** 還原時用來確認變更和預覽時相同 */
  id: string;
  new: string[];
  replace: string[];
  skip: string[];
}

export interface Restored {
  new: number;
  replace: number;
  skip: number;
  /** 被取代的原檔所在的目錄 */
  kept: string | null;
}

export type DockerKind = 'untagged' | 'cache' | 'image' | 'volume';

export interface DockerItem {
  key: string;
  kind: DockerKind;
  name: string;
  /** 例如 2026-01-02；沒有時是空字串 */
  created: string;
  size: number;
}

export interface DockerUsage {
  server?: string;
  /** 無法使用 Docker 的原因 */
  reason?: 'missing' | 'offline';
  detail?: string;
  items: DockerItem[];
}

export interface Cleaned {
  removed: number;
  failed: number;
  freed: number;
}

export interface LogEntry {
  id: string;
  kind: string;
  name: string;
  at: number;
  state: JobState;
}

export interface WslSetup {
  /** Windows 可以使用的實體記憶體（GB），不含硬體保留的部分 */
  memory: number;
  processors: number;
  /** Windows 的組建編號 */
  windows: number;
  /** 有沒有安裝 WSL，包括 Windows 內建的舊版 */
  installed: boolean;
  /** 沒有安裝或讀不到版本時是 null */
  wsl: [number, number, number] | null;
  /** 現有的 .wslconfig；沒有檔案時是 null */
  existing: string | null;
  /** 建議的存檔位置，不會是現有的檔案 */
  target: string;
}

export interface Fault {
  code: string;
  detail: string;
}

const call = <T>(command: string, args?: Record<string, unknown>) => window.__TAURI_INTERNALS__.invoke<T>(command, args);

export const api = {
  overview: () => call<Overview>('overview'),
  latest: () => call<string | null>('latest'),
  /** 已經附上安裝程式的桌面版版本 */
  installer: () => call<string | null>('installer'),
  checkLocation: (path: string) => call<boolean>('check_location', { path }),
  start: (request: { kind: JobKind; name: string; plan: Partial<Plan>; password: string; archivePassword?: string }) =>
    call<void>('start', { request }),
  /** account 是空字串時沿用原本的帳號 */
  resume: (name: string, password: string, archivePassword: string, account: string) => call<void>('resume', { name, password, archivePassword, account }),
  retry: () => call<void>('retry'),
  stop: () => call<void>('stop'),
  job: () => call<Job | null>('job'),
  details: (name: string) => call<Status>('details', { name }),
  checkUpdate: (name: string) => call<{ current: string | null; latest: string; steps: string[] }>('check_update', { name }),
  /** 回傳略過的項目 */
  backup: (name: string, target: string, options: string[], password: string) => call<string[]>('backup', { name, target, options, password }),
  /** 把整個環境匯出成一個沒有加密的檔案，會先停止它 */
  exportAll: (name: string, guid: string, target: string) => call<void>('export_all', { name, guid, target }),
  preview: (name: string, source: string, password: string) => call<Changes>('preview', { name, source, password }),
  restore: (name: string, source: string, password: string, plan: string) => call<Restored>('restore', { name, source, password, plan }),
  disk: (name: string) => call<{ size: number; used: number; sparse: boolean }>('disk', { name }),
  compact: (name: string, sparse: boolean) => call<void>('compact', { name, sparse }),
  /** 存好的 Ubuntu 映像檔；complete 是 false 表示只下載了一部分 */
  savedImage: () => call<{ size: number; complete: boolean }>('saved_image'),
  clearImage: () => call<void>('clear_image'),
  /** 刪除整個 WSL，無法復原。回傳沒有刪掉的檔案 */
  delete: (name: string, guid: string) => call<string | null>('delete', { name, guid }),
  dockerList: (name: string) => call<DockerUsage>('docker_list', { name }),
  dockerClean: (name: string, keys: string[]) => call<Cleaned>('docker_clean', { name, keys }),
  wslSetup: () => call<WslSetup>('wsl_setup'),
  /** 檔案已經存在時失敗，不覆蓋 */
  saveConfig: (path: string, text: string) => call<void>('save_config', { path, text }),
  listLogs: () => call<LogEntry[]>('list_logs'),
  readLog: (id: string) => call<string[]>('read_log', { id }),
  about: () => call<{ version: string; web: boolean }>('about'),
  /** 開啟某個版本的下載頁；null 是專案網頁 */
  openWeb: (version: string | null) => call<void>('open_web', { version }),
  openLogs: () => call<void>('open_logs'),
  terminal: (name: string) => call<void>('terminal', { name }),
  pick: (what: 'file' | 'folder' | 'save', initial = '') => call<string | null>('pick', { what, default: initial }),
  backupFolder: () => call<string>('backup_folder'),
  notify: (title: string, body: string) => call<void>('notify', { title, body }),
  quit: () => call<void>('quit'),
};

export function listen<T>(event: string, handler: (payload: T) => void): Promise<number> {
  const { transformCallback } = window.__TAURI_INTERNALS__;
  return call('plugin:event|listen', { event, target: { kind: 'Any' }, handler: transformCallback(e => handler(e.payload)) });
}
