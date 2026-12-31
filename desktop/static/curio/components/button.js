// <curio-button look="industrial" kind="primary" icon="mail">送出</curio-button>  按鈕；look 選款式（looks/button/），kind 是 primary、second、quiet、danger；有款式時 only 只留圖示、label 當名稱；busy、disabled、type="submit"；undo 按下後倒數 seconds 秒才執行，期間再按就取消；el.task = 非同步函式會自動顯示載入；事件 action、done、fail
Curio.ui('button', {
  words: true,
  props: { label: '', kind: 'primary', icon: '', only: false, busy: false, disabled: false, undo: true, seconds: 3 },
  css: `:host{text-align:center}.b{position:relative;min-width:min(190px,100%);min-height:58px;padding-block:12px;white-space:normal;border-radius:12px;font-size:18px}.b svg{position:absolute;inset:-7px;width:calc(100% + 14px);height:calc(100% + 14px);fill:none;stroke:var(--ac);stroke-width:4;opacity:0;overflow:visible}.b rect{x:2px;y:2px;width:calc(100% - 4px);height:calc(100% - 4px);rx:22px;stroke-dasharray:100;stroke-dashoffset:0}.wait .b{background:light-dark(#e3e7f0,rgb(30 31 38/.6));color:var(--ink);box-shadow:var(--rim)}.wait svg{opacity:1}.wait rect{animation:c var(--s) linear forwards}@keyframes c{to{stroke-dashoffset:100}}small{display:block;margin-top:16px;min-height:21px}
.b .ic{display:flex}.b .ic[hidden]{display:none}.b .ic svg{position:static;width:20px;height:20px;opacity:1;stroke:currentColor;stroke-width:1.8}.b[aria-busy=true]::after{content:"";width:18px;height:18px;flex:none;border:2.5px solid;border-inline-end-color:transparent;border-radius:50%;animation:turn .8s linear infinite}@keyframes turn{to{rotate:1turn}}
/* 有款式時的骨架：只管排版與狀態切換，顏色、材質、手感由款式決定 */
:host([look]){display:inline-block;width:auto;max-width:100%;vertical-align:middle}.k{position:relative;isolation:isolate;display:inline-grid;place-items:center;min-width:44px;max-width:100%;min-height:44px;padding:0 20px;border:0;background:none;color:inherit;font-size:16px;font-weight:650;line-height:1.25;white-space:nowrap;user-select:none;-webkit-user-select:none}.k:disabled{cursor:not-allowed}.k .t{min-width:0;overflow:hidden;text-overflow:ellipsis}.k .n{grid-area:1/1;display:inline-flex;align-items:center;gap:8px;min-width:0;max-width:100%;transition:opacity .12s}.k .ic{display:grid}.k .ic[hidden]{display:none}.k .spin{grid-area:1/1;width:16px;height:16px;border:2px solid currentColor;border-top-color:transparent;border-radius:50%;opacity:0}.k.only{width:44px;padding:0}.k[aria-busy=true]{cursor:progress}.k[aria-busy=true] .n{opacity:0}.k[aria-busy=true] .spin{opacity:1;animation:turn .8s linear infinite}@keyframes turn{to{transform:rotate(1turn)}}.k .bar{position:absolute;inset:auto 0 0;height:3px;background:currentColor;transform-origin:0 50%;transform:scaleX(0)}.wait .bar{animation:bar var(--s) linear}@keyframes bar{from{transform:scaleX(1)}}`,
  html: el => el.skin
    ? `<span class="w"><button class="k" type="button"><span class="n"><span class="ic"></span><span class="t"></span></span><span class="spin" aria-hidden="true"></span><span class="bar" aria-hidden="true"></span></button></span><span class="sr" role="status"></span>`
    : `<div class="w"><button class="b" type="button"><svg aria-hidden="true"><rect pathLength="100"/></svg><span class="ic"></span><span class="t"></span></button><small role="status"></small></div>`,
  mount() {
    const w = this.$('.w'), b = this.$('button'), t = this.$('.t'), note = this.$('[role=status]'); let job = null;
    // 標籤裡的文字優先於 label
    this.text0 = () => this.textContent.trim() || this.p('label');
    const lock = () => { b.style.minWidth = b.offsetWidth + 'px'; }, free = () => { b.style.minWidth = ''; };
    const idle = m => { clearTimeout(job); job = null; w.classList.remove('wait'); this.idle = true; this.update(); note.textContent = m; free(); };
    const run = async () => {
      this.emit('action', {}); if (this.getAttribute('type') === 'submit') this.closest('form')?.requestSubmit(); if (!this.task) return;
      this.toggleAttribute('busy', true); try { this.emit('done', { value: await this.task() }); } catch (error) { this.emit('fail', { error }); } finally { this.removeAttribute('busy'); }
    };
    b.onclick = () => {
      if (this.hasAttribute('busy')) return; if (job) return idle('已取消，沒有執行'); if (!this.hasAttribute('undo')) { note.textContent = this.skin ? '' : '已執行'; return run(); }
      const s = Math.max(1, this.p('seconds')); lock(); this.idle = false; w.style.setProperty('--s', s + 's'); w.classList.add('wait'); t.textContent = '取消'; note.textContent = `${s} 秒後執行，再按一次就取消`; job = this.later(() => { idle('已執行'); run(); }, s * 1000);
    };
    // 款式可以用 --mx、--my 讓光或墨從手指的位置出現
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.setProperty('--mx', e.clientX - r.left + 'px'); b.style.setProperty('--my', e.clientY - r.top + 'px'); }, { passive: true });
    this.lock = lock; this.free = free; this.idle = true;
  },
  update() {
    const b = this.$('button'), busy = this.p('busy'); if (this.idle) this.$('.t').textContent = this.text0(); b.disabled = this.p('disabled'); const only = this.p('only'), icon = this.p('icon'); b.setAttribute('aria-busy', busy); this.$('.ic').innerHTML = icon ? Curio.icon(icon) : ''; this.$('.ic').hidden = !icon;
    const sub = this.getAttribute('data-note'), state = this.getAttribute('data-dot');
    if (sub) {
      const note = document.createElement('span'); note.className = 'note'; note.textContent = sub;
      if (state) { const dot = document.createElement('span'); dot.className = 'dot ' + state; note.prepend(dot); }
      this.$(".t").append(note);
    }
    const arrow = this.getAttribute('data-arrow');
    this.$('.arrow')?.remove();
    if (arrow) this.$('.n').insertAdjacentHTML('beforeend', '<span class="arrow">'+Curio.icon(arrow)+'</span>');
    if (this.hasAttribute('data-current')) b.setAttribute('aria-pressed',this.dataset.current);
    if (!this.skin) { b.className = `b${{ second: ' q', quiet: ' q', danger: ' bad' }[this.p('kind')] || ''}`; return; }
     if (busy && b.getAttribute('aria-busy') !== 'true') this.lock(); else if (!busy && this.idle) this.free();
    b.className = `k ${['second', 'quiet', 'danger'].includes(this.p('kind')) ? this.p('kind') : 'primary'}${only ? ' only' : ''}`; this.$('.t').classList.toggle('sr', only); b.classList.toggle('selected',this.dataset.current === 'true');
  }
});
