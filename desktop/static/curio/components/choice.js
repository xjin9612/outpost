// <curio-choice type="check|radio" options="甲,乙,丙" value="甲,丙" label="通知方式" all off="丙">  選項組；look 選款式（looks/choice/），支援 check（含 all 全選與半選 indeterminate）與 radio，off 是不能選的選項，disabled 整組停用，整列至少 44px 可點，外部改 value 不掉焦點；el.items = [[名稱, 說明, 狀態], …]，狀態可為 off 或 busy；事件 change（detail: { value, values }）
Curio.ui('choice', {
  form: el => { const L = JSON.parse(el.p('value') || '[]'); return el.p('type') === 'radio' ? L[0] ?? null : L; },
  props: {
    type: 'check',
    label: '',
    options: '',
    value: '',
    all: false,
    alllabel: '全部選取',
    off: '',
    disabled: false,
    busy: ''
  },
  css: `:host{--w:340px}
fieldset.k{margin:0;padding:0;border:0;min-width:0;width:100%}
.hd{padding:0;margin:0 0 8px;font-size:14px;font-weight:650;color:var(--mu)}
.list{display:grid;gap:8px}
.it{position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;align-content:center;gap:12px;min-height:44px;padding:8px 12px;border-radius:12px;cursor:pointer;user-select:none;-webkit-user-select:none;transition:background-color .16s var(--ez)}
.it.all{border-bottom:1px solid var(--ln);border-radius:12px 12px 0 0;padding-bottom:12px;margin-bottom:4px}
.it[data-off=true]{cursor:not-allowed}
.it[data-busy=true]{cursor:progress}
.in{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.bx{position:relative;flex:none;width:22px;height:22px;display:grid;place-items:center;transition:border-color .16s var(--ez),background-color .16s var(--ez),box-shadow .16s var(--ez),transform .12s var(--ez)}
.mk{position:relative;display:block;width:100%;height:100%}
/* 高度等於標題的一行，不管方框多大，都對齊標題第一行 */
.ax{display:grid;grid-template-rows:20px;place-items:center}
.tx{display:grid;gap:4px;min-width:0;line-height:1.35}
.n{font-size:15px;font-weight:550;overflow-wrap:anywhere}
.d{font-size:13px;overflow-wrap:anywhere}
.d[hidden]{display:none}
.empty{padding:12px 4px;font-size:14px;color:var(--mu)}
/* 預設深色毛玻璃外觀（無 look 時啟用） */
:host(:not([look])) .it:hover:not([data-off=true]){background:var(--sf)}
:host(:not([look])) .bx{border:1.5px solid var(--ed);border-radius:6px;background:var(--sf)}
:host(:not([look])) .k[data-type=radio] .bx{border-radius:50%}
:host(:not([look])) .it[data-on=true] .bx,:host(:not([look])) .it[data-mix=true] .bx{border-color:var(--ac);background:var(--ac)}
:host(:not([look])) .it[data-on=true] .mk::after{content:"";position:absolute;left:6px;top:2px;width:6px;height:11px;border:solid var(--on);border-width:0 2.2px 2.2px 0;transform:rotate(42deg)}
:host(:not([look])) .k[data-type=radio] .it[data-on=true] .mk::after{left:5px;top:5px;width:9px;height:9px;border:0;border-radius:50%;background:var(--on);transform:none}
:host(:not([look])) .it[data-mix=true] .mk::after{content:"";position:absolute;left:4px;top:8px;width:11px;height:2.2px;border-radius:2px;background:var(--on)}
:host(:not([look])) .it[data-busy=true] .mk::after{content:"";position:absolute;inset:3px;border:2px solid var(--ink);border-top-color:transparent;border-radius:50%;animation:ch-spin .75s linear infinite}
:host(:not([look])) .in:focus-visible + .bx{outline:2px solid var(--ac);outline-offset:3px}
:host(:not([look])) .it[data-off=true] .bx{opacity:.45}
:host(:not([look])) .it[data-off=true] .tx{color:var(--mu)}
:host(:not([look])) .d{color:var(--mu)}
@keyframes ch-spin{to{transform:rotate(1turn)}}
/* 有款式時的骨架：只管佈局、無障礙與狀態屬性 */
:host([look]){display:block;width:100%;max-width:100%}`,
  html: () => `<fieldset class="k" data-type="check"><legend class="hd"></legend><div class="list"></div></fieldset>`,
  mount() {
    const fs = this.$('.k'), hd = this.$('.hd'), listEl = this.$('.list');
    const esc = Curio.esc;
    let structKey = '', items = [];

    const splitAttr = name => {
      const raw = this.getAttribute(name);
      if (raw === null) return { all: false, set: new Set() };
      if (raw.trim() === '') return { all: true, set: new Set() };
      return { all: false, set: new Set(raw.split(',').map(s => s.trim()).filter(Boolean)) };
    };

    const readItems = () => {
      const dis = splitAttr('off'); dis.all ||= this.p('disabled');
      const bsy = splitAttr('busy');
      if (Array.isArray(this.items)) {
        return this.items.map(entry => {
          if (Array.isArray(entry)) {
            const name = String(entry[0] ?? '').trim();
            const desc = String(entry[1] ?? '');
            const st = String(entry[2] ?? '').trim();
            return {
              name,
              desc,
              off: dis.all || dis.set.has(name) || st === 'off' || st === 'disabled',
              busy: bsy.all || bsy.set.has(name) || st === 'busy'
            };
          }
          const name = String(entry ?? '').trim();
          return { name, desc: '', off: dis.all || dis.set.has(name), busy: bsy.all || bsy.set.has(name) };
        }).filter(x => x.name);
      }
      return this.p('options').split(',').map(s => s.trim()).filter(Boolean).map(name => ({
        name,
        desc: '',
        off: dis.all || dis.set.has(name),
        busy: bsy.all || bsy.set.has(name)
      }));
    };

    const getType = () => this.p('type') === 'radio' ? 'radio' : 'check';
    const inputType = () => getType() === 'radio' ? 'radio' : 'checkbox';
    const parseValues = () => JSON.parse(this.p('value') || '[]');
    const radioName = `ch-${Math.random().toString(36).slice(2, 9)}`;

    const rowHtml = (name, desc, cls = '') => `<label class="it${cls ? ' ' + cls : ''}" data-v="${esc(name)}" data-on="false" data-mix="false" data-off="false" data-busy="false"><span class="ax"><input class="in" type="${inputType()}"${getType() === 'radio' && !cls ? ` name="${radioName}"` : ''}><span class="bx" aria-hidden="true"><span class="mk"></span></span></span><span class="tx"><span class="n">${esc(name)}</span><span class="d"${desc ? '' : ' hidden'}>${esc(desc)}</span></span></label>`;

    const rebuild = (type, showAll, allLabel) => {
      if (!items.length) {
        listEl.innerHTML = `<div class="empty">目前沒有選項</div>`;
        return;
      }
      const head = showAll ? rowHtml(allLabel, '', 'all') : '';
      listEl.innerHTML = head + items.map(it => rowHtml(it.name, it.desc)).join('');
    };

    const applyState = () => {
      const type = getType();
      const showAll = type === 'check' && this.p('all');
      const allLabel = this.p('alllabel');
      items = readItems();
      const key = `${type}|${showAll}|${allLabel}|` + items.map(x => `${x.name}\0${x.desc}`).join('|');
      const prevFocus = this.root.activeElement;
      const focusKey = prevFocus?.closest?.('.it')?.classList.contains('all')
        ? '__all__'
        : prevFocus?.closest?.('.it')?.dataset?.v;

      const rebuilt = key !== structKey;
      fs.dataset.type = type;
      hd.textContent = this.p('label');
      if (rebuilt) {
        structKey = key;
        rebuild(type, showAll, allLabel);
      }

      const rawVals = new Set(parseValues());
      if (type === 'radio') {
        const first = items.find(x => rawVals.has(x.name))?.name || '';
        rawVals.clear();
        if (first) rawVals.add(first);
      }

      const rows = [...listEl.querySelectorAll('.it:not(.all)')];
      rows.forEach((row, i) => {
        const it = items[i];
        const inp = row.querySelector('.in');
        const on = rawVals.has(it.name);
        inp.checked = on;
        inp.disabled = it.off;
        inp.setAttribute('aria-busy', String(it.busy));
        row.dataset.on = String(on);
        row.dataset.mix = 'false';
        row.dataset.off = String(it.off);
        row.dataset.busy = String(it.busy);
      });

      const allRow = listEl.querySelector('.it.all');
      if (allRow) {
        const editable = items.filter(x => !x.off && !x.busy);
        const target = editable.length ? editable : items;
        const onCount = target.filter(x => rawVals.has(x.name)).length;
        const allOn = target.length > 0 && onCount === target.length;
        const mix = onCount > 0 && onCount < target.length;
        const inp = allRow.querySelector('.in');
        inp.checked = allOn;
        inp.indeterminate = mix;
        inp.disabled = editable.length === 0;
        allRow.dataset.on = String(allOn);
        allRow.dataset.mix = String(mix);
        allRow.dataset.off = String(editable.length === 0);
        allRow.dataset.busy = 'false';
      }

      if (focusKey && rebuilt) {
        const target = focusKey === '__all__'
          ? listEl.querySelector('.it.all .in')
          : listEl.querySelector(`.it[data-v="${CSS.escape(focusKey)}"] .in`);
        target?.focus({ preventScroll: true });
      }
    };

    const commit = values => {
      const type = getType();
      const val = type === 'radio' ? (values[0] || '') : values.join(',');
      this.setAttribute('value', JSON.stringify(values));
      this.emit('change', { value: val, values: [...values] });
    };

    listEl.addEventListener('click', e => {
      const row = e.target.closest('.it');
      if (!row) return;
      if (row.dataset.busy === 'true') {
        e.preventDefault();
      }
    });

    listEl.addEventListener('change', e => {
      const inp = e.target;
      const row = inp.closest('.it');
      // 方向鍵會讓瀏覽器直接選到載入中的項目，要還原成目前的值
      if (!row || row.dataset.off === 'true' || row.dataset.busy === 'true') return applyState();
      const type = getType();
      if (row.classList.contains('all')) {
        const cur = new Set(parseValues());
        const editable = items.filter(x => !x.off && !x.busy);
        const shouldOn = editable.some(x => !cur.has(x.name));
        editable.forEach(x => { if (shouldOn) cur.add(x.name); else cur.delete(x.name); });
        const ordered = items.map(x => x.name).filter(n => cur.has(n));
        commit(ordered);
        return;
      }
      if (type === 'radio') {
        commit([row.dataset.v]);
        return;
      }
      const cur = new Set(parseValues());
      if (inp.checked) cur.add(row.dataset.v); else cur.delete(row.dataset.v);
      const ordered = items.map(x => x.name).filter(n => cur.has(n));
      commit(ordered);
    });

    this.applyState = applyState;
  },
  update() { this.applyState?.(); }
});
