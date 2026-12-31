// <curio-terminal>  終端機輸出；第一個錯誤自動釘在上方，點了跳過去；el.write(文字) 寫入一行；el.items = [一行, …] 設定內容，空陣列就是空白，el.clear() 清空；按重新執行發 run
Curio.ui('terminal', {
  props: { 'no-rerun': false },
  css: `:host{--w:560px}.c{height:100%;display:flex;flex-direction:column;border-radius:12px;overflow:hidden;background:linear-gradient(155deg,rgb(255 255 255/.06),transparent 40%),var(--deep);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);border:1px solid var(--ln);box-shadow:var(--rim),var(--drop);color:var(--ink);font:13px/1.65 ui-monospace,"Cascadia Code",Consolas,monospace}:host([plain]) .c{border-radius:8px;box-shadow:none;background:var(--deep);-webkit-backdrop-filter:none;backdrop-filter:none}.pin{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:0 16px;border:0;background:#a3281f;color:#fff;text-align:start;font-family:inherit}.pin span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pin b{font-family:system-ui,"Noto Sans TC",sans-serif;white-space:nowrap}.s{flex:1;overflow:auto;padding:12px 16px;white-space:pre-wrap;overflow-wrap:anywhere}.e{color:var(--bad)}.w{color:var(--warn)}.k{color:var(--ok)}.hit{background:#a3281f;color:#fff}.c :focus-visible{outline-color:var(--ac);outline-offset:-3px}.r{margin-top:12px}:host([no-rerun]) .r{display:none}`,
  html: `<div class="c"><button class="pin" type="button" hidden><span></span><b></b></button><div class="s" tabindex="0" role="log"></div></div><button class="b q r" type="button"></button>`,
  mount() {
    const s = this.$('.s'), pin = this.$('.pin'), rr = this.$('.r'); let first = null;
    this.syncLabels = () => { pin.querySelector('b').textContent = t('jumpError'); s.setAttribute('aria-label', t('logs')); };
    this.syncLabels();
    if (this.items) this._items = [...this.items];
    const put = line => {
      const stick = s.scrollHeight - s.scrollTop - s.clientHeight < 30, d = document.createElement('div');
      d.textContent = line;
      const bad = /^(?:[\d:]+ +)?(error|E:|fatal:|dpkg: error|curl: \(\d+\))/i.test(line);
      d.className = bad ? 'e' : /^(?:[\d:]+ +)?(warn|W:)/i.test(line) ? 'w' : /^(?:[\d:]+ +)?(✓|\[ok\])/i.test(line) ? 'k' : '';
      s.append(d);
      if (bad && !first) { first = d; pin.hidden = false; pin.firstChild.textContent = line; }
      if (stick) s.scrollTop = s.scrollHeight;
    };
    pin.onclick = () => { s.scrollTo({ top: first.offsetTop - s.offsetTop - 30, behavior: Curio.calm.matches ? 'auto' : 'smooth' }); first.classList.add('hit'); this.later(() => first?.classList.remove('hit'), 1500); };
    this.write = put;
    this.clear = () => { this._items = []; s.replaceChildren(); first = null; pin.hidden = true; };
    if (this.items) { this.items.forEach(put); rr.onclick = () => { this.clear(); this.emit('run', {}); }; return; }
    rr.onclick = () => { this.clear(); this.emit('run', {}); };
  },
  update() { this.syncLabels?.(); }
});
