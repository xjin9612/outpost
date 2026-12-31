// <curio-tabs options="總覽,活動,…" value="總覽">  分頁；look 選款式（looks/tabs/）；disabled 寫停用的名稱；有款式時另外支援 icons、badges、busy；el.items = [[名稱, { icon, badge, disabled, busy }], …] 或 [[名稱, icon, badge, state], …]；放不下時收進「更多」，選中的永遠留在外面；加 url="tab" 時選中的寫進網址；事件 change（detail: { value }）
Curio.ui('tabs', {
  props: { options: '總覽,最近活動,成員管理,帳單,通知設定,串接', value: '總覽', disabled: '', busy: '', icons: '', badges: '' },
  css: `:host{--w:520px}.t{position:relative;display:flex;border-bottom:1px solid var(--ln)}.t button:focus-visible{outline-offset:-3px}.t button{min-width:44px}.t button:hover{background:var(--hover)}.t button{font:600 14px var(--font);padding-inline:20px;flex:none;max-width:calc(100% - 72px);overflow:hidden;text-overflow:ellipsis;height:44px;padding:0 12px;border:0;background:none;white-space:nowrap;color:var(--mu);border-radius:12px 12px 0 0;transition:color .16s}.t :disabled{opacity:.45;cursor:not-allowed}.t [aria-selected=true]{color:var(--ink);-webkit-text-stroke:.35px}.t>i{position:absolute;pointer-events:none;bottom:-1px;left:0;height:3px;border-radius:3px;background:var(--ac);transition:translate .16s var(--ez),width .16s var(--ez)}.more{margin-inline-start:auto}.p{padding:16px 4px 4px;min-height:62px}.m button{display:block;width:100%;min-width:150px;height:44px;padding:0 16px;border:0;border-radius:12px;background:none;text-align:start}.m button:hover,.m button:focus-visible{background:var(--sf2);outline-offset:-3px}
/* 有款式時的骨架：只管排版、位置變數與溢出收合，外觀與過渡交給款式。「更多」選單的底、字、框、指到的底與字、圓角、內距、陰影是 --pb、--pt、--pl、--ph、--pi、--pr、--pp、--ps */
:host([look]){display:block;width:100%;max-width:100%}.k{position:relative;width:100%}.bar{position:relative;display:flex;align-items:stretch;width:100%;max-width:100%;--ix:0px;--iw:0px;--ih:44px}.rail{display:contents}.tb{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;min-height:44px;padding:0 16px;border:0;background:none;color:inherit;font-size:15px;font-weight:550;line-height:1.25;white-space:nowrap;flex:none;touch-action:manipulation;user-select:none;-webkit-user-select:none}.tb:disabled{cursor:not-allowed}.tb[aria-busy=true]{cursor:progress}.tb .ic{display:grid;flex:none}.tb .ic svg{width:17px;height:17px}.tb .ic[hidden]{display:none}.tb .tx{display:inline-block}.tb .bg{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 8px;border-radius:99px;font-size:12px;font-weight:650;font-variant-numeric:tabular-nums;line-height:1}.tb .bg[hidden]{display:none}.tb .sp{width:12px;height:12px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;flex:none}.tb .sp[hidden]{display:none}.tb[aria-busy=true] .sp{animation:tb-spin .75s linear infinite}@keyframes tb-spin{to{transform:rotate(1turn)}}.ind{position:absolute;left:0;top:0;pointer-events:none;z-index:0}.k .more{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:44px;min-height:44px;padding:0 12px;margin-inline-start:auto;border:0;background:none;color:inherit;font-size:14px;font-weight:600;white-space:nowrap;flex:none}.k .more[hidden]{display:none}.pop{padding:var(--pp,6px);min-width:168px;max-width:calc(100vw - 16px);border:1px solid var(--pl,color-mix(in srgb,var(--tint) 26%,transparent));border-radius:var(--pr,16px);color:var(--pt,var(--ink));background:var(--pb,#1b1c22);-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:0 2px 4px rgb(0 0 0/.12),0 14px 30px -6px var(--ps,rgb(0 0 0/.5))}.pop button{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-height:44px;padding:0 12px;border:0;border-radius:calc(var(--pr,16px) - 6px);background:none;color:inherit;text-align:start;white-space:nowrap}.pop button:hover:enabled,.pop button:focus-visible{color:var(--pi,var(--pt));background:var(--ph,color-mix(in srgb,var(--tint) 16%,transparent));outline-offset:-2px;outline-color:currentColor}.pop button:disabled{opacity:.55;cursor:not-allowed}.empty{padding:12px 4px;font-size:14px;opacity:.7}`,
  html: el => el.skin
    ? `<div class="k"><div class="bar"><div class="rail" role="tablist" aria-label=""></div><span class="ind" aria-hidden="true"></span><button class="more" type="button" aria-haspopup="menu" aria-expanded="false" hidden>更多</button></div><div class="pop" popover="auto" role="menu" aria-label=""></div><span class="sr" id="ts-sr" role="status" aria-live="polite"></span></div>`
    : `<div class="t"><div role="tablist" aria-label="" style="display:contents"></div><button class="more" type="button" aria-haspopup="menu">更多</button><i></i></div><div hidden class="p" role="tabpanel" id="p" tabindex="0"></div><div class="m" popover role="menu" aria-label=""></div>`,
  mount() {
    this.$('[role=tablist]').setAttribute('aria-label',t('backup'));this.$('.more').textContent=t('more');this.$('[role=menu]').setAttribute('aria-label',t('more'));const start = this.p('value'), names = () => Array.isArray(this.items) ? this.items.map(x => String([x].flat()[0] ?? '').trim()) : this.p('options').split(',').map(s => s.trim()), dead = v => this.p('disabled').split(',').map(s => s.trim()).includes(v);
    const keep = Curio.addr(this, [''], v => { const to = names().includes(v['']) && !dead(v['']) ? v[''] : start; if (to !== this.p('value')) { this.setAttribute('value', to); queueMicrotask(() => this.emit('change', { value: to })); } });
    this.listen(this, 'change', e => { if (e.target === this) keep({ '': e.detail.value === start ? null : e.detail.value }); });
    if (!this.skin) {
      const box = this.$('.t'), list = this.$('[role=tablist]'), more = this.$('.more'), m = this.$('.m'); let was = false;
      this.lay = () => {
        const all = this.list, v = all.includes(this.p('value')) ? this.p('value') : all[0], had = this.root.activeElement?.role === 'tab';
        list.innerHTML = all.map(x => `<button type="button" role="tab" aria-controls="p" aria-selected="${x === v}" tabindex="${x === v ? 0 : -1}" ${this.off.has(x) ? 'disabled' : ''}>${Curio.esc(x)}</button>`).join('');
        const T = [...list.children], room = box.clientWidth; more.hidden = false; const mw = more.offsetWidth;
        let sum = T.reduce((a, b) => a + b.offsetWidth, 0); const hide = [];
        if (sum > room) { sum += mw; for (let i = T.length - 1; i > 0 && sum > room; i--) if (all[i] !== v) { sum -= T[i].offsetWidth; T[i].hidden = true; hide.unshift(all[i]); } }
        more.hidden = !hide.length; m.innerHTML = hide.map(x => `<button type="button" role="menuitem" ${this.off.has(x) ? 'disabled' : ''}>${Curio.esc(x)}</button>`).join('');
        const on = T[all.indexOf(v)], bar = this.$('.t>i');
        if (on) { bar.style.width = on.offsetWidth - 26 + 'px'; bar.style.translate = on.offsetLeft + 13 + 'px'; }
         this.$('.p').setAttribute('aria-label', v);
        if (had && on) on.focus();
      };
      const pick = v => { this.setAttribute('value', v); this.emit('change', { value: v }); };
      list.onclick = e => { const b = e.target.closest('button'); if (b) { b.focus(); pick(b.textContent); } };
      list.onkeydown = e => { const T = [...list.children].filter(b => !b.hidden && !b.disabled), n = Curio.step(e, T.indexOf(e.target), T.length); if (n !== undefined) pick(T[n].textContent); };
      more.onpointerdown = () => { was = m.matches(':popover-open'); };
      more.onclick = () => { if (was) { was = false; return; } Curio.place(more, m); m.querySelector(':enabled')?.focus(); };
      m.onclick = e => { const b = e.target.closest('button'); if (b) { m.hidePopover(); pick(b.textContent); list.querySelector('[aria-selected=true]')?.focus(); } };
      m.onkeydown = e => { const L = [...m.children].filter(b => !b.disabled), n = Curio.step(e, L.indexOf(e.target), L.length); if (n !== undefined) L[n].focus(); };
      let w = 0; const ro = new ResizeObserver(() => { if (box.clientWidth !== w) { w = box.clientWidth; this.lay(); } }); ro.observe(box); this.ends.push(() => ro.disconnect());
      return;
    }

    // 有款式時的實作：僅在清單結構變更時重建按鈕，切換 value／disabled／busy 皆原地更新以維持過渡與焦點
    const bar = this.$('.bar'), rail = this.$('.rail'), more = this.$('.more'), pop = this.$('.pop'), sr = this.$('#ts-sr');
    const esc = Curio.esc;
    let wasOpen = false, structKey = null, items = [], tabs = [];

    const splitAttr = name => this.p(name).split(',').map(s => s.trim()).filter(Boolean);
    const readItems = () => {
      const disSet = new Set(splitAttr('disabled'));
      const busySet = new Set(splitAttr('busy'));
      const rawIcons = this.p('icons').split(',').map(s => s.trim());
      const rawBadges = this.p('badges').split(',').map(s => s.trim());
      if (Array.isArray(this.items)) {
        return this.items.map(entry => {
          if (Array.isArray(entry)) {
            const name = String(entry[0] ?? '').trim();
            if (entry[1] && typeof entry[1] === 'object') {
              const o = entry[1];
              return { name, icon: String(o.icon ?? ''), badge: String(o.badge ?? ''), disabled: !!o.disabled || disSet.has(name), busy: !!o.busy || busySet.has(name) };
            }
            const state = String(entry[3] ?? '');
            return {
              name,
              icon: String(entry[1] ?? ''),
              badge: entry[2] !== undefined && entry[2] !== null ? String(entry[2]) : '',
              disabled: state === 'off' || state === 'disabled' || disSet.has(name),
              busy: state === 'busy' || busySet.has(name)
            };
          }
          const name = String(entry ?? '').trim();
          return { name, icon: '', badge: '', disabled: disSet.has(name), busy: busySet.has(name) };
        }).filter(x => x.name);
      }
      return this.p('options').split(',').map(s => s.trim()).filter(Boolean).map((name, i) => ({
        name,
        icon: rawIcons[i] || '',
        badge: rawBadges[i] || '',
        disabled: disSet.has(name),
        busy: busySet.has(name)
      }));
    };

    const placeInd = () => {
      const cur = items.find(x => x.name === this.curVal);
      const on = cur ? tabs[items.indexOf(cur)] : null;
      if (!on || on.hidden) {
        bar.style.setProperty('--iw', '0px');
        return;
      }
      bar.style.setProperty('--ix', on.offsetLeft + 'px');
      bar.style.setProperty('--iw', on.offsetWidth + 'px');
      bar.style.setProperty('--ih', on.offsetHeight + 'px');
    };

    const fitOverflow = () => {
      if (!tabs.length) { more.hidden = true; pop.innerHTML = ''; return; }
      tabs.forEach(b => { b.hidden = false; });
      more.hidden = false;
      const room = bar.clientWidth;
      const mw = more.offsetWidth || 68;
      let sum = tabs.reduce((a, b) => a + b.offsetWidth, 0);
      const hide = [];
      if (room > 0 && sum > room) {
        sum += mw;
        for (let i = tabs.length - 1; i >= 0 && sum > room; i--) {
          if (items[i].name !== this.curVal) {
            sum -= tabs[i].offsetWidth;
            tabs[i].hidden = true;
            hide.unshift(items[i]);
          }
        }
      }
      more.hidden = !hide.length;
      pop.innerHTML = hide.map(x => `<button type="button" role="menuitem" data-v="${esc(x.name)}"${x.disabled ? ' disabled' : ''}><span>${esc(x.name)}</span>${x.badge ? `<span class="bg">${esc(x.badge)}</span>` : ''}</button>`).join('');
      placeInd();
    };

    const rebuild = () => {
      if (!items.length) {
        rail.innerHTML = `<span class="empty">目前沒有分頁</span>`;
        tabs = [];
        more.hidden = true;
        pop.innerHTML = '';
        bar.style.setProperty('--iw', '0px');
        return;
      }
      rail.innerHTML = items.map(x => `<button class="tb" type="button" role="tab" data-v="${esc(x.name)}"><span class="ic"${x.icon ? '' : ' hidden'}>${x.icon ? Curio.icon(x.icon) : ''}</span><span class="tx">${esc(x.name)}</span><span class="bg"${x.badge ? '' : ' hidden'}>${esc(x.badge)}</span><span class="sp" aria-hidden="true" hidden></span></button>`).join('');
      tabs = [...rail.querySelectorAll('.tb')];
    };

    const applyState = () => {
      items = readItems();
      const nextKey = items.map(x => `${x.name}\0${x.icon}\0${x.badge}`).join('|');
      const focusedName = this.root.activeElement?.dataset?.v;
      if (nextKey !== structKey) {
        structKey = nextKey;
        rebuild();
      }
      const want = this.p('value');
      const valid = items.find(x => x.name === want) || items.find(x => !x.disabled) || items[0];
      this.curVal = valid ? valid.name : '';
      tabs.forEach((b, i) => {
        const it = items[i];
        const sel = it.name === this.curVal;
        b.setAttribute('aria-selected', String(sel));
        b.setAttribute('aria-busy', String(it.busy));
        b.disabled = it.disabled;
        b.tabIndex = sel ? 0 : -1;
        b.querySelector('.sp').hidden = !it.busy;
        if (it.busy) b.setAttribute('aria-label', `${it.name}，載入中`);
        else b.removeAttribute('aria-label');
      });
      fitOverflow();
      if (focusedName && nextKey !== '') {
        const f = tabs.find(b => b.dataset.v === focusedName && !b.hidden && !b.disabled);
        if (f && this.root.activeElement !== f) f.focus({ preventScroll: true });
      }
      if (!bar.classList.contains('ready')) requestAnimationFrame(() => bar.classList.add('ready'));
    };

    const pick = (name, focusTab = false) => {
      const it = items.find(x => x.name === name);
      if (!it || it.disabled) return;
      if (it.name !== this.curVal) {
        this.setAttribute('value', it.name);
        sr.textContent = `已切到「${it.name}」`;
        this.emit('change', { value: it.name });
      }
      if (focusTab) {
        const b = tabs.find(x => x.dataset.v === name);
        if (b && !b.hidden && !b.disabled) b.focus({ preventScroll: true });
      }
    };

    rail.onclick = e => {
      const b = e.target.closest('.tb');
      if (b && !b.disabled) pick(b.dataset.v, true);
    };

    rail.onkeydown = e => {
      const enabled = tabs.filter(b => !b.hidden && !b.disabled);
      if (!enabled.length) return;
      const cur = Math.max(0, enabled.indexOf(this.root.activeElement));
      const n = Curio.step(e, cur, enabled.length);
      if (n !== undefined) pick(enabled[n].dataset.v, true);
    };

    more.onpointerdown = () => { wasOpen = pop.matches(':popover-open'); };
    more.onclick = () => {
      const had = wasOpen; wasOpen = false;
      if (pop.matches(':popover-open')) pop.hidePopover();
      else if (!had && pop.children.length) {
        Curio.place(more, pop);
        pop.querySelector('button:enabled')?.focus({ preventScroll: true });
      }
    };
    pop.addEventListener('toggle', e => more.setAttribute('aria-expanded', String(e.newState === 'open')));
    pop.onclick = e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      pop.hidePopover();
      pick(b.dataset.v, true);
    };
    pop.onkeydown = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        pop.hidePopover();
        more.focus({ preventScroll: true });
        return;
      }
      const list = [...pop.querySelectorAll('button:enabled')];
      const n = Curio.step(e, Math.max(0, list.indexOf(this.root.activeElement)), list.length);
      if (n !== undefined) list[n]?.focus();
    };

    let w = 0;
    const ro = new ResizeObserver(() => {
      if (bar.clientWidth !== w) {
        w = bar.clientWidth;
        fitOverflow();
      }
    });
    ro.observe(bar);
    this.ends.push(() => ro.disconnect());
    this.applyState = applyState;
  },
  update() {
    if (this.skin) { this.applyState?.(); return; }
    const off = new Set(this.p('disabled').split(',').map(s => s.trim()));
    this.off = off; this.list = this.items ? this.items.map(x => { const [n, o] = [x].flat(); if (o?.disabled) off.add(String(n)); return String(n ?? ''); }).filter(Boolean) : this.p('options').split(',').map(s => s.trim()).filter(Boolean);
    this.list = [...new Set(this.list)]; this.lay();
  }
});
