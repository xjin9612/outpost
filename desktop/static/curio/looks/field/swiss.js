Curio.look('field', 'swiss', {
  css: `
    :host{color-scheme:var(--curio-scheme)}
    .k{font:14px/1.45 var(--font)}
    .lb{font-size:14px;font-weight:600}
    .box{border-radius:var(--radius);box-shadow:inset 0 0 0 1px var(--border);background:var(--input);transition:box-shadow .12s}
    .box:hover{box-shadow:inset 0 0 0 1px var(--mu)}
    .box .in{padding:8px 12px;font:14px/1.4 var(--font)}
    .in::placeholder{color:var(--mu);opacity:1}
    .box:focus-within{box-shadow:inset 0 0 0 2px var(--ac)}
    .act{color:var(--mu);border-radius:var(--radius)}
    .act:hover{color:var(--ink);background:var(--hover)}
    .k .ft{color:var(--mu);font:13px/18px var(--font);min-height:18px}
    .k .ft:has(.msg:empty){visibility:hidden}
    .err .box{box-shadow:inset 0 0 0 2px var(--bad)}
    .err .ft{color:var(--bad)}
  `
})
