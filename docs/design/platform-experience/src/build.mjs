// 把 src 合成单文件：node build.mjs
import fs from 'node:fs'; const d = new URL('.', import.meta.url), r = f => fs.readFileSync(new URL(f, d), 'utf8');
const js = ['engine', 'data', 'core', 'shell', 'project', 'ai', 'admin'].map(f => r(f + '.js')).join('\n').replace(/<\/script/gi, '<\\/script');
fs.writeFileSync(new URL('../index.html', d), `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Rinova Iconfont</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 26'%3E%3Cpath d='M1 1H7V25H1ZM9 1H18V7H9ZM9 12H18V18H9ZM9 20H18L25 25H15Z' fill='%23171C26'/%3E%3Cpath d='M20 1H25V18H20Z' fill='%2333599A'/%3E%3C/svg%3E">
<style>${r('style.css')}</style></head><body><noscript>这个 Demo 需要启用 JavaScript。</noscript><div id="app"></div><div id="layers"></div><div id="pop"></div><div id="tip" role="status" aria-live="polite"></div>
<script>${js}</script></body></html>
`);
