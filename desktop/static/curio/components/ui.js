// 一般元件的共用底層：設計變數、按鈕與焦點樣式、屬性讀取、浮層定位
(() => {
  const { Effect, define, calm } = Curio;
  // 讓光的位置與強度可以做過渡；註冊一次，所有元件共用
  for (const [name, syntax, initialValue, inherits] of [['--lx', '<length>', '0px', false], ['--ly', '<length>', '0px', false], ['--la', '<number>', '0', false]]) try { CSS.registerProperty({ name, syntax, inherits, initialValue }); } catch {}
  // 款式共用的動態變數，會往下繼承：--at 是開關、滑桿、進度走到哪（0～1），--vx 是拖動的快慢與方向（-1～1），--ov 是拉過頭多少（-1～1）
  for (const name of ['--at', '--vx', '--ov']) try { CSS.registerProperty({ name, syntax: '<number>', inherits: true, initialValue: '0' }); } catch {}
  const BASE = `
:host{display:block;box-sizing:border-box;width:100%;max-width:var(--w,340px);text-align:start;font:16px/1.5 system-ui,-apple-system,"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif;font-variant-numeric:tabular-nums;color:var(--ink);color-scheme:var(--curio-scheme,dark);text-emphasis-color:light-dark(#000,#fff);transition:text-emphasis-color 1ms;
/* 每個顏色都有深淺兩種，頁面寫 --curio-scheme:light 就整套換；--tint 是疊在面上的提亮或壓暗，--well 是凹下去的地方，--tip 是浮在上面的小面板 */
--tint:light-dark(rgb(18 28 56/.7),#fff);--well:light-dark(rgb(18 28 56/.34),#000);--tip:light-dark(rgb(255 255 255/.97),rgb(26 28 36/.96));--bright:linear-gradient(180deg,light-dark(#3c4763,#fff),light-dark(#1c2438,#d3d9e6));--ok:light-dark(#0d7a42,#7fe3a8);--warn:light-dark(#8a5700,#ffcf6b);--info:light-dark(#1d5fc7,#9cc4ff);
--ink:var(--curio-ink,light-dark(#161c2e,#f3f7fd));--on:var(--curio-on-accent,light-dark(#fff,#0b0d12));--ac:var(--curio-accent,light-dark(#202a44,#eceff5));--mu:var(--curio-muted,light-dark(#4b566c,#ccd2dc));--bad:var(--curio-danger,light-dark(#b3261e,#ffa69e));
--sf:var(--curio-surface,light-dark(rgb(18 28 56/.05),rgb(255 255 255/.09)));--sf2:var(--curio-surface-2,light-dark(rgb(18 28 56/.1),rgb(255 255 255/.15)));--ln:var(--curio-line,light-dark(rgb(18 28 56/.14),rgb(255 255 255/.16)));--ed:var(--curio-edge,light-dark(rgb(18 28 56/.44),rgb(255 255 255/.5)));
--pane:var(--curio-pane,light-dark(rgb(255 255 255/.66),rgb(20 21 26/.56)));--deep:var(--curio-field,light-dark(rgb(18 28 56/.05),rgb(7 8 11/.62)));--blur:var(--curio-blur,blur(26px) saturate(175%));--ez:cubic-bezier(.2,.8,.2,1);--bounce:cubic-bezier(.3,1.5,.5,1);
--rim:inset 0 1px 0 light-dark(rgb(255 255 255/.9),rgb(255 255 255/.42)),inset 1px 0 0 light-dark(rgb(255 255 255/.4),rgb(255 255 255/.12)),inset 0 -1px 0 light-dark(rgb(18 28 56/.04),rgb(255 255 255/.07));
/* 陰影疊層：貼近的一層緊而深，往外位移與模糊加倍、逐層變淡，看起來才像真的浮起來 */
--sh1:light-dark(rgb(18 28 56/.12),rgb(0 0 0/.34));--sh2:light-dark(rgb(18 28 56/.07),rgb(0 0 0/.22));--sh3:light-dark(rgb(18 28 56/.08),rgb(0 0 0/.25));--sh4:light-dark(rgb(18 28 56/.12),rgb(0 0 0/.36));--sh5:light-dark(rgb(18 28 56/.18),rgb(0 0 0/.5));--lift:0 1px 2px var(--sh1),0 3px 6px var(--sh2),0 8px 18px var(--sh3);--drop:0 1px 2px var(--sh1),0 4px 8px var(--sh2),0 12px 24px -2px var(--sh3),0 28px 56px -8px var(--sh4);--float:0 2px 4px var(--sh1),0 8px 16px var(--sh3),0 24px 48px -4px var(--sh4),0 52px 96px -12px var(--sh5);
/* 瀏海、圓角與底部手勢區佔掉多少；頁面的 viewport 要寫 viewport-fit=cover 才不是 0 */
--safe-t:env(safe-area-inset-top,0px);--safe-r:env(safe-area-inset-right,0px);--safe-b:env(safe-area-inset-bottom,0px);--safe-l:env(safe-area-inset-left,0px)}
*,*::before,*::after{box-sizing:border-box;font-variant-numeric:tabular-nums!important}button,input,textarea,select{font:inherit;color:inherit;margin:0}button{cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none}:host{-webkit-tap-highlight-color:transparent}p,ul,ol,h3{margin:0;padding:0}h2,h3,h4,b,strong,summary,legend{text-wrap-style:balance}p{text-wrap-style:pretty}ul,ol{list-style:none}[hidden]{display:none!important}
/* 捲軸細細一條、圓頭、沒有箭頭；頁面設過的顏色不往裡帶，否則這裡的樣式會失效 */
@supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 34%,transparent) transparent}}::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-button{display:none}::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:none}::-webkit-scrollbar-thumb{min-height:36px;border:3px solid transparent;border-radius:5px;background:color-mix(in srgb,currentColor 32%,transparent) content-box}::-webkit-scrollbar-thumb:hover{border-width:2px;background-color:color-mix(in srgb,currentColor 60%,transparent)}@supports selector(::-webkit-scrollbar){*{scrollbar-color:auto}}
:where(:focus-visible){outline:2px solid var(--ac);outline-offset:3px}small{font-size:14px;color:var(--mu)}::placeholder{color:var(--mu);opacity:1}::selection{background:var(--ac);color:var(--on)}svg.i{width:20px;height:20px;overflow:visible;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
/* 游標靠近時，面板邊緣亮起一段光譜；顏色只出現在這裡和狀態色 */
:host{position:relative}:host::before{content:"";--lx:inherit;--ly:inherit;position:absolute;inset:0;z-index:3;padding:1.5px;border-radius:var(--curio-radius,28px);background:radial-gradient(210px circle at var(--lx,0px) var(--ly,0px),light-dark(#5b8cf0,#fff),light-dark(#4f9be0,#a8d4ff) 22%,light-dark(#8a6be8,#b9a4ff) 42%,light-dark(#e26aa8,#ff9fd0) 60%,light-dark(#e09a4a,#ffc98f) 76%,transparent);-webkit-mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);opacity:0;transition:opacity .45s;pointer-events:none}:host(:hover)::before,:host(:focus-within)::before{opacity:1}:host([plain])::before{display:none}:host(.pane)::before{inset:-1px}
/* 面板：模糊背景、頂邊高光，再加一層跟著游標走的光 */
.card{border:1px solid var(--ln);border-radius:28px;background:radial-gradient(260px circle at var(--lx,0px) var(--ly,0px),rgb(255 255 255/calc(var(--la)*.2)),transparent 70%),linear-gradient(155deg,rgb(255 255 255/.17),rgb(255 255 255/.03) 42%,rgb(255 255 255/.07)),var(--pane);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);box-shadow:var(--rim),var(--drop);transition:--la .4s,border-color .4s}
.card:hover{border-color:color-mix(in srgb,var(--tint) 30%,transparent)}
.card:hover,.b:hover,.x:hover{--la:1}
/* 沒有自帶面板的元件，由最外層當那塊玻璃；裡面的 .card 改成淺淺的內嵌面 */
:host(.pane){padding:15px;border:1px solid var(--ln);border-radius:28px;background:radial-gradient(260px circle at var(--lx,0px) var(--ly,0px),rgb(255 255 255/calc(var(--la)*.18)),transparent 70%),linear-gradient(155deg,rgb(255 255 255/.17),rgb(255 255 255/.03) 42%,rgb(255 255 255/.07)),var(--pane);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);box-shadow:var(--rim),var(--drop);transition:--la .4s,border-color .4s,text-emphasis-color 1ms}:host(.pane:hover){--la:1;border-color:color-mix(in srgb,var(--tint) 30%,transparent)}
:host(.pane) .card{background:var(--sf);-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:inset 0 1px 0 rgb(255 255 255/.14);border-radius:12px}
/* 主按鈕像一塊亮玻璃，次按鈕是透明玻璃 */
.b{position:relative;max-width:100%;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 20px;border:1px solid light-dark(rgb(18 28 56/.7),rgb(255 255 255/.75));border-radius:12px;color:var(--on);font-weight:650;white-space:nowrap;background:radial-gradient(90px circle at var(--lx,0px) var(--ly,0px),light-dark(rgb(255 255 255/calc(var(--la)*.3)),rgb(255 255 255/calc(var(--la)*.95))),transparent 75%),linear-gradient(180deg,light-dark(rgb(255 255 255/.24),rgb(255 255 255/.72)),light-dark(rgb(255 255 255/.04),rgb(255 255 255/.18)) 52%,light-dark(rgb(255 255 255/.1),rgb(255 255 255/.34))),var(--ac);box-shadow:inset 0 1px 0 light-dark(rgb(255 255 255/.34),#fff),inset 0 -8px 14px -8px light-dark(rgb(255 255 255/.16),rgb(255 255 255/.6)),0 10px 26px -8px color-mix(in srgb,var(--ac) 55%,transparent),var(--lift);transition:--la .16s,box-shadow .16s,translate .16s var(--ez),opacity .16s,scale .16s var(--bounce)}
@media(hover:hover) and (pointer:fine){.b:hover{translate:0 -1px;box-shadow:inset 0 1px 0 light-dark(rgb(255 255 255/.34),#fff),inset 0 -8px 14px -8px light-dark(rgb(255 255 255/.2),rgb(255 255 255/.7)),0 16px 38px -8px color-mix(in srgb,var(--ac) 90%,transparent),0 2px 5px var(--sh1)}}.b:disabled{opacity:.5;cursor:default;translate:none}
.b.q{border-color:light-dark(rgb(18 28 56/.18),rgb(255 255 255/.3));color:var(--ink);background:radial-gradient(90px circle at var(--lx,0px) var(--ly,0px),light-dark(rgb(255 255 255/calc(var(--la)*.9)),rgb(255 255 255/calc(var(--la)*.35))),transparent 75%),linear-gradient(180deg,light-dark(rgb(255 255 255/.9),rgb(255 255 255/.24)),light-dark(rgb(255 255 255/.3),rgb(255 255 255/.07))),light-dark(rgb(236 240 248/.86),rgb(40 42 50/.72));box-shadow:var(--rim),var(--lift)}
.b.bad{--ac:var(--bad)}
.x{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:12px;background:radial-gradient(44px circle at var(--lx,0px) var(--ly,0px),color-mix(in srgb,var(--tint) calc(var(--la)*26%),transparent),transparent),color-mix(in srgb,var(--tint) calc(var(--la)*8%),transparent);transition:--la .16s,scale .16s var(--bounce)}.x:disabled{opacity:.35;cursor:default}
/* 按住時縮一點，放開彈回；空白鍵按住也算。只縮外觀，不影響旁邊的位置 */
:is(.b,.x):active:not(:disabled){scale:.97;transition-duration:.08s;transition-timing-function:ease-out}@media(prefers-reduced-motion:reduce){:is(.b,.x):active:not(:disabled){scale:none;filter:brightness(.86)}}
.dg{white-space:nowrap;font-variant-numeric:tabular-nums}.dg i{display:inline-block;font-style:normal;white-space:normal}.dg i:not(:last-child){margin-inline-end:.36em}.dg .sr{-webkit-user-select:none;user-select:none}.swap{display:inline-grid;flex:none}.swap>*{grid-area:1/1;transition:opacity .12s,filter .12s,scale .12s}.swap>:not(.on){opacity:0;filter:blur(4px);scale:.7;pointer-events:none}.cut{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.undos{display:flex;gap:8px;flex:0 1 auto;justify-content:flex-end;min-width:0;min-height:44px}.undos:not(:empty){min-width:min(120px,100%)}.undos .b{min-height:44px;padding:0 12px;font-size:14px}.undos .undo1{min-width:0!important;flex:0 1 auto;width:164px}.undos .undoall{flex:none}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
[popover],dialog{border:1px solid light-dark(rgb(18 28 56/.14),rgb(255 255 255/.26));--up:light-dark(rgb(250 251 255/.88),rgb(24 25 31/.8));background:linear-gradient(155deg,rgb(255 255 255/.16),rgb(255 255 255/.03) 45%),linear-gradient(var(--up),var(--up)),var(--curio-pane,transparent);color:var(--ink);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);box-shadow:var(--rim),var(--float)}
.mvr{padding:3px;border-radius:16px;max-width:calc(100vw - 16px);max-height:none}.mvr:popover-open{display:flex;flex-wrap:wrap;gap:4px}.mvr .b{padding:0 12px}
[popover]{position:fixed;inset:auto;margin:0;border-radius:20px;padding:7px;max-height:260px;overflow:auto;transform-origin:50% 0}[popover]:popover-open{animation:curio-pop .18s cubic-bezier(.23,1,.32,1)}@keyframes curio-pop{from{opacity:0;transform:translateY(calc(-8px*var(--dir,1))) scale(.96)}}
dialog{overscroll-behavior:contain}dialog::backdrop{opacity:var(--p,1);background:light-dark(rgb(40 52 88/.3),rgb(5 9 18/.45));-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px)}
@media(prefers-reduced-transparency:reduce){.card,[popover],dialog{-webkit-backdrop-filter:none;backdrop-filter:none;--pane:light-dark(#f5f7fc,#1b1c22);background-color:light-dark(#f5f7fc,#1b1c22)}}
/* 系統的「增加對比」：底色不透明、框線加深、次要文字到 7:1；頁面自己訂的半透明底色與淡色字在這裡不用 */
@media(prefers-contrast:more){:host{--mu:light-dark(#2f3951,#eef1f6);--ln:light-dark(#66718a,#7d8698);--ed:light-dark(#2c3650,#98a1b4);--pane:light-dark(#fff,#111319);--sf:light-dark(#f1f3f8,#20232b);--sf2:light-dark(#e3e7ef,#2f333d);--deep:light-dark(#f5f7fb,#0b0c10);--tip:light-dark(#fff,#16181f);--blur:none;--bad:var(--curio-danger,light-dark(#9c1c15,#ffb9b2));--ok:light-dark(#075c30,#9af0bd);--warn:light-dark(#6b4300,#ffdb8f);--info:light-dark(#12469a,#b9d5ff)}.card,:host(.pane),:host(.pane) .card,[popover],dialog{background:var(--pane);-webkit-backdrop-filter:none;backdrop-filter:none;border-color:var(--ed)}:host(.pane) .card{background:var(--sf)}.b.q{background:var(--sf2);border-color:var(--ed)}:where(:focus-visible){outline-width:3px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;transition-delay:0s!important}}
:host(:state(bad)){--ed:var(--bad)}:host([inert]:disabled){opacity:.5}
/* 唯讀：字照樣清楚，下面標一個鎖頭，跟變淡的停用分得開 */
:host([readonly]:not(:disabled)) *{-webkit-user-select:text;user-select:text}:host([readonly]:not(:disabled)) :is(button,label,[role]){cursor:default}:host([readonly]:not(:disabled)) .x:not([data-see]){opacity:.35}:host([readonly]:not(:disabled)) button[data-see]{cursor:pointer}:host([readonly]:not(:disabled)) :is([type=range],[type=checkbox],[type=radio],[type=file],[type=color]){pointer-events:none}
:host([data-idle]),:host([data-idle]) *,:host([data-idle]) *::before,:host([data-idle]) *::after{animation-play-state:paused!important;animation-delay:-1000s!important}`;
  // 光跟著游標；按下按鈕時閃一下，180 毫秒內結束。按 Enter 沒有「按住」的樣子，補一次縮放
  // 一幀只更新一次，而且只寫在被指到的那幾層；變數不往下繼承，才不會整棵重算
  const lit = '.card,.b,.x'; let mouse = null; const follow = e => { if (e.pointerType === 'touch') return; const first = !mouse; mouse = [e.composedPath(), e.clientX, e.clientY]; if (first) requestAnimationFrame(() => { const [path, x, y] = mouse; mouse = null; const hit = []; for (const n of path) { if (n instanceof ShadowRoot) continue; if (n === document.body) break; if (n.matches?.(lit) || n.localName?.startsWith('curio-')) hit.push([n, n.getBoundingClientRect()]); } for (const [n, r] of hit) { n.style.setProperty('--lx', x - r.left + 'px'); n.style.setProperty('--ly', y - r.top + 'px'); } }); };
  const press = e => { const b = e.target.closest?.('.b,.x'); if (!b || calm.matches || b.disabled) return; if (!e.detail && b.matches(':focus-visible')) b.animate({ scale: [.97, 1] }, { duration: 160, easing: 'ease-out' }); b.animate({ '--la': [2.2, 0] }, { duration: 180, easing: 'ease-out' }); };
  // 按下前先鎖住寬度：文字換成「處理中」或轉圈時，按鈕不會縮，旁邊的東西不會動
  const hold = e => { const b = e.target.closest?.('.b'); if (b) b.style.minWidth = Math.max(b.offsetWidth, parseFloat(b.style.minWidth) || 0) + 'px'; };
  // 會換字的按鈕先留好最寬那句的位置，換字時不變寬
  const steady = (b, ...texts) => { const was = b.textContent; b.style.minWidth = ''; const w = Math.max(...[was, ...texts].map(t => { b.textContent = t; return b.offsetWidth; })); b.textContent = was; b.style.minWidth = w + 'px'; };
  // 量高度的那份加 overflow:hidden，放在多欄排版裡才不會被切成好幾段、量得太高
  // 錯誤與提示共用的那一行，先照最長的那句留好高度，換字時下面的東西不動；texts 是所有可能出現的句子，內容不只是字時給一個填內容的函式。可以重複呼叫
  const rooms = new WeakMap();
  const room = (el, node, ...texts) => {
    rooms.get(node)?.(); let w = 0; const all = [...new Set((typeof texts[0] === 'function' ? texts : ['\u200b', ...texts]).filter(Boolean))];
    const tall = t => { const g = node.cloneNode(true); for (const a of ['id', 'role', 'aria-live']) g.removeAttribute(a); g.style.cssText += `;position:absolute;visibility:hidden;min-height:0;width:${w}px;overflow:hidden`; if (typeof t === 'function') t(g); else g.textContent = t; node.after(g); const h = g.offsetHeight; g.remove(); return h; };
    // 寬度變了才重量；第一次等瀏覽器排完版，畫出來之前就會補上
    if (node.localName === 'small' || node.localName === 'span') node.style.display ||= 'block'; const ro = new ResizeObserver(E => { const now = Math.round(E.at(-1).borderBoxSize[0].inlineSize); if (now === w || !now) return; w = now; node.style.minHeight = Math.max(...all.map(tall)) + 'px'; }), end = () => ro.disconnect(); rooms.set(node, end); el.ends.push(end); ro.observe(node);
  };
  // 整頁換色時從按下的按鈕擴散開來；change 裡同步改掉頁面的顏色。瀏覽器不支援或減少動態時直接換；連按時以最後一次為準
  let sheet = null, live = null;
  const reveal = (from, change) => {
    if (!document.startViewTransition || calm.matches) { change(); return; }
    if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync('::view-transition{pointer-events:none}::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}::view-transition-new(root){clip-path:circle(0)}'); }
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)), t = document.startViewTransition(change); let a; live = t;
    t.ready.then(() => { a = document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both', pseudoElement: '::view-transition-new(root)' }); }, () => {});
    t.finished.finally(() => { a?.cancel(); if (live === t) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); });
  };
  // 浮層打開時，後面那一塊跟著縮小：標籤的 recede 寫要縮哪一塊的選擇器，沒寫就不縮。回傳的函式收 0～1 的進度
  // 好幾層一起開時，同一塊只縮一次；縮的時候不影響排版，捲動位置不變
  const behind = new WeakMap();
  const recede = el => {
    let box = null; const me = {};
    const put = p => {
      const css = el.getAttribute?.('recede'); if (!css) return; if (!box) { if (p <= 0) return; try { box = document.querySelector(css); } catch { box = null; } if (!box) return; }
      const all = behind.get(box) || behind.set(box, new Map()).get(box); if (!all.size) { const r = box.getBoundingClientRect(); box.style.transformOrigin = `${innerWidth / 2 - r.left}px ${innerHeight / 2 - r.top}px`; }
      if (p > 0) all.set(me, Math.min(1, p)); else all.delete(me); const most = Math.max(0, ...all.values()); if (most > 0) box.style.scale = 1 - .03 * most; else { box.style.removeProperty('scale'); box.style.removeProperty('transform-origin'); } if (p <= 0) box = null;
    };
    el.ends.push(() => put(0)); return put;
  };
  // 畫布與程式算出來的顏色不會自己跟著深淺換：light(元件) 是不是淺色；換的時候元件的 hue() 會被呼叫，沒寫就重畫下一格
  const { light } = Curio;
  const { esc, path } = Curio;
  // 會互換的圖示疊在同一格：swap([圖示, 圖示]) 產生 HTML，swap(那一格, 第幾個) 換過去；用過渡，換到一半再換會從當下的樣子接著走
  const swap = (a, i = 0) => { if (Array.isArray(a)) return `<span class="swap" aria-hidden="true">${a.map((s, k) => s.replace(/^<svg( class="([^"]*)")?/, (_, __, c = '') => `<svg class="${c}${k === i ? ' on' : ''}"`)).join('')}</span>`; [...a.children].forEach((e, k) => e.classList.toggle('on', k === i)); };
  const icon = d => { const [x, y] = Curio.nudge(d); return `<svg class="i" viewBox="${0 - x} ${0 - y} 24 24" aria-hidden="true"><path d="${path(d)}"/></svg>`; };
  // 最後一次操作是不是鍵盤；鍵盤觸發的開關不播過程
  let keyed = false; addEventListener('keydown', () => { keyed = true; }, true); addEventListener('pointerdown', () => { keyed = false; }, true);
  // 浮層貼著觸發元素（加 data-align="end" 就對齊右緣；加 data-fit 時上下都放不下就往畫面裡移，寧可蓋住觸發元素；加 data-beside 時左右放得下就放旁邊；加 data-above 時先放上方），下方放不下就改放上方；頁面捲動時跟著走，觸發元素離開畫面就關掉
  // 浮層從來源那一點長出來：x 是來源在畫面上的橫向位置，--dir 往下開是 1、往上開是 -1
  const grow = (panel, x, below = true) => { panel.style.transformOrigin = `${Curio.clamp(x - panel.offsetLeft, 0, panel.offsetWidth)}px ${below ? 0 : 100}%`; panel.style.setProperty('--dir', below ? 1 : -1); };
  // 外層有 CSS zoom 時，量到的是畫面上的像素，寫進樣式前要除以縮放比例
  const scale = e => { if (e.currentCSSZoom) return e.currentCSSZoom; let z = 1; for (let n = e; n; n = n.parentElement || n.getRootNode().host) z *= parseFloat(getComputedStyle(n).zoom) || 1; return z; };
  const place = (anchor, panel, width) => {
    const put = () => {
      const z = scale(panel), r = anchor.getBoundingClientRect(); if (width) panel.style.width = Math.max(r.width / z, width === true ? 0 : width) + 'px';
      const h = panel.offsetHeight * z, w = panel.offsetWidth * z, beside = panel.hasAttribute('data-beside') && (r.right + 14 + w < innerWidth ? r.right + 6 : r.left - 14 - w > 0 ? r.left - 6 - w : null); if (beside) { panel.style.left = beside / z + 'px'; panel.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) / z + 'px'; grow(panel, (beside > r.left ? r.right : r.left) / z, true); return r; } const below = panel.hasAttribute('data-above') ? r.top < h + 14 : r.bottom + 6 + h < innerHeight || r.top < h;
      panel.style.left = Math.max(8, Math.min(panel.dataset.align === 'end' ? r.right - w : r.left, innerWidth - w - 8)) / z + 'px'; const top = below ? r.bottom + 6 : r.top - h - 6; panel.style.top = (panel.hasAttribute('data-fit') ? Math.max(8, Math.min(top, innerHeight - h - 8)) : top) / z + 'px'; grow(panel, (r.left + r.width / 2) / z, below); return r;
    };
    if (panel.matches(':popover-open')) { put(); return; }
    panel.style.animation = keyed ? 'none' : ''; panel.showPopover(); put(); let raf = 0; const ac = new AbortController(), o = { signal: ac.signal, passive: true, capture: true };
    const follow = () => { raf ||= requestAnimationFrame(() => { raf = 0; if (!panel.matches(':popover-open')) return ac.abort(); const r = put(); if (r.bottom < 0 || r.top > innerHeight || !anchor.isConnected) panel.hidePopover(); }); };
    addEventListener('scroll', follow, o); addEventListener('resize', follow, o); panel.addEventListener('toggle', e => { if (e.newState !== 'closed') return; ac.abort(); const now = anchor.getRootNode().activeElement; if (keyed && anchor.isConnected && (now ? panel.contains(now) : document.activeElement === document.body)) (anchor.matches('button,input,[tabindex]') ? anchor : anchor.querySelector('[aria-haspopup],button,input'))?.focus({ preventScroll: true }); }, { signal: ac.signal });
  };
  const move = (el, frames, o) => el.animate(frames, { easing: 'cubic-bezier(.2,.75,.3,1)', ...o, duration: calm.matches ? 1 : o.duration });
  // 會跟著時間變的字都掛在同一個計時器上：fn 先跑一次，回傳還有幾毫秒會再變，不回傳就是一分鐘。分頁藏起來就停，回來馬上補一次
  const beats = new Map(); let bell = 0;
  const ring = () => { clearTimeout(bell); bell = 0; if (document.hidden || !beats.size) return; for (const [fn, at] of beats) if (at <= Date.now()) beats.set(fn, Date.now() + Curio.clamp(fn() ?? 6e4, 50, 36e5)); bell = setTimeout(ring, Math.max(20, Math.min(...beats.values()) - Date.now())); };
  document.addEventListener('visibilitychange', () => { for (const k of beats.keys()) beats.set(k, 0); ring(); });
  const beat = (el, fn) => { beats.set(fn, 0); el.ends.push(() => beats.delete(fn)); ring(); };
  // 花了多久，寫成人看的字
  const lasted = ms => { const s = Math.round(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60); return s < 1 ? '不到 1 秒' : s < 60 ? `${s} 秒` : m < 60 ? `${m} 分${s % 60 ? ` ${s % 60} 秒` : ''}` : `${h} 小時${m % 60 ? ` ${m % 60} 分` : ''}`; };
  // 等待都用同一種寫法：在等什麼，超過兩秒再加「已 N 秒」，知道還要多久就寫「還要 N 秒」。讀螢幕軟體只唸在等什麼，不會每秒重唸
  // const w = Curio.waiting(this, 節點, '正在上傳 3 張')；w.say(換一句)、w.left(毫秒)、w.stop(結束的話) 回傳花了幾毫秒
  const waiting = (el, node, what) => {
    const t0 = performance.now(); let left = null; node.innerHTML = '<span></span><span aria-hidden="true"></span>'; const [a, b] = node.children, tick = () => { const ms = performance.now() - t0; b.textContent = left !== null ? `・還要 ${lasted(Math.max(1000, left))}` : ms >= 2000 ? `・已 ${lasted(ms)}` : ''; };
    a.textContent = what; const t = setInterval(tick, 1000), end = () => clearInterval(t); el.ends.push(end);
    return { say(s) { a.textContent = s; }, left(ms) { left = ms; tick(); }, stop(text) { end(); if (text !== undefined) node.textContent = text; return performance.now() - t0; } };
  };
  // 影片與聲音播到一半沒資料：停頓超過 0.3 秒才在 box 加 wait 並寫出在等什麼，有資料就拿掉。斷線後恢復時從同一秒接著播；原本就暫停的不會自己播
  const buffering = (el, media, box, node, what) => {
    let t = 0, cut = false, at = 0, was = false; const calm = () => { clearTimeout(t); t = 0; box.classList.remove('wait'); node.textContent = ''; }, wait = () => { if (t || media.paused || media.ended) return; t = el.later(() => { box.classList.add('wait'); node.textContent = what; }, 300); };
    for (const [k, f] of [['waiting', wait], ['stalled', () => { if (media.readyState < 3) wait(); }], ['playing', calm], ['pause', calm], ['ended', calm], ['emptied', calm]]) el.listen(media, k, f);
    el.listen(media, 'error', () => { calm(); if (media.error?.code === 2) { cut = true; at = media.currentTime; was = !media.paused; } });
    el.listen(window, 'online', () => { if (!cut && !box.classList.contains('wait')) return; if (!cut) { at = media.currentTime; was = !media.paused; } cut = false; media.load(); media.addEventListener('loadedmetadata', () => { media.currentTime = at; if (was) media.play().catch(() => {}); }, { once: true }); });
  };
  // 小型 Markdown：標題、粗體、行內程式碼、連結、清單、引用、分隔線、表格、程式碼區塊；回傳一塊一塊的 [原文, HTML]
  // 斜體改成加粗，中文沒有斜體；連結只收 http、https、mailto 與站內路徑
  const inline = s => {
    const held = [], hold = h => `\u0001${held.push(h) - 1}\u0001`;
    return esc(s.replace(/\u0001/g, '').replace(/\\([!-/:-@[-`{-~])|`([^`]+)`/g, (_, x, c) => hold(x ? esc(x) : `<code>${esc(c)}</code>`)).replace(/!?\[([^\]]*)\]\(([^()\s]*)\)/g, (_, t, u) => hold(/^(https?:|mailto:|\/|#)/i.test(u) ? `<a href="${esc(u)}" ${/^http/i.test(u) ? 'target="_blank" rel="noreferrer"' : ''}>${inline(t)}</a>` : inline(t))))
      .replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])[*_](?=\S)([^*_]+?)[*_](?![*\w])/g, '$1<em>$2</em>').replace(/~~(?=\S)(.+?)~~/g, '<s>$1</s>').replace(/\u0001(\d+)\u0001/g, (_, i) => held[i]);
  };
  const cells = l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|')), RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const md = text => {
    const L = String(text ?? '').replace(/\r/g, '').split('\n'), out = []; let i = 0; const take = test => { const from = i; while (i < L.length && test(L[i], i - from)) i++; return L.slice(from, i); }, put = (rows, html) => out.push([rows.join('\n'), html]);
    while (i < L.length) {
      const l = L[i]; let m; if (!l.trim()) { i++; continue; }
      if (m = l.match(/^\s*(```|~~~)\s*([\w+#.-]*)/)) { const from = i++; const body = take(x => !x.trim().startsWith(m[1])); i++; put(L.slice(from, i), `<pre${m[2] ? ` data-lang="${esc(m[2])}"` : ''} tabindex="0"><code>${esc(body.join('\n'))}</code></pre>`); }
      else if (m = l.match(/^(#{1,6})\s+(.*)/)) { i++; put([l], `<h${Math.min(6, m[1].length + 2)}>${inline(m[2])}</h${Math.min(6, m[1].length + 2)}>`); }
      else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { i++; put([l], '<hr>'); }
      else if (l.trim().startsWith('|') && RULE.test(L[i + 1] ?? '')) { const rows = take(x => x.trim().startsWith('|')), [head, , ...rest] = rows.map(cells), side = cells(rows[1]).map(c => c.endsWith(':') ? c.startsWith(':') ? 'center' : 'end' : ''), at = k => side[k] ? ` style="text-align:${side[k]}"` : ''; put(rows, `<div class="tb" tabindex="0" role="region" aria-label="表格"><table><thead><tr>${head.map((c, k) => `<th${at(k)}>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map(r => `<tr>${head.map((_, k) => `<td${at(k)}>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); }
      else if (/^\s*>/.test(l)) { const rows = take(x => /^\s*>/.test(x)); put(rows, `<blockquote>${rows.map(x => inline(x.replace(/^\s*>\s?/, ''))).join('<br>')}</blockquote>`); }
      else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) { const num = /^\s*\d/.test(l), rows = take((x, k) => /^\s*([-*+]|\d+[.)])\s+/.test(x) && (/^\s*\d/.test(x) === num || /^\s{2,}/.test(x)) || k > 0 && /^\s{2,}\S/.test(x)); put(rows, `<${num ? `ol start="${parseInt(rows[0])}"` : 'ul'}>${rows.map(x => { const deep = x.match(/^\s*/)[0].length >= 2, t = x.match(/^\s*([-*+]|\d+[.)])\s+(.*)/); return `<li${deep ? ' class="in"' : ''}>${t ? inline(t[2]).replace(/^\[([ x])\] /i, (_, k) => k === ' ' ? '☐ ' : '☑ ') : inline(x.trim())}</li>`; }).join('')}</${num ? 'ol' : 'ul'}>`); }
      else { const rows = take((x, k) => x.trim() && (!k || !/^\s*(```|~~~|#{1,6}\s|>|\||[-*+]\s|\d+[.)]\s)/.test(x))); put(rows, `<p>${rows.map(inline).join('<br>')}</p>`); }
    }
    return out;
  };
  // 還沒寫完的 Markdown 先補好結尾，沒收尾的粗體、表格、程式碼才不會先露出符號再變形
  const mend = text => {
    let s = String(text ?? ''); if ((s.match(/^\s*(```|~~~)/gm) || []).length % 2) return s.replace(/\n\s*[`~]{1,2}$/, '') + '\n```';
    const cut = s.lastIndexOf('\n') + 1, before = s.slice(0, cut); let l = s.slice(cut); const prev = before.trimEnd().split('\n').at(-1) ?? '', near = before.endsWith('\n') && !before.endsWith('\n\n');
    if (/^\s*(#{1,6}|[-*+_]{1,3}|\d+[.)]?|>|[`~]{1,3})\s*$/.test(l) && !/^\s*\d{4,}$/.test(l)) return before;
    if (/^\s*\|/.test(l) || !l.trim() && near && prev.trim().startsWith('|')) { const first = !(near && prev.trim().startsWith('|')), rule = n => `|${' --- |'.repeat(n)}`; if (first) return /\|\s*\S/.test(l) ? `${before}${tail(l)}\n${rule(cells(l).length)}` : before; const up = before.trimEnd().split('\n'); if (!up.some((x, k) => k && RULE.test(x) && up[k - 1].trim().startsWith('|') && up.slice(k).every(y => y.trim().startsWith('|')))) return before + rule(cells(prev).length); return before + tail(l); }
    return before + tail(l);
  };
  const tail = l => {
    l = l.replace(/!?\[([^\]]*)(\](\([^)]*)?)?$/, '$1'); const bare = l.replace(/`[^`]*`/g, m => ' '.repeat(m.length)), tick = bare.lastIndexOf('`'); if (tick >= 0) return tick === l.length - 1 ? l.slice(0, -1) : l + '`';
    if ((bare.match(/\*\*/g) || []).length % 2) { const at = bare.lastIndexOf('**'), rest = l.slice(at + 2).replace(/\*$/, ''); return rest.trim() ? l.slice(0, at + 2) + rest.trimEnd() + '**' : l.slice(0, at); }
    const solo = bare.replace(/\*\*/g, '  '); if ((solo.match(/\*/g) || []).length % 2) { const at = solo.lastIndexOf('*'); if (at === l.length - 1) return l.slice(0, -1); if (/\S/.test(l[at + 1])) return l.trimEnd() + '*'; } if ((bare.match(/~~/g) || []).length % 2) { const at = bare.lastIndexOf('~~'); return l.slice(at + 2).trim() ? l.trimEnd() + '~~' : l.slice(0, at); } return l;
  };
  // 一段一段寫進 node：前面寫好的區塊不重畫，新出現的字淡入。const w = Curio.writer(node)；w.set(全文, 還在寫嗎, 是不是中途停下)
  const writer = (node, dot = null) => {
    let had = [], len = 0, born = [];
    return {
      set(text, live = false, cut = false) {
        const B = md(live || cut ? mend(text) : text), now = performance.now(); let same = 0; while (same < had.length && same < B.length && had[same][1] === B[same][1]) same++;
        while (node.children.length > same) node.lastElementChild.remove(); for (const [, html] of B.slice(same)) node.insertAdjacentHTML('beforeend', html); had = B; dot?.remove();
        // 每個字記住什麼時候出現；重畫時從淡到一半的地方接著走
        const all = []; const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); let at = 0; for (let n = walk.nextNode(); n; n = walk.nextNode()) { all.push([n, at]); at += n.data.length; } born = born.filter(b => now - b[2] < 420 && b[0] < at); if (at > len && live) born.push([len, at, now]); len = at;
        if (born.length && !calm.matches) for (const [n, from] of all) { const hit = born.filter(b => b[1] > from && b[0] < from + n.data.length); if (!hit.length || !n.data.trim()) continue; const f = document.createDocumentFragment(), t = n.data; let k = 0; for (const [a, b, time] of hit) { const x = Math.max(k, a - from), y = Math.min(t.length, b - from); if (y <= x) continue; if (x > k) f.append(t.slice(k, x)); const e = document.createElement('span'); e.className = 'new'; e.style.animationDelay = `${Math.round(time - now)}ms`; e.textContent = t.slice(x, y); f.append(e); k = y; } if (k < t.length) f.append(t.slice(k)); n.replaceWith(f); }
        if (live && dot) { const last = node.lastElementChild; ((last?.matches('p,h3,h4,h5,h6,blockquote') ? last : last?.matches('ul,ol') ? last.lastElementChild : null) || node).append(dot); }
      }
    };
  };
  const MD = `.md{overflow-wrap:anywhere}.md>*{margin:0}.md>*+*{margin-top:12px}.md :is(h3,h4,h5,h6){font-size:18px;line-height:1.4}.md>*+:is(h3,h4,h5,h6){margin-top:20px}.md strong{font-weight:700}.md em{font-style:normal;font-weight:600}.md code{padding:0 4px;border-radius:4px;background:var(--sf2);font:.9em/1.5 ui-monospace,Consolas,monospace}.md pre{position:relative;overflow:auto;padding:12px 16px;border-radius:12px;background:var(--deep);font-size:14px;line-height:1.6}.md pre code{padding:0;background:none;white-space:pre;font-size:14px}.md pre[data-lang]::before{content:attr(data-lang);display:block;margin-bottom:4px;font-size:12px;color:var(--mu)}.md :is(ul,ol){display:grid;gap:4px;padding-inline-start:24px}.md ul{list-style:disc}.md ol{list-style:decimal}.md li.in{margin-inline-start:20px}.md blockquote{padding-inline-start:12px;border-inline-start:3px solid var(--ed);color:var(--mu)}.md a{color:inherit;text-underline-offset:3px}.md hr{width:100%;border:0;border-top:1px solid var(--ln)}.md .tb{overflow:auto;border:1px solid var(--ln);border-radius:12px}.md table{width:100%;border-collapse:collapse;font-size:15px}.md :is(th,td){padding:8px 12px;text-align:start;overflow-wrap:break-word;min-width:64px}.md th{background:var(--sf);font-weight:650}.md tr+tr td,.md tbody tr:first-child td{border-top:1px solid var(--ln)}.md .new{animation:md-new .42s ease-out both}@keyframes md-new{from{opacity:0}}`;
  // 手機鍵盤的確認鍵：標籤寫 enterkeyhint 就照寫的，沒寫就看情況。觸控裝置上「下一個」真的跳到下一欄，「完成」收起鍵盤；電腦上 Enter 照常送出
  const TYPED = 'input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=color],[type=hidden],[type=submit],[type=button]),textarea', touch = matchMedia('(pointer:coarse)');
  const queue = (el, t) => { const form = el.internals?.form, all = form ? [...form.elements].flatMap(e => e.root ? [...e.root.querySelectorAll(TYPED)] : e.matches(TYPED) ? e : []) : [...(t.closest('form,[data-form]')?.querySelectorAll(TYPED) || [])]; return all.filter(e => !e.disabled && !e.readOnly && e.checkVisibility()); };
  const hint = (el, t) => { if (!t.matches?.(TYPED) || t.hasAttribute('enterkeyhint') && !t.auto) return; t.auto = true; const own = el.getAttribute('enterkeyhint'), all = t.localName === 'textarea' ? [] : queue(el, t); t.enterKeyHint = own || (t.localName === 'textarea' ? 'enter' : t.type === 'search' || t.role === 'combobox' ? 'search' : !all.length ? 'done' : all.at(-1) === t ? 'send' : 'next'); };
  const onward = (el, e) => { const t = e.target; if (e.key !== 'Enter' || e.defaultPrevented || !touch.matches || Curio.typing(e) || t.localName !== 'input') return; if (t.enterKeyHint === 'next') { const all = queue(el, t), n = all[all.indexOf(t) + 1]; if (n) { e.preventDefault(); n.focus(); } } else if (t.enterKeyHint === 'done') t.blur(); };
  // 內容增減時外框不會突然變高變矮：高度一變，就從原本的高度滑過去。每個元件都套用；元件自己已經在播高度動畫、寬度也跟著變、剛放上頁面、減少動態時不插手
  const GROWS = /height|grid|padding|margin|flex|^all$|size/, busy = r => r.getAnimations().some(a => a.playState === 'running' && (a.transitionProperty ? GROWS.test(a.transitionProperty) : a.effect?.getKeyframes().some(k => Object.keys(k).some(n => GROWS.test(n)))));
  const soften = el => {
    const born = performance.now(); let h = 0, w = 0, run = null, box = null;
    const glide = (from, to) => { run = box.animate([{ height: from + 'px', overflowY: 'clip' }, { height: to + 'px', overflowY: 'clip' }], { duration: Curio.clamp(120 + Math.abs(to - from) * .6, 130, 200), easing: 'cubic-bezier(.2,.8,.2,1)' }); run.id = 'soften'; run.onfinish = run.oncancel = () => { run = null; const now = box.offsetHeight; h = to; if (Math.abs(now - to) >= 3 && box.isConnected) { h = now; glide(to, now); } }; };
    // 大小由瀏覽器排完版後告訴我們，自己去量會讓整頁多排一次
    const ro = new ResizeObserver(E => {
      if (!box) { const part = el.classList.contains('pane') ? [] : [...el.root.children].filter(e => e.localName !== 'style' && !e.matches('[popover],dialog,slot') && getComputedStyle(e).position === 'static' && getComputedStyle(e).display !== 'none'); box = part.length === 1 ? part[0] : el; if (box !== el) { ro.unobserve(el); ro.observe(box); return; } }
      if (run) return; const s = E.at(-1).borderBoxSize[0], was = h, wide = w; h = s.blockSize; w = s.inlineSize; if (!was || !h || Math.abs(w - wide) > 1 || Math.abs(h - was) < 3 || calm.matches || performance.now() - born < 500 || busy(el.root) || el.getAnimations().some(a => a.playState === 'running' && a.effect.getKeyframes().some(k => 'height' in k))) return; glide(was, h);
    });
    ro.observe(el); el.ends.push(() => { ro.disconnect(); if (run) { run.onfinish = run.oncancel = null; run.cancel(); } });
  };
  // 真的折射：node 底下的內容在邊緣彎曲，帶一點色散。只在 Chromium 開；Safari 會說自己支援卻畫不出來，所以看引擎，不看 CSS.supports
  // const g = Curio.refract(this, node, { radius, rim: 彎的範圍, power: 彎多少, after: 折射後再接的濾鏡 })；g.on 有沒有開，g.watch() 在拖曳或捲動時量畫格，跟不上就退回原本的模糊
  const BENDS = /Chrom(e|ium)\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#a) blur(1px)'), clear = matchMedia('(prefers-reduced-transparency: reduce)'); let lens = 0;
  const bend = (W, H, r, rim) => {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d'), I = x.createImageData(W, H), d = I.data; r = Math.min(r, W / 2, H / 2);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const px = i + .5 - W / 2, py = j + .5 - H / 2, qx = Math.abs(px) - W / 2 + r, qy = Math.abs(py) - H / 2 + r, ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy), dist = r - len - Math.min(Math.max(qx, qy), 0), [nx, ny] = len ? [ox / len * Math.sign(px), oy / len * Math.sign(py)] : qx > qy ? [Math.sign(px), 0] : [0, Math.sign(py)], k = Curio.clamp(1 - dist / rim), m = dist < 0 ? 0 : k * k * (3 - 2 * k) * k, o = (j * W + i) * 4; d[o] = 128 - nx * m * 127; d[o + 1] = 128 - ny * m * 127; d[o + 2] = 128; d[o + 3] = 255; }
    x.putImageData(I, 0, 0); return c.toDataURL();
  };
  const refract = (el, node, { radius = 28, rim = 18, power = 40, after = 'blur(2px) saturate(150%)' } = {}) => {
    const me = { on: false, watch() {}, off() {} }; if (!BENDS || clear.matches || !node) return me; const id = `rf${++lens}`, box = document.createElement('div'); box.hidden = true; let w = 0, h = 0, slow = 0, raf = 0;
    const NONE = '0 0 0 0 0 ', pick = ['1 0 0 0 0 ' + NONE + NONE, NONE + '0 1 0 0 0 ' + NONE, NONE + NONE + '0 0 1 0 0 '];
    const draw = () => { const W = Math.min(480, node.offsetWidth), H = Math.min(480, node.offsetHeight); if (!W || !H || w && Math.abs(W / H / (w / h) - 1) < .3) return; w = W; h = H; const s = power / W; box.innerHTML = `<svg width="0" height="0"><filter id="${id}" x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB"><feImage href="${bend(W, H, radius * W / node.offsetWidth, rim)}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="m"/>${pick.map((M, i) => `<feDisplacementMap in="SourceGraphic" in2="m" scale="${(s * (1 + i * .08)).toFixed(4)}" xChannelSelector="R" yChannelSelector="G" result="d${i}"/><feColorMatrix in="d${i}" values="${M}0 0 0 1 0" result="c${i}"/>`).join('')}<feBlend in="c0" in2="c1" mode="screen" result="e"/><feBlend in="e" in2="c2" mode="screen"/></filter></svg>`; };
    // display:none 的 SVG 濾鏡會失效，所以用零尺寸藏起來
    box.hidden = false; box.setAttribute('aria-hidden', 'true'); box.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; el.root.append(box); const ro = new ResizeObserver(draw); ro.observe(node); draw(); node.style.backdropFilter = `url(#${id}) ${after}`; me.on = true; node.classList.add('bends');
    me.off = () => { if (!me.on) return; me.on = false; cancelAnimationFrame(raf); raf = 0; ro.disconnect(); box.remove(); node.style.backdropFilter = ''; node.classList.remove('bends'); };
    // 連續量 24 格，平均慢於每秒 48 格兩次就關掉
    me.watch = () => { if (!me.on || raf) return; let n = 0, t0 = 0; const step = now => { if (!n++) t0 = now; if (n <= 24) { raf = requestAnimationFrame(step); return; } raf = 0; if ((now - t0) / 24 > 20.8 && ++slow >= 2) me.off(); }; raf = requestAnimationFrame(step); };
    el.ends.push(me.off); return me;
  };
  // 款式：行為留在元件，外觀另外一個檔案；檔案比元件晚載入時，已經在頁面上的會重畫
  const LOOKS = {}, late = new Map(), look = (id, name, skin) => { (LOOKS[id] ??= {})[name] = { id: name, ...skin }; const k = `${id}/${name}`; late.get(k)?.forEach(r => r.deref()?.redraw()); late.delete(k); };
  // solid：元件自己就有面板；要放在自己的玻璃上時，在標籤加 plain 屬性
  // form：元件 => 目前的值，放進 <form> 就會用 name 送出，規則寫在 effects/core.js 的 define
  // words：文字寫在標籤裡的元件；標籤內容晚到（邊解析邊建立）或之後被改掉時都會更新
  Curio.ui = (id, { props = {}, css = '', html = '', solid = false, words = false, form, mount, update }) => define('curio-' + id, class extends Effect {
    static observedAttributes = [...Object.keys(props), 'look'];
    static form = form;
    static html = el => `<style>${BASE}${css}${el.skin ? `:host::before{display:none}:host{color-scheme:dark}${el.skin.css}` : ''}</style>${typeof html === 'function' ? html(el) : html}`;
    get skin() { return LOOKS[id]?.[this.getAttribute('look')]; }
    attributeChangedCallback(name, was, now) { if (name === 'look') { if (was !== now) this.redraw(); } else if (was !== now) super.attributeChangedCallback(name); }
    onward(e) { onward(this, e); }
    $(s) { return this.root.querySelector(s); }
    $$(s) { return [...this.root.querySelectorAll(s)]; }
    // 依預設值的型別讀屬性
    p(k) { const d = props[k], v = k === 'text' && this.text !== undefined ? String(this.text) : this.getAttribute(k); if (typeof d === 'boolean') return this.hasAttribute(k); if (v === null) return k === 'value' && typeof d === 'string' && this.internals && this.real ? '' : d; if (typeof d === 'number') { const n = parseFloat(v); return Number.isFinite(n) ? n : d; } return v; }
    mount() { const k = `${id}/${this.getAttribute('look')}`; if (this.hasAttribute('look') && !this.skin) (late.get(k) || late.set(k, []).get(k)).push(new WeakRef(this)); this.jobs = new Set(); this.ends = []; this.classList.toggle('pane', !solid && !this.skin && !this.hasAttribute('plain')); this.listen(this, 'pointermove', follow, { passive: true }); this.listen(this.root, 'click', press); this.listen(this.root, 'focusin', e => hint(this, e.target)); this.listen(this.root, 'keydown', e => onward(this, e)); this.listen(this.root, 'click', hold, true); for (const d of this.$$('dialog')) d.addEventListener('touchmove', e => { if (e.touches.length > 1 || e.composedPath().some(n => n instanceof Element && d.contains(n) && n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY))) return; if (e.cancelable) e.preventDefault(); }, { passive: false }); this.listen(this, 'transitionrun', e => { if (e.target === this && e.propertyName === 'text-emphasis-color') { if (this.hue) this.hue(); else this.anim?.wake(); } }); mount?.call(this, this); update?.call(this, this); if (id !== 'logs') soften(this); if (this.skin?.glass) refract(this, this.$(this.skin.glass), this.skin.bend); if (words) { const mo = new MutationObserver(() => update.call(this, this)); mo.observe(this, { childList: true, characterData: true, subtree: true }); this.ends.push(() => mo.disconnect()); } }
    // 沒有自己處理更新的元件，屬性改變時整個重畫
    update() { if (update) update.call(this, this); else this.redraw(); }
    // 元件移除時會自動取消的計時器與全域監聽
    later(fn, ms) { const t = setTimeout(() => { this.jobs.delete(t); fn(); }, ms); this.jobs.add(t); return t; }
    every(fn, ms) { const t = setInterval(() => { if (!this.hasAttribute('data-idle')) fn(); }, ms); this.ends.push(() => clearInterval(t)); return t; }
    listen(on, type, fn, o) { on.addEventListener(type, fn, o); this.ends.push(() => on.removeEventListener(type, fn, o)); }
    // 等寬的格子要分幾欄：能排滿就排滿，不能的話最後一列至少半排
    even(grid, min) { const fit = () => { const n = grid.children.length, gap = parseFloat(getComputedStyle(grid).columnGap) || 0; let c = Math.max(1, Math.min(n, Math.floor((grid.clientWidth + gap) / (min + gap)))); if (n % c) { const m = [c - 1, c - 2].find(k => k > 1 && !(n % k)); if (m) c = m; else while (c > 2 && n % c && n % c < c / 2) c--; } grid.style.gridTemplateColumns = `repeat(${c},minmax(0,1fr))`; }, ro = new ResizeObserver(fit); fit(); ro.observe(grid); this.ends.push(() => ro.disconnect()); }
    clean() { this.jobs?.forEach(clearTimeout); this.ends?.forEach(f => f()); super.clean(); }
  });
  // 拖曳：start 回傳 false 就不處理；移動量以按下的位置為準。瀏覽器中途接手（開始捲頁、來電）時呼叫 cancel，要回到按下前的樣子；沒給 cancel 就由 end 自己看 pointercancel
  // hold：手指要按住一下才開始拖，直接滑動就照常捲頁面；輕點仍會依序呼叫 start 與 end
  // tap：按下沒有移動就放開時呼叫，讓不方便拖的人用點的；常接 mover
  const drag = (el, { start, move: go, end, cancel, hold, tap: pat }) => {
    let live = false; if (hold) { el.addEventListener('touchmove', e => { if (live && e.cancelable) e.preventDefault(); }, { passive: false }); el.addEventListener('contextmenu', e => { if (live) e.preventDefault(); }); }
    let busy = false; el.addEventListener('pointerdown', e => {
      if (e.button || busy) return; const wait = hold && e.pointerType === 'touch', x0 = e.clientX, y0 = e.clientY, id = e.pointerId, host = el.getRootNode().host || el, down = { target: e.target, clientX: x0, clientY: y0, pointerId: id, pointerType: e.pointerType, shiftKey: e.shiftKey, timeStamp: e.timeStamp, preventDefault: () => e.preventDefault() }; let on = false, far = 0, t; const ac = new AbortController(), o = { signal: ac.signal };
      const begin = () => { if (start?.(down) === false) { stop(); return false; } on = true; return true; }, stop = () => { clearTimeout(t); ac.abort(); busy = live = false; };
      if (!wait) { if (!begin()) return; } else t = setTimeout(() => { if (begin()) { live = true; navigator.vibrate?.(8); } }, 220);
      busy = true;
      addEventListener('pointermove', v => { if (v.pointerId !== id) return; far = Math.max(far, Math.hypot(v.clientX - x0, v.clientY - y0)); if (!host.isConnected) stop(); else if (on) go?.(v, v.clientX - x0, v.clientY - y0); else if (Math.hypot(v.clientX - x0, v.clientY - y0) > 9) stop(); }, o);
      const up = v => { if (v.pointerId !== id) return; const tap = !on && v.type === 'pointerup', was = on; stop(); if (!host.isConnected) return; if (was) (v.type === 'pointercancel' && cancel || end)?.(v, v.clientX - x0, v.clientY - y0); else if (tap && start?.(down) !== false) end?.(v, 0, 0); if (v.type === 'pointerup' && far < 5 && (was || tap)) pat?.(down); };
      addEventListener('pointerup', up, o); addEventListener('pointercancel', up, o);
    });
  };
  // 不用拖也能搬：點一下要搬的東西，旁邊出現一排按鈕，按完焦點留在那一項。const M = Curio.mover(this)
  // M.keys(() => 節點, 名稱, [[圖示或文字, 說明, 按鍵, { shiftKey }], …])：每顆按鈕等於對那個節點按一次鍵；M.show(() => 節點, 名稱, () => [[圖示, 說明, 動作, 能不能按], …])：自己寫動作，回傳的字會唸出來
  const mover = el => {
    const p = document.createElement('div'), live = document.createElement('span'), pic = i => !!Curio.GLYPH[i] || /^M\d/.test(i); p.className = 'mvr'; p.popover = 'manual'; p.setAttribute('role', 'toolbar'); p.dataset.above = ''; live.className = 'sr'; live.setAttribute('role', 'status'); el.root.append(p, live); let get = null, acts = null;
    const open = () => p.matches(':popover-open'), shut = () => { get = null; if (open()) p.hidePopover(); }, put = () => { const n = get?.(); if (n?.isConnected) place(n, p); else shut(); };
    const draw = () => { p.innerHTML = acts().map(([i, name, , ok = true], k) => `<button class="${pic(i) ? 'x' : 'b q'}" type="button" data-k="${k}" aria-label="${esc(name)}"${pic(i) ? ` title="${esc(name)}"` : ''}${ok ? '' : ' disabled'}>${pic(i) ? icon(i) : esc(i)}</button>`).join(''); };
    const show = (node, name, list) => { shut(); get = node; acts = list; p.setAttribute('aria-label', `搬動「${name}」`); draw(); put(); };
    // 按下時不搶走焦點，選取和輪廓都還在那一項上
    for (const t of ['pointerdown', 'mousedown']) p.addEventListener(t, e => { e.preventDefault(); e.stopPropagation(); });
    p.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !get) return; e.stopPropagation(); const said = acts()[+b.dataset.k][2](); if (said) live.textContent = said; if (!get) return; const n = get(); if (!n?.isConnected) { shut(); return; } n.focus({ preventScroll: true }); draw(); put(); el.later(put, 340); });
    el.listen(document, 'pointerdown', e => { if (get && !e.composedPath().includes(p) && !e.composedPath().includes(get())) shut(); });
    el.listen(el.root, 'keydown', e => { if (e.key !== 'Escape' || !get) return; e.preventDefault(); e.stopPropagation(); const n = get(); shut(); n?.focus({ preventScroll: true }); }, true);
    return { show, shut, keys: (node, name, list) => show(node, name, () => list.map(([i, say, key, mods]) => [i, say, () => { node().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods })); }])) };
  };
  const FOUR = [['left', '往左', 'ArrowLeft'], ['right', '往右', 'ArrowRight'], ['up', '往上', 'ArrowUp'], ['down', '往下', 'ArrowDown']];
  // 方向鍵換成新的索引；不是方向鍵就回傳 undefined
  const step = (e, i, n) => { const v = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key]; if (v === undefined || !n) return; e.preventDefault(); return (v + n) % n; };
  // 一格的時間切成幾小步算；畫面慢到每秒 10 格也照實際時間走，切回分頁這種更久的空檔才截短。
  // 主執行緒卡住時，畫面的時間戳會早於出發時間；負的時間差會讓彈簧發散
  const slice = ms => { const t = Curio.clamp(ms / 1000, 0, .1), n = Math.max(8, Math.ceil(t / .004)); return [n, t / n]; };
  // 彈簧：改目標時延續目前速度；減少動態時直接到位。rest 是視為靜止的誤差，單位跟數值相同
  const spring = (el, paint, { x = 0, k = 320, c = 30, rest = .01 } = {}) => {
    let v = 0, goal = x, raf = 0, last = 0, stiff = k, damp = c;
    const tick = now => {
      const [n, h] = slice(now - last); last = now;
      for (let i = 0; i < n; i++) { v += (stiff * (goal - x) - damp * v) * h; x += v * h; }
      if (Math.abs(goal - x) < rest && Math.abs(v) < rest * 10) { x = goal; v = 0; raf = 0; } else raf = requestAnimationFrame(tick);
      paint(x, v);
    };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    el.ends.push(stop);
    return {
      get x() { return x; }, get goal() { return goal; }, get busy() { return raf > 0; },
      // 帶著手勢速度出發時，若原本的彈簧會讓它先加速，就換成剛好能減速滑到的軟彈簧
      // stiffer 是這一次要快幾倍；離場比進場快時用
      to(n, speed, stiffer = 1) {
        goal = n; if (calm.matches) return this.set(n); if (stiffer !== 1) { stiff = k * stiffer; damp = 2 * Math.sqrt(stiff); v = speed ?? v; if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } return; } const soft = speed && speed * (n - x) > 0 ? (2 * speed / (n - x)) ** 2 : k; stiff = soft < k ? Math.max(36, soft) : k; damp = soft < k ? 2 * Math.sqrt(stiff) : c;
        v = speed ?? v; if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
      },
      set(n) { stop(); x = goal = n; v = 0; paint(x, 0); },
      // 把位置推到 n，再朝原本的目標彈回
      push(n) { x = n; paint(x, v); this.to(goal); }
    };
  };
  // 一組數字一起走的彈簧；改目標時延續目前的位置與速度，走到千分之一以內就算到。done 只在走完時呼叫，中途改目標就不呼叫
  const flow = (el, paint, { k = 300, c = 30 } = {}) => {
    let x = [], v = [], goal = [], span = [], raf = 0, last = 0, done = null, stiff = k, damp = c;
    const stop = () => { cancelAnimationFrame(raf); raf = 0; }, finish = () => { const f = done; done = null; f?.(); };
    const tick = now => {
      raf = 0; const [n, h] = slice(now - last); last = now; let live = false;
      for (let i = 0; i < x.length; i++) {
        for (let j = 0; j < n; j++) { v[i] += (stiff * (goal[i] - x[i]) - damp * v[i]) * h; x[i] += v[i] * h; }
        if (Math.abs(goal[i] - x[i]) <= span[i] * .001 && Math.abs(v[i]) <= span[i] * .02) { x[i] = goal[i]; v[i] = 0; } else live = true;
      }
      if (live) raf = requestAnimationFrame(tick); paint(x); if (!live) finish();
    };
    el.ends.push(stop);
    return {
      get x() { return x; }, get busy() { return raf > 0; }, stop,
      set(to) { stop(); done = null; x = [...to]; goal = [...to]; v = x.map(() => 0); paint(x); },
      to(to, then = null, o = {}) {
        if (calm.matches || x.length !== to.length) { this.set(to); then?.(); return; }
        stiff = o.k ?? k; damp = o.c ?? c; goal = [...to]; done = then; span = goal.map((g, i) => Math.max(Math.abs(g - x[i]), Math.abs(v[i]) / Math.sqrt(stiff)));
        if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
      }
    };
  };
  // 東西從哪來、往哪去：node 從來源（元素）的位置與大小長成自己，shut 時縮回去；中途反悔就從當下的樣子折返
  // take：來源整個變成 node，過程中原處是空的，舊內容淡出。same：兩邊是同一個畫面（同一張圖），用放大的；不寫就是揭開，字不會被壓扁
  // 進度寫在 --p（0～1），node 裡的內容用它淡入，對話框的背景也用它；in 是要寫 --p 的外層，不寫就是 node 自己
  // 對話框正在關，但還蓋著頁面時：點來源就從當下的位置再打開；點後面的東西就立刻收完，讓那一下點到它
  // 連按兩下關閉的第二下不算，免得誤觸後面
  const thru = (d, { closing, done, src, again }) => {
    let x = 0, y = 0, t = -1e3, reopened = false; const hit = (e, r) => r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    d.addEventListener('pointerdown', e => {
      const twice = e.timeStamp - t < 400 && Math.hypot(e.clientX - x, e.clientY - y) < 12; [x, y, t] = [e.clientX, e.clientY, e.timeStamp]; reopened = false; if (!closing()) return;
      const a = src(); if (a?.isConnected && hit(e, a.getBoundingClientRect())) { e.stopImmediatePropagation(); e.preventDefault(); reopened = true; return again(); }
      if (e.composedPath()[0] !== d || hit(e, d.getBoundingClientRect())) return; e.stopImmediatePropagation(); if (twice) return; done();
      addEventListener('pointerup', u => { if (Math.hypot(u.clientX - x, u.clientY - y) > 10) return; let n = document.elementFromPoint(x, y); while (n?.shadowRoot?.elementFromPoint(x, y) && n.shadowRoot.elementFromPoint(x, y) !== n) n = n.shadowRoot.elementFromPoint(x, y); n?.closest('button,a,input,select,textarea,[tabindex]')?.focus({ preventScroll: true }); n?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true, detail: 1, clientX: x, clientY: y })); }, { once: true, capture: true });
    }, true);
    // 剛剛那一下已經用來再打開，不能又算成點背景
    d.addEventListener('click', e => { if (reopened) { reopened = false; e.stopImmediatePropagation(); } }, true);
  };
  const morph = (el, node, { take = false, same = false, in: host = node, k = 300, c = 29 } = {}) => {
    const modal = host.localName === 'dialog', st = node.style, back = recede(el); let src = null, ghost = null, ring = null, W = 0, H = 0, L = 0, T = 0, R = 0, r0 = 0, ax = .5, ay = .5, shutting = false, on = false, then = null;
    const paint = ([x, y, w, h, p]) => {
      if (!on) return; if (shutting && p < .02) return finish();
      const s = same ? Math.max(w / W, h / H, .001) : 1, lw = w / s, lh = h / s, ox = ax * (W - lw), oy = ay * (H - lh), q = Curio.clamp(p, 0, 1), out = Math.max(0, (q - .97) / .03) * 72, r = (r0 + (R - r0) * q) / s + out;
      st.transform = `translate(${x - ox * s}px,${y - oy * s}px)${s === 1 ? '' : ` scale(${s})`}`; st.clipPath = `inset(${oy - out}px ${W - lw - ox - out}px ${H - lh - oy - out}px ${ox - out}px round ${Math.max(0, r)}px)`;
      if (!take) st.opacity = Math.min(1, q * 5); host.style.setProperty('--p', q.toFixed(4)); back(q);
      for (const e of [ghost, ring]) if (e) e.style.cssText += `;left:${ox - node.clientLeft + node.scrollLeft}px;top:${oy - node.clientTop + node.scrollTop}px;width:${lw}px;height:${lh}px;border-radius:${Math.max(0, r - out)}px`; if (ring) ring.style.opacity = Math.max(0, 1 - out / 12); if (ghost) ghost.style.opacity = Math.max(0, 1 - q * 2.6);
    };
    const f = flow(el, paint, { k, c }), go = (to, fn, o) => { if (!keyed) return f.to(to, fn, o); f.set(to); fn(); };
    // 量原位時先拿掉變形；來源不見了就在原地淡出
    const rest = () => { const was = st.transform; st.transform = 'none'; const r = node.getBoundingClientRect(); st.transform = was; [L, T, W, H] = [r.left, r.top, r.width || 1, r.height || 1]; };
    const box = () => { const a = src?.isConnected ? src.getBoundingClientRect() : null; return a?.width ? [a.left - L, a.top - T, a.width, a.height, 0] : [W * .03, H * .03, W * .94, H * .94, 0]; };
    const hold = () => {
      on = true; st.transition = st.animation = 'none'; st.transformOrigin = '0 0'; const a = src?.isConnected ? src.getBoundingClientRect() : null; R = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0; r0 = src?.isConnected ? parseFloat(getComputedStyle(src).borderTopLeftRadius) || 0 : R;
      ax = same || !a?.width ? .5 : Curio.clamp((a.left + a.width / 2 - L) / W, 0, 1); ay = same || !a?.width ? .5 : Curio.clamp((a.top + a.height / 2 - T) / H, 0, 1);
      const lay = e => { e.setAttribute('aria-hidden', 'true'); e.style.cssText += ';position:absolute;box-sizing:border-box;margin:0;min-width:0;max-width:none;min-height:0;max-height:none;visibility:visible;pointer-events:none;transition:none;z-index:2'; node.append(e); return e; };
      // 框移動時邊線被裁掉，另外畫一圈跟著走
      if (!same) { ring = lay(document.createElement('div')); const c = getComputedStyle(node); ring.style.border = `${c.borderBottomWidth} ${c.borderBottomStyle} ${c.borderBottomColor}`; }
      if (!take || !a?.width) return; if (!same) { ghost = src.cloneNode(true); ghost.removeAttribute('id'); ghost.inert = true; ghost.style.boxShadow = 'none'; ghost.style.borderColor = 'transparent'; lay(ghost); } src.style.visibility = 'hidden';
    };
    const clear = () => { on = false; f.stop(); for (const n of ['transform', 'transform-origin', 'clip-path', 'opacity', 'transition', 'animation', 'pointer-events']) st.removeProperty(n); host.style.removeProperty('--p'); ghost?.remove(); ring?.remove(); ghost = ring = null; };
    // 先把來源放回來再關，焦點才回得去
    const finish = () => { const g = then; then = null; shutting = false; f.stop(); back(0); if (take && src) src.style.visibility = ''; if (modal && host.open) { host.close(); if (take) src?.focus({ preventScroll: true }); } st.opacity = '0'; node.offsetWidth; g?.(); clear(); };
    const me = {
      get shutting() { return shutting; }, get busy() { return on; },
      open(from = src) {
        st.transition = st.animation = 'none'; const back = shutting && from === src; if (!back && take && src && src !== from) src.style.visibility = ''; shutting = false; then = null; st.removeProperty('pointer-events'); if (modal && !host.open) { src = null; host.showModal(); }
        src = from; if (!back) { clear(); st.transition = st.animation = 'none'; rest(); hold(); f.set(box()); } go([0, 0, W, H, 1], clear, { k, c });
      },
      // fn 在完全關上之後呼叫；to 是要縮回哪裡，不寫就是原本的來源；被拖著走時會從當下的位置出發
      shut(fn, to = src) {
        if (shutting) return; if (to !== src) { if (take && src) src.style.visibility = ''; src = to; if (take && src) src.style.visibility = 'hidden'; } const now = node.getBoundingClientRect(), p = parseFloat(host.style.getPropertyValue('--p')) || 1, fresh = !on; rest(); if (fresh) { hold(); f.set([now.left - L, now.top - T, now.width, now.height, p]); } shutting = true; then = fn; if (!modal) st.pointerEvents = 'none';
        go(box(), finish, { k: k * 3.2, c: 2 * Math.sqrt(k * 3.2) });
      },
      // 還在動就被抓住：停在當下，回傳中心偏移多少、縮成幾倍，讓拖曳從這裡接手；正在關就回傳 null
      grab() { if (shutting) return null; const now = node.getBoundingClientRect(); rest(); const at = { x: now.left + now.width / 2 - L - W / 2, y: now.top + now.height / 2 - T - H / 2, s: now.width / W }; if (on) clear(); return at; },
      // 放手後從當下的位置回到原位
      back() { const now = node.getBoundingClientRect(), p = parseFloat(host.style.getPropertyValue('--p')) || 1; rest(); hold(); f.set([now.left - L, now.top - T, now.width, now.height, p]); f.to([0, 0, W, H, 1], () => clear()); }
    };
    if (modal) thru(host, { closing: () => shutting, done: finish, src: () => src, again: () => me.open() });
    // 瀏覽器自己關掉時（例如連按兩次 Esc、按鈕捲出畫面），樣式與來源一起還原
    host.addEventListener(modal ? 'close' : 'toggle', e => { if (e.newState !== 'open' && on && !(modal ? host.open : host.matches(':popover-open'))) finish(); }); el.ends.push(() => { if (take && src) src.style.visibility = ''; });
    return me;
  };
  // 分步驟的畫面：每一步疊在同一格，往下一步從右邊進來，回上一步從左邊進來；由右往左的語言相反。連按時從當下的位置接著走
  // const t = Curio.turn(this, 外框)；t.go(第幾個, { focus: 要不要把焦點移到新標題 })；t.at 是現在第幾個
  const turn = (el, box, { gap = 36 } = {}) => {
    const P = [...box.children], slot = new Map(); let at = -1; box.style.display = 'grid'; for (const p of P) { p.style.gridArea = '1/1'; p.style.minWidth = 0; p.style.visibility = 'hidden'; p.inert = true; }
    const s = spring(el, x => { const way = getComputedStyle(box).direction === 'rtl' ? -1 : 1; P.forEach((p, i) => { const d = slot.has(i) ? slot.get(i) - x : 9, near = Math.abs(d) < .8; p.style.visibility = i === at || near ? 'visible' : 'hidden'; p.style.opacity = clamp(1 - Math.abs(d) * 1.25, 0, 1); p.style.transform = d && (i === at || near) ? `translateX(${d * gap * way}px)` : ''; }); }, { k: 340, c: 34, rest: .004 }), clamp = Curio.clamp;
    return {
      get at() { return at; },
      go(i, { focus = false } = {}) {
        if (i === at || !P[i]) return; const was = at; at = i; P.forEach((p, k) => { p.inert = k !== i; }); P[i].style.visibility = 'visible';
        if (was < 0) { slot.set(i, 0); s.set(0); } else { const to = s.goal + Math.sign(i - was); for (const [k, v] of slot) if (v === to && k !== i) slot.delete(k); slot.set(i, to); if (keyed && !calm.matches) s.set(to); else s.to(to); if (calm.matches) P[i].animate({ opacity: [0, 1] }, { duration: 160 }); }
        if (focus) { const h = P[i].querySelector('h1,h2,h3,h4,[tabindex="-1"]') || P[i]; if (!h.hasAttribute('tabindex')) h.tabIndex = -1; h.focus({ preventScroll: true }); }
      }
    };
  };
  // 版面換掉時，東西從舊位置移到新位置；data-k 相同就算同一個，新出現的淡入。換之前呼叫 shift(舊的)，換完再呼叫它回傳的函式
  const shift = nodes => {
    const old = new Map([...nodes].map(n => [n.dataset.k, n.getBoundingClientRect()]));
    return (now = nodes, duration = 340) => { for (const n of now) for (const a of n.getAnimations()) if (a.id === 'shift') a.cancel(); [...now].map(n => [n, old.get(n.dataset.k), n.getBoundingClientRect()]).forEach(([n, a, b]) => { const x = a && a.left - b.left, y = a && a.top - b.top; if (a && !x && !y) return; move(n, a ? [{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], { duration, id: 'shift' }); }); };
  };
  // 手勢速度（每秒）；放手前停住超過 80 毫秒就算沒有甩
  const fling = () => { let x = 0, t = 0, v = 0; return { start(n) { x = n; t = performance.now(); v = 0; }, add(n) { const now = performance.now(); v = v * .3 + (n - x) / Math.max(.004, (now - t) / 1000) * .7; x = n; t = now; }, get v() { return performance.now() - t > 80 ? 0 : v; } }; };
  // 滑動放手時算不算數：滑得夠遠，或短距離快甩都算；最後往回甩就不算。回傳方向 -1、1，不算是 0
  const swiped = (d, v, far = 90, fast = 500) => Math.abs(v) > fast ? Math.abs(d) > 12 && Math.sign(v) === Math.sign(d) ? Math.sign(d) : 0 : Math.abs(d) > far ? Math.sign(d) : 0;
  // 拉過邊界時越拉越重，最多多出 room
  const rubber = (n, a, b, room) => { const over = n < a ? n - a : n > b ? n - b : 0; return Curio.clamp(n, a, b) + Math.sign(over) * room * (1 - 1 / (Math.abs(over) / room * .55 + 1)); };
  // 元件有焦點時，滑鼠滾輪一格走一步；走不動就讓頁面照常捲
  const notch = (el, focused, go) => { let sum = 0; el.addEventListener('wheel', e => { if (!focused()) return; const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; sum = Math.sign(sum) === Math.sign(d) ? sum + d : d; if (Math.abs(sum) < 60) return e.preventDefault(); const way = Math.sign(sum); sum = 0; if (go(way)) e.preventDefault(); }, { passive: false }); };
  // SVG 比畫布小時，裡面的字會跟著縮；字級寫 calc(12px*var(--z,1)) 就維持 12px。大小改變後呼叫 then
  const legible = (el, svg, then) => { const ro = new ResizeObserver(([{ contentRect: r }]) => { const b = svg.viewBox.baseVal, k = Math.min(r.width / b.width, r.height / b.height); if (!(k > 0)) return; svg.style.setProperty('--z', Math.max(1, 1 / k).toFixed(3)); then?.(); }); ro.observe(svg); el.ends.push(() => ro.disconnect()); };
  // SVG 的字不會自己換行：超過 max（viewBox 的單位）就截短加「…」
  const clip = (t, max) => { const L = [...t.textContent]; if (t.getComputedTextLength() <= max) return; if (max < 16) { t.textContent = ''; return; } let n = Math.floor(L.length * max / t.getComputedTextLength()); do t.textContent = L.slice(0, n).join('').trimEnd() + '…'; while (n-- > 1 && t.getComputedTextLength() > max); };
  // 長號碼：kind 是 card、phone、taxid（統一編號）、order。group 切成一段一段，digits 產生看起來有空隙、複製出來沒有空格、讀螢幕軟體一碼一碼唸的 HTML
  const GROUP = { card: s => /^3[47]/.test(s) ? [4, 6, 5] : [4, 4, 4, 4, 3], phone: s => /^09/.test(s) ? [4, 3, 3] : /^0(37|49|89|82)/.test(s) ? [3, 3, 4] : /^0[2-8]/.test(s) ? [2, s.length > 9 || /^02/.test(s) ? 4 : 3, 4] : [4, 4, 4, 4], taxid: () => [4, 4] };
  const group = (s, kind) => {
    s = String(s ?? ''); const [, head, body, tail] = s.match(/^([^\d]*)(\d*)(.*)$/s), out = head ? [head] : []; let i = 0; for (const n of GROUP[kind]?.(body) || Array(Math.ceil(body.length / 4)).fill(4)) { if (i >= body.length) break; out.push(body.slice(i, i + n)); i += n; } if (i < body.length) out.push(body.slice(i)); if (tail) out.push(tail); return out;
  };
  const digits = (s, kind) => { const g = group(s, kind); return `<span class="dg"><span class="sr">${esc(g.map(x => [...x].join(' ')).join('，'))}</span><span aria-hidden="true">${g.map(x => `<i>${esc(x)}</i>`).join('')}</span></span>`; };
  // 什麼寫法都收，整理成只有號碼：回傳 { value, text, why }。why 是還缺什麼；有 why 時 value 是使用者原本打的字，一個都不刪
  const half = s => s.replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\u3000\u00a0]/g, ' ').replace(/[\u2010-\u2015\u2212\uff0d]/g, '-');
  const luhn = s => [...s].reverse().reduce((a, c, i) => { const n = +c * (i % 2 ? 2 : 1); return a + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
  const count = (n, want) => n < want ? `還差 ${want - n} 碼` : `多了 ${n - want} 碼`;
  const tidy = (raw, kind) => {
    const text = String(raw ?? ''), s = half(text).trim(), no = why => ({ value: text, text, why }); if (!s) return { value: '', text: '', why: '' };
    let [, main, ext = ''] = kind === 'phone' ? s.match(/^(.*?)(?:\s*(?:#|轉|分機|ext\.?)\s*(\d+))?$/i) : [0, s]; main = main.replace(/[\s().\-/]/g, ''); const odd = main.replace(/[\d+]/g, ''); if (odd) return no(`「${[...new Set(odd)].join('')}」不是號碼`);
    let v = main; const ok = () => { const value = v + (ext ? '#' + ext : ''); return { value, text: group(v, kind).join(' ') + (ext ? ` #${ext}` : ''), why: '' }; };
    if (kind === 'phone') {
      v = v.replace(/^(\+|00)?886\(?0?/, '0'); if (/^(\+|00)/.test(v)) { v = v.replace(/^00/, '+'); const n = v.length - 1; return /^\+\d+$/.test(v) && n >= 8 && n <= 15 ? ok() : no('國際電話是國碼加號碼，共 8 到 15 碼'); }
      if (v.includes('+')) return no('「+」要放在最前面'); if (v[0] !== '0') return no('開頭少了 0 或區碼'); if (/^09/.test(v)) return v.length === 10 ? ok() : no(`手機是 10 碼，${count(v.length, 10)}`); const n = /^02|^049/.test(v) ? [10, 10] : [9, 10]; return v.length >= n[0] && v.length <= n[1] ? ok() : no(`市話含區碼是 ${n[0]} 碼，${count(v.length, v.length < n[0] ? n[0] : n[1])}`);
    }
    if (v.includes('+')) return no('「+」不是號碼'); if (kind === 'card') { const want = /^3[47]/.test(v) ? 15 : 16; return v.length < want ? no(`卡號${count(v.length, want)}`) : v.length > (want === 15 ? 15 : 19) ? no(`卡號${count(v.length, want === 15 ? 15 : 19)}`) : luhn(v) ? ok() : no('卡號對不起來，請再看一次'); }
    if (kind === 'taxid') { if (v.length !== 8) return no(`統一編號是 8 碼，${count(v.length, 8)}`); const sum = [...v].reduce((a, c, i) => { const n = +c * [1, 2, 1, 2, 1, 2, 4, 1][i]; return a + Math.floor(n / 10) + n % 10; }, 0); return sum % 5 === 0 || v[6] === '7' && (sum + 1) % 5 === 0 ? ok() : no('統一編號對不起來，請再看一次'); }
    return ok();
  };
  // 邊打邊分組：只在內容是純數字時插入空格，游標留在同一個數字後面；其他寫法先不動，離開欄位再整理
  const spacing = (i, kind, e) => {
    const s = i.value; if (!/^[\d ]*$/.test(s)) return; let at = i.selectionStart, bare = s.replace(/ /g, ''), n = s.slice(0, at).replace(/ /g, '').length;
    // 剛好刪到分隔的空格時，改成刪掉旁邊那個數字，才不會按了沒反應
    if (i.was !== undefined && i.was.replace(/ /g, '') === bare && i.was.length === s.length + 1) { if (e?.inputType === 'deleteContentBackward' && n) { bare = bare.slice(0, n - 1) + bare.slice(n); n--; } else if (e?.inputType === 'deleteContentForward') bare = bare.slice(0, n) + bare.slice(n + 1); }
    const out = group(bare, kind).join(' '); i.was = out; if (out === s) return; i.value = out; if (i.getRootNode().activeElement !== i) return; let k = 0, p = 0; while (k < n && p < out.length) { if (out[p] !== ' ') k++; p++; } i.setSelectionRange(p, p);
  };
  // 圖表共用：num 是完整數字（很小的數保留三位有效數字，負號用「−」），short 把大數縮成「4.2 萬」，ticks 取整齊的刻度並涵蓋整個範圍
  const num = n => Number.isFinite(n) ? n.toLocaleString('en-US', Math.abs(n) >= 1 || !n ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 }).replace('-', '−') : '—';
  // 接在數字後面的單位：百分比與度數緊貼，其他空一格
  const unit = u => { u = String(u ?? '').trim(); return !u || /^[%°℃]/.test(u) ? u : ' ' + u; };
  const short = n => { const a = Math.abs(n), [d, u] = a >= 1e12 ? [1e12, ' 兆'] : a >= 1e8 ? [1e8, ' 億'] : a >= 1e4 ? [1e4, ' 萬'] : [1, '']; return u ? num(+(n / d).toFixed(a / d >= 100 ? 0 : 1)) + u : num(n); };
  const ticks = (lo, hi, n = 4) => {
    if (!(hi > lo)) hi = lo + (Math.abs(lo) || 1); const raw = (hi - lo) / Math.max(1, n - 1), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(k => k * p >= raw * .999) * p, a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
    return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * step).toPrecision(12));
  };
  // 同一組 sync 名稱的圖表共用準星；key 是橫軸文字，null 是離開。回傳通知其他圖的函式
  const groups = new Map(), sync = (el, name, show) => { if (!name) return () => {}; const set = groups.get(name) || groups.set(name, new Set()).get(name), me = { show }; set.add(me); el.ends.push(() => { set.delete(me); if (!set.size) groups.delete(name); }); return key => { for (const o of set) if (o !== me) o.show(key); }; };
  // 刪掉的東西一路都救得回來。U.add(按鈕上寫的內容, 救回去的函式)：函式把東西放回原位並回傳那些節點；按鈕寫明會救回什麼，兩次以上多一顆「全部」，Ctrl+Z 也可以
  // done(這次救回幾次, 還剩幾次) 用來換說明文字；U.clear() 在資料整份換掉時呼叫
  const undos = (el, bar, done = () => {}) => {
    const all = [], box = document.createElement('span'); box.className = 'undos'; bar.append(box);
    const make = (cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = `b q ${cls}`; b.onclick = fn; return b; }, one = make('undo1', () => take(1)), every = make('undoall', () => take(all.length)); every.textContent = '全部';
    const draw = () => { const n = all.length; if (n) { one.innerHTML = `<span class="cut">復原${Curio.esc(all[n - 1].what)}</span>`; one.setAttribute('aria-label', `復原${all[n - 1].what}`); box.contains(one) || box.append(one); } else one.remove(); if (n > 1) { every.setAttribute('aria-label', `全部復原，共 ${n} 次`); box.contains(every) || box.prepend(every); } else every.remove(); };
    const take = n => {
      if (!all.length) return; const held = box.contains(el.root.activeElement), back = []; let k = 0; while (k < n && all.length) { back.push(...[all.pop().fn()].flat().filter(Boolean)); k++; }
      draw(); done(k, all.length); if (held) (all.length ? one : back[0]?.querySelector('button,a,input') || bar).focus({ preventScroll: true }); found(back);
    };
    el.listen(el.root, 'keydown', e => { if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || e.target.matches('input:not([type=checkbox],[type=radio]),textarea') || !all.length) return; e.preventDefault(); take(1); });
    return { add(what, fn) { all.push({ what, fn }); draw(); }, clear() { all.length = 0; draw(); }, focus() { one.focus({ preventScroll: true }); }, get size() { return all.length; } };
  };
  // 救不回來的動作多問一次：寫明後果；會連帶刪掉別的東西時給 match，要輸入一樣的名稱才會執行。回傳 Promise，執行是 true，取消是 false
  const sure = (el, from, { title, note = '', match = '', act = '刪除', hint = '' }) => new Promise(done => {
    const d = document.createElement('dialog'), e = Curio.esc; d.className = 'sure'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-labelledby', 'sure-t'); if (note) d.setAttribute('aria-describedby', 'sure-n');
    d.innerHTML = `<style>.sure{width:min(420px,calc(100vw - 32px));padding:24px;border-radius:28px;text-align:start}.sure form{display:grid;gap:12px;opacity:calc(var(--p,1)*2 - 1)}.sure h3{font-size:20px;line-height:1.35}.sure p{font-size:15px;line-height:1.6}.sure label{margin-top:4px;font-size:15px}.sure label b{overflow-wrap:anywhere}.sure input{width:100%;height:48px;padding:0 16px;border:1.5px solid var(--ed);border-radius:12px;background:var(--sf)}.sure small{min-height:21px}.sure .r{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:12px}.sure [aria-disabled=true]{opacity:.5}</style><form novalidate><h3 id="sure-t">${e(title)}</h3>${note ? `<p id="sure-n">${e(note)}</p>` : ''}${match ? `<label for="sure-i">${e(hint || '輸入')}「<b>${e(match)}</b>」</label><input id="sure-i" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="sure-w"><small id="sure-w" role="status">名稱一樣才會${e(act)}</small>` : ''}<div class="r"><button class="b q" type="button">取消</button><button class="b bad" type="submit">${e(act)}</button></div></form>`;
    el.root.append(d); const m = morph(el, d, { take: true }), [no, go] = d.querySelectorAll('.r button'), i = d.querySelector('input'), w = d.querySelector('small'); let ended = false;
    const same = () => !match || i.value.trim() === match.trim(), end = ok => { if (ended) return; ended = true; m.shut(() => { d.remove(); done(ok); }); }, look = () => { go.setAttribute('aria-disabled', !same()); if (w) w.textContent = same() ? `可以${act}了` : `名稱一樣才會${act}`; };
    if (i) i.oninput = look; no.onclick = () => end(false); d.oncancel = v => { v.preventDefault(); end(false); }; d.onpointerdown = v => { const r = d.getBoundingClientRect(); if (v.target === d && (v.clientX < r.left || v.clientX > r.right || v.clientY < r.top || v.clientY > r.bottom)) end(false); };
    if (i) i.onkeydown = v => { if (v.key === 'Enter' && Curio.typing(v)) v.preventDefault(); };
    d.querySelector('form').onsubmit = v => { v.preventDefault(); if (same()) return end(true); w.textContent = '名稱還不一樣，再對一次'; i.focus(); i.select(); };
    el.ends.push(() => { if (!ended) { ended = true; d.remove(); done(false); } }); look(); m.open(from); (i || no).focus({ preventScroll: true });
  });
  // 把篩選、排序、頁碼寫進網址：標籤寫 url="名稱" 才會動，預設不碰網址。read 收到網址裡的值，沒有的是 null，看不懂的值由它忽略；回傳的函式把目前的值寫回去，上一頁回得來
  const addr = (el, keys, read) => {
    const base = el.getAttribute('url'); if (!base) return () => {}; const name = k => k ? `${base}.${k}` : base; let last = -1e9;
    const pull = () => { const q = new URLSearchParams(location.search); read(Object.fromEntries(keys.map(k => [k, q.get(name(k))]))); }; el.listen(window, 'popstate', pull); pull();
    return o => { const u = new URL(location.href); for (const k of keys) if (o[k] === null || o[k] === undefined || o[k] === '') u.searchParams.delete(name(k)); else u.searchParams.set(name(k), o[k]); if (u.href === location.href) return; const now = performance.now(), quick = now - last < 500; last = now; try { history[quick ? 'replaceState' : 'pushState'](history.state, '', u); } catch {} };
  };
  // 剛放回來的東西亮一圈外框，不在畫面裡就捲過去
  const found = nodes => { for (const n of nodes) { const flat = getComputedStyle(n).borderTopLeftRadius === '0px', gap = Array(3).fill(flat ? '-4px' : '-2px'); n.animate({ outline: ['2px solid var(--info)', '2px solid var(--info)', '2px solid transparent'], outlineOffset: gap, ...flat && { borderRadius: Array(3).fill('12px') } }, { duration: 1400, id: 'found' }); } if (nodes[0]) setTimeout(() => nodes.at(-1).isConnected && nodes.at(-1).scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' }), 260); };
  // 日期一律用「年、月、日」三個數字，不經過世界時，換時區打開才不會差一天。Curio.dates.read('下週三') 回傳 Date 或 null
  // near 是沒寫年份時要靠近哪一天，allow(日期) 可以排除不能選的年份；ref 是範圍的起日，讓「下週一到週三」的週三落在同一週；today 是「明天」從哪一天算起，換時區時要給
  const dates = (() => {
    const at = (y, m, d) => { const t = new Date(2000, m, d); t.setFullYear(y, m, d); return t; }, WEEK = '一二三四五六日', add = (d, n) => at(d.getFullYear(), d.getMonth(), d.getDate() + n), day = (t = new Date()) => at(t.getFullYear(), t.getMonth(), t.getDate()), monday = d => add(d, -((d.getDay() + 6) % 7));
    const iso = d => `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, real = (y, m, d) => { const t = at(y, m - 1, d); return t.getMonth() === m - 1 && t.getDate() === d && m > 0 && d > 0 ? t : null; };
    const read = (text, { ref, near, allow, today = day() } = {}) => {
      const s = String(text ?? '').replace(/\s/g, '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).replace(/[（(].*?[)）]$/, ''); let m; const rel = { '今天': 0, '今日': 0, '明天': 1, '明日': 1, '後天': 2, '大後天': 3, '昨天': -1, '昨日': -1, '前天': -2 }; if (s in rel) return add(today, rel[s]);
      if (m = s.match(/^(上|這|本|下下|下)?(?:個)?(?:週|周|星期|禮拜)([一二三四五六日天])$/)) { const k = WEEK.indexOf(m[2].replace('天', '日')), base = m[1] ? add(monday(today), { '上': -7, '這': 0, '本': 0, '下': 7, '下下': 14 }[m[1]]) : monday(ref || today), d = add(base, k); return !m[1] && ref && d < ref ? add(d, 7) : d; }
      if (m = s.match(/^(\d{4})(\d{2})(\d{2})$/) || s.match(/^(\d{4})[/年.-](\d{1,2})[/月.-](\d{1,2})[日號]?$/)) return real(+m[1], +m[2], +m[3]);
      if (m = s.match(/^(\d{1,2})[/月.-](\d{1,2})[日號]?$/)) { if (near) { const years = n => Array.from({ length: n * 2 + 1 }, (_, k) => real(near.getFullYear() + k - n, +m[1], +m[2])).filter(Boolean), few = years(1), L = few.length ? few : years(8), ok = allow ? L.filter(allow) : L; return (ok.length ? ok : L).sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0] || null; } const y = (ref || today).getFullYear(), d = real(y, +m[1], +m[2]); return d && ref && d < ref ? real(y + 1, +m[1], +m[2]) : d; }
      return (m = s.match(/^(\d{1,2})[日號]$/)) ? real((ref || today).getFullYear(), (ref || today).getMonth() + 1, +m[1]) : null;
    };
    // 寫法對、但那天不存在時說明原因，例如「2027 年 2 月沒有 29 日」；其他情況是空字串
    const never = text => { const s = String(text ?? '').replace(/\s/g, '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)), m = s.match(/^(\d{4})(\d{2})(\d{2})$/) || s.match(/^(?:(\d{4})[/年.-])?(\d{1,2})[/月.-](\d{1,2})[日號]?$/); if (!m) return ''; const [y, k, d] = [m[1], +m[2], +m[3]]; return k < 1 || k > 12 ? `沒有 ${k} 月` : (y ? real(+y, k, d) : real(2000, k, d)) ? '' : `${y ? `${+y} 年 ` : ''}${k} 月沒有 ${d} 日`; };
    // 某個時區的時鐘在那一刻快世界時多少分鐘；wall 把當地時間換成時刻，夏令時間切換那天可能是零個或兩個
    const clock = {}, shift = (ms, zone) => { const f = clock[zone] ||= new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }), o = Object.fromEntries(f.formatToParts(ms).map(p => [p.type, +p.value])); return Math.round((Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - Math.floor(ms / 1000) * 1000) / 6e4); };
    const wall = (y, mo, d, h, mi, s, zone) => { const u = Date.UTC(y, mo - 1, d, h, mi, s); return [...new Set([shift(u - 864e5, zone), shift(u + 864e5, zone)])].map(o => u - o * 6e4).filter(t => t + shift(t, zone) * 6e4 === u).sort((a, b) => a - b); }, offset = n => `${n < 0 ? '-' : '+'}${String(Math.floor(Math.abs(n) / 60)).padStart(2, '0')}:${String(Math.abs(n) % 60).padStart(2, '0')}`;
    // hear('晚上12點') 回傳 { time: [時, 分, 秒], next, why }：看得懂 930、14:35、9:5、下午2:30、2:30pm、3點半；next 是已經到了隔天，why 是有兩種意思、要請人寫清楚的原因，這時 time 是 null
    const hear = text => {
      const no = { time: null, next: false, why: '' }, s = String(text ?? '').replace(/\s/g, '').replace(/[０-９：]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)).toLowerCase(), m = s.match(/^(凌晨|早上|上午|中午|下午|晚上)?(.+?)(am|pm)?$/); if (!m) return no; const t = m[2]; let k, v;
      if (/^\d{1,6}$/.test(t)) { const n = t.length; v = n < 3 ? [t] : n % 2 ? [t[0], t.slice(1, 3), t.slice(3)] : [t.slice(0, 2), t.slice(2, 4), t.slice(4)]; } else if (k = t.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?$/)) v = k.slice(1); else if (k = t.match(/^(\d{1,2})[點時](?:(半)|(\d{1,2})分?(?:(\d{1,2})秒)?)?$/)) v = [k[1], k[2] ? 30 : k[3], k[4]]; else return no;
      let [h, i, c] = [0, 1, 2].map(n => +(v[n] || 0)), next = false; const w = m[1] || m[3]; if (h > 23 || i > 59 || c > 59) return no;
      if (/凌晨|早上|上午|am/.test(w)) { if (h > 12) return no; h %= 12; } else if (/下午|pm/.test(w)) { if (h < 12) h += 12; }
      else if (w === '中午') { if (h < 3) h += 12; else if (h < 11 || h > 14) return no; }
      else if (w === '晚上') { const at = `${h}${i ? `:${String(i).padStart(2, '0')}` : ' 點'}`; if (h && h < 5) return { ...no, why: `「晚上 ${at}」是凌晨還是下午？寫成「凌晨${at.replace(' ', '')}」或「${h + 12}:${String(i).padStart(2, '0')}」` }; if (h > 12 && h < 17) return no; if (!(h % 12)) { h = 0; next = true; } else if (h < 12) h += 12; }
      return { time: [h, i, c], next, why: '' };
    }, time = text => hear(text).time;
    const clock2 = ([h, m, s], { seconds = false, twelve = false } = {}) => { const p = n => String(n).padStart(2, '0'); return `${twelve ? `${h < 12 ? '上午' : '下午'} ` : ''}${p(twelve ? h % 12 || 12 : h)}:${p(m)}${seconds ? `:${p(s)}` : ''}`; };
    return { at, add, day, monday, iso, real, read, never, hear, time, clock: clock2, shift, wall, offset, WEEK, long: d => `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日，星期${'日一二三四五六'[d.getDay()]}` };
  })();
  Object.assign(Curio, { dates, beat, beats, undos, found, sure, addr, num, short, unit, ticks, sync, icon, swap, steady, room, reveal, recede, legible, clip, lasted, waiting, buffering, md, mend, writer, MD, thru, keyed: () => keyed, light, place, grow, move, drag, mover, FOUR, step, spring, flow, morph, turn, group, digits, tidy, spacing, shift, fling, swiped, rubber, notch, refract, look, LOOKS });
})();
