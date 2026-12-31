// 把靜態檔案複製到 dist，再編譯 TypeScript。元件與介面程式都由瀏覽器直接載入，不打包
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = name => fileURLToPath(new URL(name, import.meta.url));
rmSync(path('dist'), { recursive: true, force: true });
cpSync(path('static'), path('dist'), { recursive: true });
execFileSync(process.execPath, [path('node_modules/typescript/bin/tsc'), '-p', path('.')], { stdio: 'inherit' });
