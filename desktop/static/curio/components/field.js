// <curio-field label="電子郵件" type="email" hint="">  輸入框；無 look 時標籤縮到邊框缺口裡；有 look 時支援 icon、unit、clear、type="password" 切換、area 自動長高、count 與 max、error、busy、disabled、required，外部改 value 不跳游標且組字中不驗證；type 除了瀏覽器原有的，還有 phone、card、taxid（統一編號）：空格、連字號、括號、全形、+886 都收，離開欄位才整理，送出與複製的值沒有空格；事件 input、change、clear
(() => {
  const PLAIN = `label{position:relative;display:block}input{width:100%;height:56px;padding:0 16px;border:0;border-radius:12px;background:var(--sf);outline:0}
label>span{position:absolute;left:16px;top:16px;color:var(--mu);transform-origin:0 0;transition:transform .18s var(--ez);pointer-events:none}
fieldset{position:absolute;inset:-9px 0 0;margin:0;padding:0 11px;border:1.5px solid var(--ed);border-radius:12px;pointer-events:none}legend{padding:0;max-width:0;height:18px;font-size:13px;overflow:hidden;visibility:hidden;white-space:nowrap;transition:max-width .18s var(--ez)}legend span{padding:0 4px}
input:focus~span,input:not(:placeholder-shown)~span{transform:translateY(-25px) scale(.8125)}input:focus~fieldset legend,input:not(:placeholder-shown)~fieldset legend{max-width:100%}
input:focus~fieldset{border:2.5px solid var(--ac)}input:focus~span{color:var(--ac)}.no fieldset{border-color:var(--bad)!important}.no label>span{color:var(--bad)}small{display:block;padding:8px 16px 0}.no small{color:var(--bad)}`;
  const EYE_ON = 'M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';
  const EYE_OFF = 'M3 3l18 18M10.6 10.6a2.5 2.5 0 0 0 3.3 3.3M6.7 6.7C4.2 8.3 2 12 2 12s3.8 7 10 7c2 0 3.7-.6 5.2-1.5M9.9 5.2A9.9 9.9 0 0 1 12 5c6.2 0 10 7 10 7a17 17 0 0 1-3.2 4.1';
  // 差在哪裡就說哪裡
  const EMPTY = '請填寫這個欄位', ODD = '格式不對，請再檢查一次', mail = v => !v.includes('@') ? '少了 @，例如 a@example.com' : /@[^\s@]+\.[^\s@]+$/.test(v) ? ODD : '@ 後面的網域不完整';
  // 號碼類：打字時分組，離開欄位才整理；整理不了就留著原本的字並說明缺什麼
  const CODE = { phone: ['tel', 'tel'], card: ['numeric', 'cc-number'], taxid: ['numeric', 'off'] }, code = el => CODE[el.p('type')] ? el.p('type') : '';
  const plain = (el, v) => code(el) ? Curio.tidy(v, code(el)).value : v, neat = (el, v) => { const k = code(el), t = k && Curio.tidy(v, k); return k && !t.why ? t.text : v ?? ''; };
  const WORST = { phone: '國際電話是國碼加號碼，共 8 到 15 碼', card: '卡號對不起來，請再看一次', taxid: '統一編號對不起來，請再看一次' };
  const wire = (el, i) => { const k = code(el); if (!k) return; [i.inputMode] = CODE[k]; if (!el.hasAttribute('autocomplete')) i.autocomplete = CODE[k][1]; i.spellcheck = false; };
  const says = el => [code(el) && WORST[code(el)], el.p('hint'), el.p('error'), el.p('required') && EMPTY, el.p('type') === 'email' && mail(''), !/^(text|password|search|phone|card|taxid)$/.test(el.p('type')) && ODD];
  const X_ICON = 'M7 7l10 10M17 7 7 17';

  // 複製與剪下的號碼不帶空格
  const copied = (el, i, e) => { if (!code(el)) return; const [a, b] = [i.selectionStart, i.selectionEnd], s = i.value.slice(a, b); if (!s || /[^\d ]/.test(s)) return; e.preventDefault(); e.clipboardData.setData('text/plain', s.replace(/ /g, '')); if (e.type === 'cut') { i.setRangeText('', a, b, 'end'); i.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteByCut' })); } };

  Curio.ui('field', {
    form: el => plain(el, el.$('input,textarea').value),
    props: { label: '', type: 'text', hint: '', error: '', value: '', placeholder: '', icon: '', unit: '', clear: false, area: false, count: false, max: 0, busy: false, disabled: false, required: false },
    css: `:host([look]){display:inline-block;width:100%;max-width:var(--w,340px);vertical-align:top}
:where(.k){--at:0;position:relative;display:grid;gap:8px}
:where(.k) .hd{display:flex;align-items:baseline;justify-content:space-between;gap:12px;font-size:15px;line-height:1.4}
:where(.k) .lb{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
:where(.k) .req{font-weight:700}
:where(.k) .cnt{font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}
:where(.k) .box{position:relative;display:flex;align-items:center;min-height:44px;width:100%}
:where(.k.is-area) .box{align-items:flex-end}
:where(.k) .st,:where(.k) .fx{position:absolute;inset:0;pointer-events:none}
:where(.k) .ic{position:relative;z-index:1;display:grid;place-items:center;flex:none;width:40px;height:44px;padding-left:12px}
:where(.k.is-area) .ic{align-self:flex-start}
:where(.k) .ic svg.i{width:18px;height:18px}
:where(.k) .in{position:relative;z-index:1;flex:1;min-width:0;width:100%;min-height:44px;padding:12px 16px;border:0;background:transparent;font-size:16px;line-height:1.45;outline:0;resize:none}
:where(.k) .in:focus{outline:0}
:where(.k) .un{position:relative;z-index:1;flex:none;padding:0 12px 0 4px;font-size:14px;white-space:nowrap}
:where(.k) .act{position:relative;z-index:1;display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border:0;background:transparent;color:inherit;cursor:pointer}
:where(.k) .act svg.i{width:18px;height:18px}
:where(.k) .sp{position:relative;z-index:1;flex:none;width:16px;height:16px;margin-right:12px;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;animation:curio-fd-spin .75s linear infinite}
:where(.k) .ft{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-height:20px;font-size:13.5px;line-height:1.45}
:where(.k) .msg{flex:1;min-width:0;word-break:break-word}
:where(.k.off) .in,:where(.k.off) .lb{cursor:not-allowed}
@keyframes curio-fd-spin{to{transform:rotate(360deg)}}`,
    html: el => el.skin
      ? `<div class="k"><div class="hd"><label class="lb" for="inp"><span class="lbt"></span><span class="req" aria-hidden="true" hidden>*</span></label><span class="cnt" aria-hidden="true" hidden></span></div><div class="box"><span class="st" aria-hidden="true"></span><span class="ic" aria-hidden="true" hidden></span>${el.p('area') ? '<textarea id="inp" class="in" rows="2"></textarea>' : '<input id="inp" class="in">'}<span class="un" hidden></span><button class="act clr" type="button" aria-label="" hidden>${Curio.icon(X_ICON)}</button><button class="act eye" type="button" aria-label="" aria-pressed="false" hidden>${Curio.icon(EYE_ON)}</button><span class="sp" aria-hidden="true" hidden></span><span class="fx" aria-hidden="true"></span></div><div class="ft"><span class="msg" id="msg"></span><span class="sr" role="status" aria-live="polite"></span></div></div>`
      : `<style>${PLAIN}</style><div class="w"><label><input id="i" placeholder=" " aria-describedby="h"><span></span><fieldset aria-hidden="true"><legend><span></span></legend></fieldset></label><small id="h" aria-live="polite"></small></div>`,
    mount() {
      if (!this.skin) {
        const i = this.$('input'); i.value = neat(this, this.p('value'));
        this.fill = v => { i.value = neat(this, v); this.setAttribute('value', plain(this, i.value)); if (i.getAttribute('aria-invalid') === 'true') i.oninput(); };
        // 離開欄位才檢查，修正時立刻解除錯誤
        const check = () => { const need = this.p('required') && !i.value.trim(), why = code(this) ? Curio.tidy(i.value, code(this)).why : '', ok = !need && !why && (!i.value || i.checkValidity()); this.$('.w').classList.toggle('no', !ok); i.setAttribute('aria-invalid', !ok); this.$('small').textContent = ok ? this.p('hint') : need ? EMPTY : why ? why : this.p('type') === 'email' ? mail(i.value) : ODD; return ok; };
        this.complain = check; this.flaw = () => code(this) ? Curio.tidy(i.value, code(this)).why : i.value && !i.checkValidity() ? ODD : '';
        i.onblur = () => { if (code(this)) i.value = neat(this, i.value); if (i.value || i.getAttribute('aria-invalid') === 'true') check(); }; i.oninput = e => { if (code(this) && !Curio.typing(e || {})) Curio.spacing(i, code(this), e); if (i.getAttribute('aria-invalid') === 'true') check(); this.emit('change', { value: plain(this, i.value) }); };
        i.addEventListener('copy', e => copied(this, i, e)); i.addEventListener('cut', e => copied(this, i, e));
        return;
      }
      const k = this.$('.k'), box = this.$('.box'), clr = this.$('.clr'), eye = this.$('.eye');
      this.revealed = false; this.composing = false; this.syncing = false; this.innerErr = '';
      const grow = inp => { if (inp.tagName !== 'TEXTAREA') return; inp.style.height = 'auto'; inp.style.height = Math.max(66, inp.scrollHeight) + 'px'; };
      const validate = inp => {
        if (this.p('error') || this.composing) return !this.p('error');
        const v = inp.value;
        if (this.p('required') && !v.trim()) this.innerErr = EMPTY;
        else if (code(this)) this.innerErr = Curio.tidy(v, code(this)).why;
        else if (v && this.p('type') === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) this.innerErr = mail(v);
        else if (v && !inp.checkValidity()) this.innerErr = ODD;
        else this.innerErr = '';
        return !this.innerErr;
      };
      this.grow = grow;
      this.fill = v => { const inp = this.$('#inp'); inp.value = neat(this, v); this.setAttribute('value', plain(this, inp.value)); grow(inp); this.paint(); };
      this.complain = () => { validate(this.$('#inp')); this.paint(); };
      this.flaw = () => { const v = this.$('#inp').value, was = this.innerErr; validate(this.$('#inp')); const why = this.p('error') || this.innerErr; this.innerErr = was; return v || this.p('error') ? why : ''; };
      this.paint = (keepVal = false) => {
        if (this.swapping) return;
        const isArea = this.p('area'); let inp = this.$('#inp');
        const needTag = isArea ? 'TEXTAREA' : 'INPUT';
        if (inp.tagName !== needTag) {
          const val = inp.value, focused = this.root.activeElement === inp;
          const next = document.createElement(isArea ? 'textarea' : 'input');
          next.id = 'inp'; next.className = 'in'; if (isArea) next.rows = 2; next.value = val;
          // 焦點中的欄位替換時會同步觸發 blur，先擋重入避免對已移除節點再執行 replaceWith
          this.swapping = true;
          try { inp.replaceWith(next); } finally { this.swapping = false; }
          inp = next; this.bindInp(inp); if (focused) inp.focus({ preventScroll: true });
        }
        const rawType = this.p('type') || 'text', isPwd = !isArea && rawType === 'password';
        if (!isArea) { const wantType = code(this) === 'phone' ? 'tel' : code(this) || isPwd && this.revealed ? 'text' : rawType; wire(this, inp); if (inp.type !== wantType) inp.type = wantType; }
        const propVal = neat(this, this.p('value'));
        // 外部改 value 時更新欄位，但使用者正在輸入或組字時不動游標
        if (!keepVal && !this.composing && !this.syncing && inp.value !== propVal && this.root.activeElement !== inp) inp.value = propVal;
        else if (!keepVal && !this.composing && !this.syncing && this.getAttribute('value') !== null && inp.value !== propVal && this.lastExtVal !== propVal) inp.value = propVal;
        this.lastExtVal = propVal;
        const disabled = this.p('disabled'), busy = this.p('busy'), max = Math.max(0, Math.floor(this.p('max')));
        inp.autocomplete = isPwd ? 'new-password' : 'off'; inp.disabled = disabled;
        // 載入中用 readOnly 而非 disabled，保留鍵盤焦點
        inp.readOnly = busy;
        inp.placeholder = this.p('placeholder');
        inp.required = this.p('required');
        if (max > 0) inp.maxLength = max; else inp.removeAttribute('maxlength');
        if (busy) inp.setAttribute('aria-busy', 'true'); else inp.removeAttribute('aria-busy');
        this.$('.lbt').textContent = this.p('label');
        this.$('.req').hidden = !this.p('required');
        const icon = this.p('icon'), ic = this.$('.ic');
        ic.hidden = !icon; ic.innerHTML = icon ? Curio.icon(icon) : '';
        const unit = this.p('unit'), un = this.$('.un');
        un.hidden = !unit; un.textContent = unit;
        const hasVal = inp.value.length > 0;
        const clrBtn = this.$('.clr'), eyeBtn = this.$('.eye'), sp = this.$('.sp');
        clrBtn.hidden = !this.p('clear') || !hasVal || disabled || busy;
        eyeBtn.hidden = !isPwd;
        eyeBtn.setAttribute('aria-pressed', String(this.revealed));
        eyeBtn.setAttribute('aria-label', this.revealed ? t('hidePwd') : t('showPwd'));
        eyeBtn.innerHTML = Curio.icon(this.revealed ? EYE_OFF : EYE_ON);
        sp.hidden = !busy;
        const showCnt = this.p('count') || max > 0, cnt = this.$('.cnt'), len = inp.value.length;
        cnt.hidden = !showCnt; cnt.textContent = max > 0 ? `${len}/${max}` : `${len}`;
        const ratio = Curio.clamp(len / (max > 0 ? max : 40), 0, 1);
        k.style.setProperty('--at', ratio.toFixed(3));
        const extErr = this.p('error'), errMsg = extErr || this.innerErr, msgText = errMsg || this.p('hint');
        const msgEl = this.$('.msg'), sr = this.$('.sr'), could = says(this).join('\n');
        if (could !== this.could) { this.could = could; Curio.room(this, msgEl, ...says(this),this.dataset.room); }
        msgEl.textContent = msgText;
        if (msgText) inp.setAttribute('aria-describedby', 'msg'); else inp.removeAttribute('aria-describedby');
        if (errMsg) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
        if (sr.textContent !== errMsg) sr.textContent = errMsg;
        k.classList.toggle('fill', hasVal);
        k.classList.toggle('err', Boolean(errMsg));
        k.classList.toggle('busy', busy);
        k.classList.toggle('off', disabled);
        k.classList.toggle('is-area', isArea);
        k.classList.toggle('has-ic', Boolean(icon));
        k.classList.toggle('has-un', Boolean(unit));
        this.grow?.(inp);
      };
      this.bindInp = inp => {
        inp.addEventListener('compositionstart', () => { this.composing = true; });
        inp.addEventListener('compositionend', () => { this.composing = false; this.syncing = true; this.setAttribute('value', inp.value); this.syncing = false; if (this.innerErr) validate(inp); grow(inp); this.paint(); this.emit('input', { value: inp.value }); });
        inp.addEventListener('focus', () => k.classList.add('on'));
        inp.addEventListener('copy', e => copied(this, inp, e)); inp.addEventListener('cut', e => copied(this, inp, e));
        inp.addEventListener('blur', () => { k.classList.remove('on'); if (!this.composing) { if (code(this)) inp.value = neat(this, inp.value); validate(inp); this.paint(); } });
        inp.addEventListener('input', e => {
          grow(inp);
          if (this.composing || Curio.typing(e)) { this.paint(true); return; }
          if (code(this)) Curio.spacing(inp, code(this), e); const value = plain(this, inp.value);
          this.syncing = true; this.setAttribute('value', value); this.syncing = false;
          if (this.innerErr) validate(inp);
          this.paint(true);
          this.emit('input', { value });
          this.emit('change', { value });
        });
      };
      const first = this.$('#inp');
      first.value = this.p('value');
      this.bindInp(first);
      box.addEventListener('pointerdown', e => {
        if (e.target.closest('.act') || this.p('disabled')) return;
        const inp = this.$('#inp');
        if (this.root.activeElement !== inp) { e.preventDefault(); inp.focus(); }
      });
      clr.addEventListener('pointerdown', e => e.preventDefault());
      clr.onclick = () => {
        const inp = this.$('#inp'); if (this.p('disabled') || this.p('busy')) return;
        inp.value = ''; this.syncing = true; this.setAttribute('value', ''); this.syncing = false;
        this.innerErr = ''; grow(inp); inp.focus(); this.paint();
        this.emit('clear', { value: '' }); this.emit('input', { value: '' }); this.emit('change', { value: '' });
      };
      eye.addEventListener('pointerdown', e => e.preventDefault());
      eye.onclick = () => {
        this.revealed = !this.revealed; this.paint();
        this.$('#inp').focus({ preventScroll: true });
      };
    },
    update() {
      if (!this.skin) {
        const i = this.$('input'); i.type = code(this) === 'phone' ? 'tel' : code(this) ? 'text' : this.p('type'); wire(this, i);
        i.disabled = this.p('disabled'); this.$('label').style.opacity = i.disabled ? .5 : ''; this.$$('label>span,legend span').forEach(s => { s.textContent = this.p('label'); });
        Curio.room(this, this.$('small'), ...says(this)); if (i.getAttribute('aria-invalid') !== 'true') this.$('small').textContent = this.p('hint');
        return;
      }
      this.paint?.();
    }
  });
})();
