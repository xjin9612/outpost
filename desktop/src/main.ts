const scripts = [
  'components/ui', 'components/button', 'components/field', 'components/choice', 'components/segment', 'components/tabs',
  'components/tags', 'components/logs', 'components/terminal', 'looks/button/swiss', 'looks/field/swiss', 'looks/choice/swiss',
];

// 元件登記時就會畫出文字，要在 i18n 準備好之後依序載入
await import('./i18n.js');
for (const name of scripts) {
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `curio/${name}.js`;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}
await import('./app.js');

export {};
