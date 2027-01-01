Curio.look('button', 'swiss', {
  css: `
    :host{color-scheme:var(--curio-scheme)}
    .k{font:600 14px/1.4 var(--font);padding:8px 16px;white-space:normal;border-radius:var(--radius);background:var(--ac);color:var(--on);transition:transform .12s,background .12s}
    .k .t{overflow-wrap:anywhere}
    .second,.quiet{color:var(--ink);background:var(--paper);box-shadow:inset 0 0 0 1px var(--border)}
    .quiet{background:var(--subtle);color:var(--mu);box-shadow:inset 0 0 0 1px var(--ln)}
    .k:hover{background:color-mix(in srgb,var(--ac),var(--ink) 14%)}
    .second:hover,.quiet:hover{background:var(--hover);color:var(--ink)}
    @media(prefers-reduced-motion:no-preference){.k:active{transform:scale(.97)}}
    .k:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
    .k:not(.only){width:100%}
    :host(.wide) .w{width:100%;display:grid}
    :host(.nav) .k{box-shadow:none;justify-items:start;text-align:start;padding:12px 16px;background:var(--subtle);min-height:64px}
    :host(.nav) .n{gap:12px;width:100%}
    :host(.nav) .t{font-size:14px}
    :host(.nav) .k:hover{background:var(--hover)}
    :host(.nav) .k:disabled{background:none;color:var(--mu)}
    :host(.nav) .k.selected{background:var(--select);color:var(--ink)}
    :host(.nav) .k.selected svg{color:var(--pine)}
    .note{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:400;color:var(--mu);margin-top:4px;word-break:keep-all}
    .selected .note{color:var(--mu)}
    :host(.env) .ic svg{width:24px;height:24px}
    :host(.env) .t{white-space:nowrap}
    .dot{border:1.5px solid currentColor;width:8px;height:8px;border-radius:50%}
    .dot.run{background:var(--green);border-color:var(--green)}
    .dot.wait{background:var(--amber);border-color:var(--amber)}
    .arrow{margin-left:auto;display:grid}
    .arrow svg{width:16px;height:16px}
    :host(.end) .n{flex-direction:row-reverse}
    :host(.tile) .k{justify-items:start;text-align:start;padding:12px 16px}
    :host(.tile) .n{width:100%;gap:12px}
    :host(.soft) .k svg{color:var(--pine)}
    .k svg.i{stroke-width:1.8;width:18px;height:18px}
  `
})
