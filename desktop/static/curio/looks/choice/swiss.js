Curio.look('choice', 'swiss', {
  css: `
    :host{color-scheme:var(--curio-scheme)}
    .k{font:14px/1.4 var(--font)}
    .hd:empty{display:none}
    .list{gap:0}
    .it{border-radius:var(--radius);padding:8px;gap:12px}
    .it:hover{background:var(--hover)}
    .n{font-size:14px;font-weight:500}
    .d{color:var(--mu)}
    .bx{width:18px;height:18px;box-shadow:inset 0 0 0 1.5px var(--mu);border-radius:4px;background:var(--input)}
    .it[data-on=true] .bx{color:var(--on);background:var(--ac);box-shadow:none}
    .it[data-on=true] .mk:after{content:'';position:absolute;left:6px;top:3px;width:6px;height:10px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(44deg)}
    .in:focus-visible + .bx{outline:2px solid var(--ac);outline-offset:2px}
    :host(.paths) .n{font-family:var(--mono)}
    :host(.tools) .list{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:4px 8px}
  `
})
