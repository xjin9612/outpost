// <curio-logs>  日誌流；往上捲就暫停，並顯示下面多了幾行；el.add(等級, 文字) 新增；el.items = [[等級, 文字], …] 放一開始的內容，給了內容或呼叫過 add 就不再顯示示範
Curio.ui('logs', {
  solid: true,
  css: `:host{--w:560px;container-type:inline-size}.c{position:relative;height:var(--log-height,160px);border-radius:var(--radius);overflow:hidden;background:linear-gradient(155deg,rgb(255 255 255/.12),transparent 40%),var(--deep);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur);border:1px solid var(--ln);box-shadow:none;color:var(--ink)}.s{border-radius:inherit;height:100%;overflow:auto;padding:12px 16px;font:14px/1.75 ui-monospace,Consolas,monospace;overflow-anchor:none}.s:focus-visible{outline-color:var(--ac);outline-offset:-3px}.s div{display:flex;gap:12px}.s span{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}.error{color:var(--bad)}@container (max-width:480px){.s{font-size:13px}.s i{font-size:0}.s i::before{content:attr(data-t);font-size:13px}.s b{width:38px}}.s i{font-style:normal;color:var(--mu)}.s b{width:44px;flex:none;font-weight:600;color:var(--ink)}.warn b{color:var(--warn)}.error b{color:var(--bad)}.m{position:absolute;left:50%;bottom:10px;translate:-50% 0;box-shadow:var(--lift);}`,
  html: `<div class="c"><div class="s" tabindex="0" role="log" aria-live="off" aria-label=""></div><button class="b m" type="button" hidden></button></div>`,
  mount() {
    const s = this.$('.s'), m = this.$('.m'); let more = 0, stick = true, log = t('logs'); s.setAttribute('aria-label',log);
    s.onscroll = () => { stick = s.scrollHeight - s.scrollTop - s.clientHeight < 20; if (stick) { more = 0; m.hidden = true; } }; m.onclick = () => { s.scrollTop = s.scrollHeight; s.focus({ preventScroll: true }); };
    const put = (lv, t) => { const d = document.createElement('div'); d.className = lv; d.innerHTML = `<span>${Curio.esc(t)}</span>`; s.append(d); if (stick) { if (s.children.length > 200) s.firstChild.remove(); s.scrollTop = s.scrollHeight; } else { more++; m.hidden = false; m.textContent = window.t('moreLines',{n:num(more)}); } };
    this.follow = () => { if (stick) s.scrollTop = s.scrollHeight; };
    this.add = put;
    this.items?.forEach(x=>put(...x));
  }
});
