// 共用工具：動畫迴圈、WebGL 畫布、顏色轉換。每個效果都需要先載入這個檔案。
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  let idleSheet = null;
  try {
    idleSheet = new CSSStyleSheet();
    // 中文標點不放在行首；太長的英文單字會斷開，不撐破外框
    idleSheet.replaceSync(':host{line-break:strict;overflow-wrap:anywhere}.nopic{box-sizing:border-box;display:grid;place-content:center;justify-items:center;gap:4px;width:100%;height:100%;padding:8px;overflow:hidden;background:#3a3f4b;color:#e4e8f0;font-size:14px;line-height:1.4;text-align:center;border-radius:inherit}.nopic>span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nopic{grid-template-columns:minmax(0,1fr)}.nopic>svg.lost{position:static;width:48px;height:36px;background:none}.nopic>button{min-width:44px;min-height:44px;margin-top:4px;padding:0 16px;border:1px solid rgb(255 255 255/.4);border-radius:12px;background:none;color:inherit;font:inherit;cursor:pointer}:host([data-idle]),:host([data-idle]) *,:host([data-idle]) *::before,:host([data-idle]) *::after{animation-play-state:paused!important}');
  } catch {}

  // 只在看得到且未處於靜止預覽時跑；靜止或減少動態時仍會畫出一張靜態首幀
  // draw 回傳 false 表示畫面已經不動了，停下來等下一次 wake()
  function loop(host, draw) {
    let visible = false, raf = 0, last = 0, time = 8;
    const paused = () => host.hasAttribute('data-idle');
    const tick = now => {
      raf = 0;
      // 剛喚醒時，畫面的時間戳會比記下的時間早一點，不能讓時間倒退
      const dt = paused() ? 0 : Math.max(0, Math.min(0.05, (now - last) / 1000 || 0));
      last = now; time += dt;
      if (draw(time, dt) !== false && visible && !calm.matches && !paused()) raf = requestAnimationFrame(tick);
    };
    const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const io = new IntersectionObserver(e => { visible = e.at(-1).isIntersecting; if (visible) wake(); });
    const ro = new ResizeObserver(wake);
    const mo = new MutationObserver(() => { if (visible && !paused()) wake(); });
    io.observe(host); ro.observe(host); mo.observe(host, { attributes: true, attributeFilter: ['data-idle'] }); calm.addEventListener('change', wake);
    return { wake, stop() { visible = false; cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect(); mo.disconnect(); calm.removeEventListener('change', wake); } };
  }

  // 全畫面片段著色器；uniform 依長度自動選擇型別
  function shader(canvas, frag, maxDpr = 1.5, { alpha = false, deriv = false } = {}) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha });
    if (!gl) return null;
    if (deriv && !gl.getExtension('OES_standard_derivatives')) return null;
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, (deriv ? '#extension GL_OES_standard_derivatives:enable\n' : '') + 'precision highp float;uniform vec2 res;uniform float t;' + frag));
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const cache = {};
    return {
      gl,
      draw(values) {
        const dpr = Math.min(maxDpr, devicePixelRatio || 1);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
        for (const [name, v] of Object.entries({ res: [w, h], ...values })) {
          const at = cache[name] ??= gl.getUniformLocation(prog, name);
          if (typeof v === 'number') gl.uniform1f(at, v); else gl[`uniform${Math.min(4, v.length)}fv`](at, v);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      free() { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    };
  }

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const rgb = hex => { let h = String(hex).replace('#', ''); if (h.length < 5) h = [...h].map(c => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255].map(x => x / 255); };
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  // 這個元件現在是不是淺色；light dark 都寫時看系統設定
  const light = el => { const s = getComputedStyle(el).colorScheme; return s.includes('dark') ? s.includes('light') && !matchMedia('(prefers-color-scheme: dark)').matches : s.includes('light'); };
  // 使用者給的顏色與連結：不是顏色、會讀外部檔案或會執行程式的，換成 d 或空字串
  const tone = (c, d) => typeof c === 'string' && CSS.supports('color', c) && !/url|image|src|[\\"'<>]/i.test(c) ? c : d;
  const link = u => { const s = String(u ?? ''); return /^(https?|mailto|tel):|^[^:/?#]*([/?#]|$)/i.test(s.replace(/[\0- ]/g, '')) ? s : ''; };
  // 內建圖示，任何要圖示的地方可以寫名字，也可以直接給 24×24 的 path
  const GLYPH = { sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4', moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z', home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', folder: 'M3 7h7l2 2h9v10H3z', chat: 'M4 5h16v11H10l-5 4v-4H4z', settings: 'M5 8h14M5 16h14M9 5v6M15 13v6', search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM20 20l-4.7-4.7', plus: 'M12 5v14M5 12h14', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-4 3-6 7-6s7 2 7 6', bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', mail: 'M4 6h16v12H4zM4 7l8 6 8-6', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4', music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z', camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3', link: 'M9 15l6-6M10 7l2-2a4 4 0 0 1 6 6l-2 2M14 17l-2 2a4 4 0 0 1-6-6l2-2', edit: 'M4 20l1-5L16 4l4 4L9 19z', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', download: 'M12 4v10M8 10l4 4 4-4M4 17v3h16v-3', upload: 'M12 16V5M7 10l5-5 5 5M5 19h14', bookmark: 'M7 4h10v16l-5-4-5 4z', star: 'M12 4l2.500 5.200 5.700.7-4.200 3.900 1.100 5.600L12 16.600l-5.100 2.800L8 13.800 3.800 9.900l5.700-.7z', heart: 'M12 20s-8-4.600-8-10.400A4.400 4.400 0 0 1 12 7a4.400 4.400 0 0 1 8 2.600C20 15.400 12 20 12 20z', calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', chart: 'M5 20V10M12 20V4M19 20v-7', check: 'm5 12 5 5L20 7', file: 'M6 3h8l4 4v14H6zM14 3v4h4', cart: 'M3 5h3l2 10h10l2-7H7M9 20h.01M17 20h.01', info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8h.01', dot: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', play: 'M8 5.500v13l11-6.500z', pause: 'M9 6v12M15 6v12', prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', close: 'M6 6l12 12M18 6 6 18', refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6' };
  // 左右或上下不對稱的圖形，照框置中看起來會偏；這裡是重心要移多少，單位是 24 格。用名字取圖示就會套用
  const NUDGE = { moon: [0.7, -0.6], home: [0, -1], folder: [0.2, -0.7], chat: [0.1, 0.1], bell: [0, -0.9], music: [-0.2, -0.2], camera: [0, -0.2], download: [0, -2.2], upload: [0, -0.2], chart: [0.4, -1.2], cart: [0, 0.3], left: [1, 0], right: [-0.9, 0], up: [0, 1], down: [0, -0.9], refresh: [-0.1, 0.3] };
  const NAMED = new Map(Object.entries(GLYPH).map(([k, d]) => [d, k])), nudge = d => NUDGE[d] || NUDGE[NAMED.get(d)] || [0, 0];
  const path = d => GLYPH[d] || esc(d || GLYPH.dot);
  // 有網址就用圖片，沒有就用後面給的替代圖。網址也可以給 { src, small, w, h, color }：w、h 先佔好位置，small 是放大當底的小圖，沒有小圖就先鋪 color
  // 載不到時換成替代圖；沒有替代圖就顯示說明文字，放得下時多一顆「重試」，恢復連線也會自己再試
  const LOST = `<svg class="lost" viewBox="0 0 48 36" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#3a3f4b" d="M0 0h48v36H0z"/><path transform="translate(15 9) scale(.75)" fill="none" stroke="#aab1bf" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${GLYPH.image}"/></svg>`;
  const pic = (src, alt, other = '') => {
    const o = src && typeof src === 'object' ? src : { src }, low = /^data:image\//i.test(o.small) ? o.small : link(o.small), bg = `background:${tone(o.color, 'color-mix(in srgb,currentColor 12%,transparent)')}${low ? ` url(&#34;${esc(low.replace(/[()\\"'\s]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')))}&#34;) center/cover` : ''}`;
    return o.src ? `<img src="${esc(o.src)}" alt="${esc(alt || '')}" ${o.w > 0 && o.h > 0 ? `width="${+o.w}" height="${+o.h}"` : ''} data-other="${esc(other)}" style="${bg}" draggable="false" loading="lazy" decoding="async">` : other;
  };
  // 慢慢載到的圖從模糊變清楚；快取裡的、這一頁出現過的直接顯示
  const known = new Set(), got = ({ target: e }) => { if (e.localName !== 'img' || !('other' in e.dataset)) return; const t = performance.getEntriesByName(e.currentSrc).at(-1), slow = !known.has(e.currentSrc) && t?.duration > 60; known.add(e.currentSrc); const done = () => { e.style.background = ''; }; if (!slow || calm.matches) return done(); e.animate([{ filter: 'blur(14px)' }, { filter: 'blur(0)' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = done; };
  const broken = new Map(), retry = node => { const img = broken.get(node); broken.delete(node); if (img && node.isConnected) node.replaceWith(img); };
  addEventListener('online', () => [...broken.keys()].forEach(retry));
  const lost = ({ target: e }) => {
    if (e.localName !== 'img' || !('other' in e.dataset)) return; const t = document.createElement('template'), w = e.offsetWidth, h = e.offsetHeight, roomy = !e.dataset.other && e.alt && w >= 72 && h >= 56, again = roomy && w >= 120 && h >= 110 && !e.closest('button,a,[role=button],[role=option],[aria-hidden=true]'), out = getComputedStyle(e).position === 'absolute', img = e.cloneNode(); t.innerHTML = e.dataset.other || LOST;
    for (const c of t.content.children) for (const k of e.classList) c.classList.add(k); const s = t.content.firstElementChild; if (e.alt && s?.localName === 'svg') { s.removeAttribute('aria-hidden'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', e.alt); } let node = s;
    if (roomy) { node = document.createElement('span'); node.className = 'nopic'; node.style.cssText = `${out ? 'position:absolute;inset:0' : `aspect-ratio:${w}/${h}`}`; const text = document.createElement('span'); text.textContent = e.alt; text.setAttribute('aria-hidden', 'true'); node.append(s, text); if (again) { const b = document.createElement('button'); b.type = 'button'; b.textContent = '重試'; b.setAttribute('aria-label', `重新載入「${e.alt}」`); b.onclick = v => { v.stopPropagation(); retry(node); }; node.append(b); } }
    for (const k of broken.keys()) if (!k.isConnected) broken.delete(k); if (node) broken.set(node, img); e.replaceWith(node?.className === 'nopic' ? node : t.content);
  };
  const define = (tag, cls) => {
    if (customElements.get(tag)) return;
    // kept 是元件自己會處理的屬性，其餘由這裡代勞
    const o = cls.observedAttributes || []; cls.kept = new Set(o); Object.defineProperty(cls, 'observedAttributes', { value: [...new Set([...o, 'disabled', 'why', ...(cls.form ? ['required', 'readonly'] : [])])] });
    if (cls.form) { cls.formAssociated = true; Object.defineProperties(cls.prototype, Object.getOwnPropertyDescriptors(FIELD)); }
    customElements.define(tag, cls);
  };

  // 放進 <form> 的元件：static form 是「元件 => 目前的值」。字串與數字用 name 送出；陣列送出多筆；
  // 物件的每一項用 name_鍵 送出；null 不送。元件可以在 mount 裡設 this.flaw = () => 錯誤說明，值有問題時擋下送出；
  // 值不只是 value 屬性的元件，另外設 this.fill = 值 => 畫面換成這個值，寫 el.value 時會用到
  const blank = v => v === null || v === undefined || v === '' || (typeof v === 'object' && !(v instanceof Blob) && Object.values(v).every(blank));
  const FIELD = {
    get value() { return this.mounted ? this.constructor.form(this) : this.getAttribute('value'); },
    set value(v) { if (!this.mounted) { this.want = [v]; return; } if (this.fill) this.fill(v); else this.setAttribute('value', blank(v) ? '' : Array.isArray(v) ? v.join(',') : v); this.tally(); },
    // 真的在表單裡用，不是示範：沒給值就是空的
    get real() { return this.hasAttribute('name') || this.hasAttribute('form') || !!this.closest('form'); },
    get name() { return this.getAttribute('name') ?? ''; }, set name(v) { this.setAttribute('name', v); },
    get required() { return this.hasAttribute('required'); }, set required(v) { this.toggleAttribute('required', !!v); },
    get form() { return this.internals.form; },
    get validity() { return this.internals.validity; }, get validationMessage() { return this.internals.validationMessage; }, get willValidate() { return this.internals.willValidate; },
    checkValidity() { this.tally(); return this.internals.checkValidity(); }, reportValidity() { this.tally(); return this.internals.reportValidity(); },
    // 第一個可以操作的東西，錯誤提示會指著它
    door() { return [...this.root.querySelectorAll('input:not([type=hidden]),textarea,select,button,[tabindex="0"]')].find(e => !e.disabled && e.offsetWidth && !e.closest('[popover],dialog')); },
    focus(o) { const d = this.door(); if (d) d.focus(o); else HTMLElement.prototype.focus.call(this, o); },
    tally() {
      if (!this.mounted) return; const v = this.value, n = this.name, I = this.internals, none = blank(v);
      if (v === null || v === undefined) I.setFormValue(null);
      else if (typeof v === 'object') { const f = new FormData(); if (n) for (const [k, x] of Object.entries(v)) for (const y of [x].flat()) if (y !== null && y !== undefined) f.append(Array.isArray(v) ? n : `${n}_${k}`, y instanceof Blob ? y : String(y)); I.setFormValue(f); }
      else I.setFormValue(String(v));
      const label = this.getAttribute('label'), why = locked(this) ? '' : this.required && none ? `${label ? `「${label}」` : '這一欄'}還沒填` : this.flaw?.() || '', d = why && this.door();
      if (why) I.setValidity(none && this.required ? { valueMissing: true } : { customError: true }, why, ...(d ? [d] : [])); else { I.setValidity({}); I.states?.delete('bad'); }
    },
    formAssociatedCallback() { this.tally(); },
    formDisabledCallback(off) { if (this.constructor.kept.has('disabled')) this.inert = off && !this.hasAttribute('disabled'); else if (this.mounted) settle(this); },
    // 回到一開始寫在標籤上的樣子
    formResetCallback() { if (!this.first) return; this.want = null; for (const k of this.constructor.observedAttributes) { const v = this.first.get(k); if (v === undefined) this.removeAttribute(k); else if (v !== this.getAttribute(k)) this.setAttribute(k, v); } this.internals.states?.delete('bad'); if (this.mounted) { this.clean(); this.setup(); } },
    formStateRestoreCallback(v) { if (typeof v === 'string' && this.constructor.observedAttributes.includes('value')) this.setAttribute('value', v); }
  };
  // 每個元件都有的狀態：disabled 停用；why 寫停用或唯讀的原因與怎麼解除，會顯示在下面，鍵盤停得到、讀螢幕軟體也會念；readonly 唯讀，看得清楚、選得起來、可以複製，也照樣送出
  const TYPE = 'input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=color],[type=button]),textarea,[contenteditable]', ROLES = '[role=checkbox],[role=combobox],[role=listbox],[role=radiogroup],[role=slider],[role=spinbutton],[role=switch],[role=textbox],[role=grid],input[type=checkbox]';
  const locked = el => !!el.internals && el.hasAttribute('readonly') && !el.constructor.kept.has('readonly') && !el.matches(':disabled');
  const LOCK = '<svg viewBox="0 0 24 24" aria-label="唯讀" role="img" style="width:15px;height:15px;margin-inline-end:6px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3"/></svg>';
  const settle = el => {
    const off = el.internals ? el.matches(':disabled') : el.hasAttribute('disabled'), ro = locked(el), why = (el.hasAttribute('disabled') || ro) && el.getAttribute('why') || (ro ? '唯讀' : ''); let note = [...el.root.children].find(c => c.className === 'why');
    if (!el.constructor.kept.has('disabled')) for (const c of el.root.children) if (c !== note && c.localName !== 'style' && (off || c.hasAttribute('data-off'))) { c.inert = off; c.toggleAttribute('data-off', off); c.style.opacity = off ? .5 : ''; }
    if (why && !note) { note = document.createElement('div'); note.attachShadow({ mode: 'open' }); note.className = 'why'; note.tabIndex = 0; note.setAttribute('role', 'note'); note.style.cssText = 'display:block;margin-top:8px;font:14px/1.5 system-ui,sans-serif;color:var(--mu,inherit)'; el.root.append(note); }
    if (note) { note.hidden = !why; note.shadowRoot.innerHTML = `${ro ? LOCK : ''}<span>${esc(why)}</span>`; }
    if (ro || el.wasLocked) { for (const i of el.root.querySelectorAll('input,textarea')) i.readOnly = ro; for (const n of el.root.querySelectorAll(ROLES)) ro ? n.setAttribute('aria-readonly', 'true') : n.removeAttribute('aria-readonly'); for (const b of el.root.querySelectorAll('button:not([data-see])')) ro ? b.setAttribute('aria-description', '唯讀') : b.removeAttribute('aria-description'); el.wasLocked = ro; el.onlock?.(ro); }
  };
  // 唯讀時先攔下會改內容的動作；移動游標、選取、複製、Tab 照常。只是換個月份、翻頁看的按鈕加上 data-see 就照樣能按
  const guard = el => {
    const on = (types, fn) => types.forEach(t => el.root.addEventListener(t, e => { if (locked(el)) fn(e, e.target instanceof Element && e.target.matches(TYPE)); }, true)), stop = (e, hard) => { if (hard && e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); };
    on(['beforeinput', 'paste', 'cut', 'drop', 'dragstart'], e => stop(e, true)); on(['pointerdown', 'mousedown', 'touchstart', 'wheel', 'dblclick'], e => stop(e)); on(['click'], e => { if (!e.target.closest?.('a[href],[data-see]')) stop(e, true); });
    on(['keydown'], (e, text) => { const k = e.key; if (k === 'Tab' || k === 'Escape' || e.target.closest?.('[data-see]')) return; stop(e, !text && !e.ctrlKey && !e.metaKey && (k === 'Enter' || k === ' ' || k.startsWith('Arrow') || k === 'Home' || k === 'End' || k === 'Delete' || k === 'Backspace' || k.startsWith('Page'))); });
    on(['focusin'], (e, text) => { if (text) e.target.readOnly = true; });
    on(['copy'], (e, text) => { if (text || String(getSelection())) return; const v = el.value; e.clipboardData?.setData('text/plain', (v && typeof v === 'object' ? Object.values(v).flat() : [v]).filter(x => !blank(x)).join('、')); e.preventDefault(); });
  };
  const field = el => {
    el.internals = el.attachInternals(); guard(el);
    for (const t of ['input', 'change', 'click']) el.root.addEventListener(t, () => el.tally());
    // 瀏覽器只把焦點給能聚焦的元素；送出被擋下時讓外層能聚焦，轉交給裡面第一個可操作的東西，離開時還原
    el.addEventListener('invalid', () => { el.internals.states?.add('bad'); el.complain?.(); if (el.hasAttribute('tabindex')) return; el.tabIndex = 0; el.addEventListener('focus', () => { if (!el.root.activeElement) el.focus(); }, { once: true }); const back = e => { if (e.relatedTarget === el || el.root.contains(e.relatedTarget)) return; el.removeEventListener('focusout', back); el.removeAttribute('tabindex'); }; el.addEventListener('focusout', back); });
    // 點 <label> 時，瀏覽器會對外層補一次點擊，座標還是標籤上的那一點
    el.addEventListener('click', e => { if (e.composedPath()[0] !== el) return; const r = el.getBoundingClientRect(); if (!e.detail || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { const d = el.door(); if (d?.role === 'switch') d.click(); el.focus(); } });
    el.root.addEventListener('keydown', e => { el.onward?.(e); if (e.key === 'Enter' && !e.defaultPrevented && !typing(e) && el.internals.form && e.target.matches('input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=color])') && !e.target.closest('[popover],dialog')) el.internals.form.requestSubmit(); });
  };
  // 輸入法組字中。較舊的 Safari 在選字的 Enter 之前就結束組字，只剩 keyCode 229 看得出來
  const typing = e => e.isComposing || e.keyCode === 229;

  // 效果元件的基底：處理 Shadow DOM、屬性預設值、掛載與清理
  class Effect extends HTMLElement {
    constructor() { super(); this.root = this.attachShadow({ mode: 'open' }); if (idleSheet) this.root.adoptedStyleSheets = [idleSheet]; this.root.addEventListener('error', lost, true); this.root.addEventListener('load', got, true); if (this.constructor.form) field(this); }
    num(name, fallback) { const v = parseFloat(this.getAttribute(name)); return Number.isFinite(v) ? v : fallback; }
    str(name, fallback) { return name === 'text' && this.text !== undefined ? String(this.text) : this.getAttribute(name) ?? fallback; }
    // 在頁面上搬動位置時保留狀態；真的移除才清理
    connectedCallback() {
      if (this.mounted) return;
      // 元件定義之前就設好的屬性，補走一次 setter
      for (const k of this.internals ? [...LIVE, 'value'] : LIVE) if (Object.hasOwn(this, k)) { const v = this[k]; delete this[k]; this[k] = v; }
      if (!this.inline() && document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { if (this.isConnected && this.inline()) this.redraw(); }, { once: true });
      if (this.internals) this.first ??= new Map([...this.attributes].map(a => [a.name, a.value]));
      this.setup();
    }
    // 用 template 解析：外層有 <form> 時，直接寫 innerHTML 會丟掉元件自己的 <form>
    setup() { const h = this.constructor.html, t = document.createElement('template'); t.innerHTML = typeof h === 'function' ? h(this) : h; this.root.replaceChildren(t.content); this.mount(); this.mounted = true; if (this.internals) this.begin(); if (this.hasAttribute('disabled') || this.hasAttribute('readonly') || this.internals && this.matches(':disabled')) settle(this); }
    // 寫在 value 屬性、但元件沒有這個屬性的值（例如驗證碼），以及建立前就用程式寫好的值
    begin() { const o = this.constructor.observedAttributes; const w = this.want; this.want = null; if (w) { this.value = w[0]; this.want = null; } else if (this.fill && this.hasAttribute('value') && !o.includes('value') && !o.includes('checked')) this.fill(this.getAttribute('value')); this.tally(); }
    // 讀標籤裡的 <script type="application/json">，可以寫 items、data、labels、text；JS 設過的優先
    inline() {
      const s = this.querySelector(':scope > script[type="application/json"]'); if (!s) return false;
      // 資料標籤不佔用插槽，只有它的時候照樣顯示預設內容
      s.slot = 'curio-data'; if (this.children.length === 1 && ![...this.childNodes].some(n => n.nodeType === 3 && n.data.trim())) this.replaceChildren(s);
      try { const o = JSON.parse(s.textContent); for (const k of LIVE) if (k in o && this[k] === undefined) this['_' + k] = o[k]; } catch (e) { console.error(`<${this.localName}> 的 JSON 格式有誤`, e); }
      return true;
    }
    // 換資料後重畫；同一輪改好幾樣也只畫一次
    redraw() { if (!this.mounted || this.due) return; this.due = true; queueMicrotask(() => { this.due = false; if (this.isConnected && this.mounted) { this.clean(); this.setup(); } }); }
    disconnectedCallback() { queueMicrotask(() => { if (!this.isConnected && this.mounted) this.clean(); }); }
    clean() { this.mounted = false; this.anim?.stop(); this.fx?.free?.(); this.anim = this.fx = null; }
    attributeChangedCallback(name) { if (!this.mounted) return; if (this.constructor.kept.has(name)) this.update?.(); if (name === 'disabled' || name === 'why' || name === 'readonly') settle(this); this.tally?.(); }
    emit(name, detail) { this.tally?.(); this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true })); }
  }
  const LIVE = ['items', 'data', 'labels', 'text'];
  for (const k of LIVE) Object.defineProperty(Effect.prototype, k, { configurable: true, get() { return this['_' + k]; }, set(v) { this['_' + k] = v; this.redraw(); } });
  window.Curio = { loop, shader, clamp, rgb, define, Effect, calm, esc, light, tone, link, path, pic, typing, GLYPH, nudge };
})();
