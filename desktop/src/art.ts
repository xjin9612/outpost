export const paths = {
  settings: 'M10 2h4l.7 2.5 2 .9L19 4.2 21.8 7l-1.2 2.3.9 2 2 .7v3l-2.6.6-.9 1.8.9 2.1-2.7 2.2-2.2-1.3-1.8.6-.7 2H10l-.7-2.4-2-.8-2 1-2.7-2.6 1-2.2-.7-1.9-2.2-.7v-3.5L3 9.2l.9-2-1-2L5.5 3l2.3 1.3 1.7-.6zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  cube: 'M12 2 21 7 21 17 12 22 3 17 3 7 12 2ZM3 7 12 12 21 7M12 12V22',
  terminal: 'M4 5h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM7 10l3 3-3 3m6 0h4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  container: 'M3 7h18v11H3zM7.5 10v5M12 10v5M16.5 10v5',
  compact: 'M4 10h6V4M10 10 3 3M20 14h-6v6M14 14l7 7',
  drive: 'M3 14l2-9h14l2 9M3 14h18v5H3zM6 16.5h1m3 0h1',
  backup: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  arrow: 'M9 5l7 7-7 7',
  log: 'M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h5',
  update: 'M12 16V3M6.5 8.5 12 3l5.5 5.5M4 14v6h16v-6',
  tools: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  details: 'M4 5h16v14H4zM4 10h16M10 10v9',
  warn: 'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3ZM12 9v4m0 3v.5',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  review: 'M5 4h14v17H5zM9 4V2h6v2M9 13l2 2 4-5',
  package: 'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  back: 'M20 12H4m7 7-7-7 7-7',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6'
};

/** 首頁與進度頁的插圖 */
export function machine(): string {
  const slab = (y: number, top: string, left: string, right: string) => `<g transform="translate(0 ${y})" stroke-linejoin="round">
    <path fill="${right}" d="M68 56h144v14q0 3-5 6l-60 33q-7 4-14 0L73 76q-5-3-5-6Z"/>
    <path fill="${left}" d="M68 56h72v55q-4 0-7-2L73 76q-5-3-5-6Z"/>
    <path fill="${top}" d="M73 50 133 17q7-4 14 0l60 33q11 6 0 12l-60 33q-7 4-14 0L73 62q-11-6 0-12Z"/>
    <path d="M70 60l63 35q7 4 14 0l63-35" stroke="#fff" opacity=".45" fill="none"/>
    <g fill="#103e32" transform="translate(79 71) skewY(29)">
      ${Array.from({length:10},(_,i)=>`<rect x="${i*3.5}" width="1.6" height="6" rx=".8" opacity=".65"/>`).join('')}
    </g>
    <g transform="translate(158 95) skewY(-29)" fill="#c5ffcd">
      <rect width="13" height="3" rx="1.5"/><circle cx="19" cy="1.5" r="1.6"/>
    </g>
  </g>`
  return `<svg aria-hidden="true" class="machine" viewBox="0 0 280 188">
    <defs>
      <pattern id="dots" width="18" height="10" patternUnits="userSpaceOnUse"><path d="M0 0l18 10m0-10L0 10" stroke="currentColor" opacity=".18" stroke-width=".6"/><circle r="1.3" fill="currentColor"/><circle cx="9" cy="5" r=".65" fill="currentColor"/></pattern>
      <radialGradient id="fade"><stop offset=".5" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
      <mask id="edge"><ellipse cx="140" cy="101" rx="148" ry="94" fill="url(#fade)"/></mask>
      <linearGradient id="cap" x2=".8" y2=".9"><stop stop-color="#4ea78b"/><stop offset="1" stop-color="#137459"/></linearGradient>
      <linearGradient id="metal"><stop stop-color="#ecf5f0"/><stop offset="1" stop-color="#bed4cb"/></linearGradient>
    </defs>
    <path fill="url(#dots)" mask="url(#edge)" opacity=".65" d="M0 0h280v188H0z"/>
    <g stroke="currentColor" stroke-width="1.2" fill="none" stroke-linecap="round">
      <path d="M100 80 54 55V32M178 90l58-33v-9M104 134l-36 20H44M193 121l31 17h23M82 101 46 81 26 92" stroke-dasharray="3 4"/>
      <circle cx="54" cy="29" r="3"/><circle cx="236" cy="45" r="3"/><circle cx="41" cy="154" r="3"/><circle cx="250" cy="138" r="3"/>
      <path d="M201 18h8m-4-4v8M28 118h8m-4-4v8M248 91h8m-4-4v8"/>
    </g>
    <path fill="#073126" opacity=".15" d="m59 130 81 46 81-46-81-46z"/>
    ${slab(54,'url(#metal)','#adc8bf','#567c73')}
    ${slab(27,'#edf7f2','#cee2da','#658e80')}
    ${slab(0,'url(#cap)','#12654f','#084c3d')}
    <g transform="matrix(1 .55 -1 .55 141 31)" fill="none" stroke="white" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
      <path d="m8 14 10 10L8 34m17 0h12"/>
    </g>
  </svg>`
}
