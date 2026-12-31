// <curio-segment options="日,週,月" value="週">  分段控制；可以直接拖膠囊，經過每格會輕輕卡一下；事件 change
Curio.ui('segment', {
  form: el => el.list?.[el.at] ?? null,
  props: { options: '日,週,月,年', value: '週', label: '時間範圍' },
  css: `.s{position:relative;display:flex;padding:4px;border-radius:12px;background:var(--subtle);border:1px solid var(--ln);touch-action:pan-y;user-select:none;-webkit-user-select:none}.s i{position:absolute;left:5px;top:5px;bottom:5px;width:calc((100% - 10px)/var(--n));border-radius:6px;background:var(--paper);box-shadow:inset 0 0 0 1px var(--border);transform:translateX(calc(var(--p)*100%));transition:transform .16s var(--ez)}.drag i{transition:transform .07s;scale:1 .92}button{font:500 14px/1.25 var(--font);overflow-wrap:anywhere;min-width:44px;position:relative;border-radius:6px;flex:1;min-height:44px;border:0;background:none;padding:0;transition:color .15s}[aria-checked=true]{color:var(--ink);-webkit-text-stroke:.35px}`,
  html: `<div class="s" role="radiogroup"></div>`,
  mount() { this.was = undefined;
    const s = this.$('.s'); let base = 0, moved = false;
    Curio.drag(s, { start: () => { base = this.at; moved = false; }, move: (e, dx) => { if (Math.abs(dx) > 5) moved = true; if (!moved) return; s.classList.add('drag'); const w = (s.clientWidth - 10) / this.list.length, raw = Math.max(0, Math.min(this.list.length - 1, base + dx / w)), n = Math.round(raw), d = raw - n; s.style.setProperty('--p', n + Math.sign(d) * (2 * d) ** 2 / 2); this.mark(n); }, end: () => { s.classList.remove('drag'); if (moved) this.pick(Math.round(this.now), s.contains(this.root.activeElement)); this.later(() => { moved = false; }, 0); }, cancel: () => { s.classList.remove('drag'); s.style.setProperty('--p', base); this.mark(base); moved = false; } });
    this.mark = n => { this.now = n; this.$$('button').forEach((b, i) => { b.setAttribute('aria-checked', i === n); b.tabIndex = i === n ? 0 : -1; }); };
    this.pick = (n, focus) => { this.setAttribute('value', this.list[n]); s.style.setProperty('--p', n); if (focus) this.$$('button')[n].focus(); this.emit('change', { value: this.list[n] }); };
    s.onclick = e => { const i = this.$$('button').indexOf(e.target); if (i >= 0 && !moved) this.pick(i); }; s.onkeydown = e => { const n = Curio.step(e, this.at, this.list.length); if (n !== undefined) this.pick(n, true); };
  },
  update() { const o = this.p('options'), s = this.$('.s'); s.setAttribute('aria-label', this.p('label')); if (o !== this.was) { this.was = o; this.list = o.split(',').map(x => x.trim()).filter(Boolean); s.style.setProperty('--n', this.list.length); s.innerHTML = '<i></i>' + this.list.map(x => `<button type="button" role="radio">${Curio.esc(x)}</button>`).join(''); } this.at = Math.max(0, this.list.indexOf(this.p('value'))); s.style.setProperty('--p', this.at); this.mark(this.at); }
});
