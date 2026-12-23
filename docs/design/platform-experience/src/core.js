/* 框架层：渲染、路由、浮层、焦点、撤销、下载 */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const S = { q: '', lib: '', kind: '', sel: [], act: null, dlg: [], menu: null, toast: null, bg: '', f: {}, dirty: null, run: null, sim: {}, tab: {} };
const A = {}, M = {}, DLG = {}, MENU = {};
const mobile = () => innerWidth < 760;

const ICO = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>', grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>', folder: '<path d="M3.5 6h6l2 2.5h9V19h-17z"/>', shield: '<path d="M12 3.5l7.5 3V12c0 4.6-3.2 7.4-7.5 8.6C7.7 19.400 4.500 16.600 4.500 12V6.500z"/>',
  basket: '<path d="M4 9.500h16l-1.500 10h-13zM8 9.500l2.500-5.500M16 9.500l-2.500-5.500"/>', user: '<circle cx="12" cy="8" r="3.500"/><path d="M5 19.500c.8-3.600 3.500-5.500 7-5.500s6.200 1.900 7 5.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M4.500 12.500l5 5 10-10.500"/>',
  copy: '<path d="M9 9h11v11H9zM6 15H4V4h11v2"/>', down: '<path d="M12 4v11.500M7.500 11.500L12 16l4.500-4.500M4.500 20h15"/>', up: '<path d="M12 16V4.500M7.500 9L12 4.500 16.500 9M4.500 20h15"/>', trash: '<path d="M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13"/>', chev: '<path d="M7 10l5 5 5-5"/>', right: '<path d="M9.500 6.500L15 12l-5.500 5.500"/>', back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  more: '<path d="M5 11h2v2H5zM11 11h2v2h-2zM17 11h2v2h-2z" fill="currentColor"/>', spark: '<path d="M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM18.500 15.500l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9z" fill="currentColor" stroke="none"/>', move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>', part: '<path d="M4 4h5M4 4v5M20 4h-5M20 4v5M4 20h5M4 20v-5M20 20h-5M20 20v-5M9 9h6v6H9z"/>',
  rot: '<path d="M19 12.500a7 7 0 1 1-2-5.500l2.500 2.500M19.500 4.500v5h-5"/>', flip: '<path d="M12 3v18M9 6v12H3zM15 6v12h6z"/>', undo: '<path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>', redo: '<path d="M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3"/>', half: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500a8.500 8.500 0 0 1 0 17z" fill="currentColor"/>', compare: '<path d="M12 3v18M4 6h5v12H4zM15 6h5v12h-5z"/>',
  hist: '<path d="M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 7.500V12l3 2"/>', send: '<path d="M12 20V5M5.500 11L12 4.500 18.500 11"/>', stop: '<path d="M7 7h10v10H7z" fill="currentColor"/>', gear: '<path d="M4 7h16M4 12h16M4 17h16"/><path d="M7 5h4v4H7zM13 10h4v4h-4zM8 15h4v4H8z" fill="var(--bg)"/>', ext: '<path d="M14 4.500h5.500V10M10.500 13.500l9-9M18 14v5.500H4.500V6H10"/>', book: '<path d="M5 4h14v16H5zM9 4v16"/>', box: '<path d="M3.500 4.500h17v4h-17zM5 8.500v11h14v-11M9.500 13h5"/>',
  demo: '<path d="M8 3h8M9.500 3v6L4.500 20h15L14.500 9V3M7.500 14h9"/>', warn: '<path d="M12 4l9 16H3zM12 10v4.500M12 16.800v.5"/>', out: '<path d="M10 4.500H5v15h5M14.500 8l4.500 4-4.500 4M9 12h10"/>', key: '<circle cx="8" cy="12" r="4"/><path d="M12 12h8.500M17 12v3.500M20 12v2.500"/>', edit: '<path d="M15.500 4.500l4 4L9 19H5v-4z"/>', layers: '<path d="M12 4l8.500 4.500L12 13 3.500 8.500zM3.500 13L12 17.500 20.500 13"/>', eye: '<path d="M2.500 12s3.500-6 9.500-6 9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6z"/><circle cx="12" cy="12" r="2.500"/>', target: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
};
const ic = (n, s = 16) => `<svg class="ic" data-raw="ic-${n}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${ICO[n]}</svg>`;
const mark = (s = 24) => `<svg class="mark" data-raw="mark" width="${s}" height="${s}" viewBox="0 0 26 26" aria-hidden="true"><path d="M1 1H7V25H1Z"/><path d="M9 1H18V7H9Z"/><path class="hot" d="M20 1H25V18H20Z"/><path d="M9 12H18V18H9Z"/><path d="M9 20H18L25 25H15Z"/></svg>`;
/* 控件 */
const at = o => Object.entries(o).map(([k, v]) => k.startsWith('aria-') && typeof v === 'boolean' ? ` ${k}="${v}"` : v === false || v == null ? '' : v === true ? ` ${k}` : ` ${k}="${esc(v)}"`).join('');
const btn = (label, a, o = {}) => { const { i, c = '', v, only, ...r } = o; return `<button type="button" class="btn ${c}${only ? ' only' : ''}" data-a="${a}"${at({ 'data-v': v, 'aria-label': only ? label : null, title: only ? label : null, ...r })}>${i ? ic(i) : ''}${only ? '' : `<span>${label}</span>`}</button>`; };
const link = (label, href, o = {}) => `<a class="btn ${o.c || ''}" href="#${href}"${at({ 'aria-label': o.al })}>${o.i ? ic(o.i) : ''}<span>${label}</span></a>`;
const fid = m => 'f-' + m.replace(/\W/g, '-');
const get = m => m.split('.').reduce((o, k) => o?.[k], S);
const put = (m, v) => { const k = m.split('.'), l = k.pop(), o = k.reduce((o, x) => o[x] ??= {}, S); o[l] = v; };
const field = (label, m, o = {}) => { const { type = 'text', hint, err, area, c = '', rows = 3, opt, ...r } = o, id = fid(m), v = get(m) ?? '';
  return `<div class="field ${c}"><label for="${id}">${label}${opt ? '<small>选填</small>' : ''}</label>${area ? `<textarea id="${id}" data-m="${m}" rows="${rows}"${at({ 'aria-invalid': !!err, 'aria-describedby': err || hint ? id + '-h' : null, ...r })}>${esc(v)}</textarea>` : `<input id="${id}" type="${type}" data-m="${m}" value="${esc(v)}"${at({ 'aria-invalid': !!err, 'aria-describedby': err || hint ? id + '-h' : null, ...r })}>`}${err ? `<p class="err" id="${id}-h">${err}</p>` : hint ? `<p class="hint" id="${id}-h">${hint}</p>` : ''}</div>`; };
const pick = (label, m, opts, o = {}) => { const id = fid(m), v = get(m) ?? ''; return `<div class="field ${o.c || ''}"><label for="${id}"${o.hide ? ' class="vh"' : ''}>${label}</label><select id="${id}" data-m="${m}"${at({ disabled: o.disabled, 'data-then': o.then })}>${opts.map(([a, b]) => `<option value="${esc(a)}"${String(a) === String(v) ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>${o.hint ? `<p class="hint">${o.hint}</p>` : ''}</div>`; };
const toggle = (label, on, a, o = {}) => `<button type="button" class="switch" role="switch" aria-checked="${!!on}" data-a="${a}"${at({ 'data-v': o.v, disabled: o.disabled, 'aria-label': label })}><i></i></button>`;
const box = (label, on, a, v, o = {}) => `<button type="button" class="box" role="checkbox" aria-checked="${on === 'mixed' ? 'mixed' : !!on}" data-a="${a}" data-v="${esc(v ?? '')}"${at({ disabled: o.disabled })}><i>${on === true ? ic('check', 12) : on === 'mixed' ? '<b></b>' : ''}</i><span>${label}</span></button>`;
const seg = (label, cur, a, opts) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, t, i]) => `<button type="button" data-a="${a}" data-v="${v}" aria-pressed="${String(cur) === String(v)}"${i ? ` aria-label="${t}" title="${t}"` : ''}>${i ? ic(i) : t}</button>`).join('')}</div>`;
const tag = (t, c = '') => `<span class="tag ${c}">${t}</span>`;
const searchBox = (m, ph, o = {}) => `<div class="search ${o.c || ''}">${ic('search')}<input type="search" data-m="${m}" value="${esc(get(m) || '')}" placeholder="${ph}" aria-label="${ph}" autocomplete="off"${at({ id: o.id })}>${get(m) ? `<button type="button" data-a="clearq" data-v="${m}" aria-label="清空搜索">${ic('x', 14)}</button>` : o.kbd ? `<kbd>${o.kbd}</kbd>` : ''}</div>`;
const empty = (t, d, acts = '') => `<div class="empty"><strong>${t}</strong><p>${d}</p><div class="row">${acts}</div></div>`;
A.clearq = el => { put(el.dataset.v, ''); $(`[data-m="${el.dataset.v}"]`)?.focus(); };

/* 增量更新：保留焦点、滚动与输入法状态 */
function patch(x, y) {
  if (x.nodeType !== 1) { if (x.data !== y.data) x.data = y.data; return; }
  for (const { name } of [...x.attributes]) if (!y.hasAttribute(name) && name !== 'inert') x.removeAttribute(name);
  const raw = x.dataset.raw && x.dataset.raw === y.dataset.raw;
  for (const { name, value } of [...y.attributes]) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
  if (raw || x.hasAttribute('data-keep')) return;
  const n = x.nodeName;
  if (n === 'INPUT') { const v = y.getAttribute('value') ?? ''; if (x.type !== 'file' && x.value !== v) x.value = v; return; }
  if (n === 'TEXTAREA') { if (x.value !== y.value) x.value = y.value; return; }
  kids(x, y); if (n === 'SELECT') x.value = y.value;
}
function kids(a, b) {
  const keyed = new Map(); for (const c of a.children) if (c.dataset.k) keyed.set(c.dataset.k, c);
  let cur = a.firstChild;
  for (const y of [...b.childNodes]) {
    const k = y.dataset?.k, hit = k && keyed.get(k);
    if (hit) { if (hit !== cur) a.insertBefore(hit, cur); else cur = cur.nextSibling; patch(hit, y); }
    else if (!k && cur && cur.nodeName === y.nodeName && !cur.dataset?.k) { const x = cur; cur = cur.nextSibling; patch(x, y); }
    else a.insertBefore(y, cur);
  }
  while (cur) { const x = cur.nextSibling; cur.remove(); cur = x; }
}
const morph = (el, html) => { const t = document.createElement('template'); t.innerHTML = html; kids(el, t.content); };
let queued; const paint = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; render(); }); };

/* 路由 */
let path = '';
const route = () => { const [p, q] = (location.hash.slice(1) || '/find').split('?'); return { p: p.split('/').filter(Boolean), q: new URLSearchParams(q) }; };
const go = h => { location.hash = h; };
const isDirty = () => !!S.dirty;
function leave(next) { if (S.dirty) { openDlg('leave', { next }); return false; } next(); return true; }
addEventListener('hashchange', () => {
  const h = location.hash; if (h === path) return;
  if (S.dirty && h.split('?')[0] !== path.split('?')[0]) { history.replaceState(null, '', path); openDlg('leave', { next: () => go(h.slice(1)) }); return; }
  const same = h.split('?')[0] === path.split('?')[0]; path = h;
  if (!same) { Object.assign(S, { sel: [], act: null, menu: null, dlg: [], q: '', f: {}, cmp: null, tool: 'move', parts: [], grp: '' }); }
  onRoute(); render(); if (!same) { $('#main')?.scrollTo(0, 0); $('#main h1')?.focus({ preventScroll: true }); }
});
addEventListener('beforeunload', e => { if (S.dirty) e.preventDefault(); });

/* 浮层：对话框栈 + 菜单。打开时移入焦点，关闭时还给触发元素 */
function openDlg(type, o = {}) { S.menu = null; S.dlg.push({ type, k: nid('d'), from: document.activeElement, ...o }); S.err = {}; render(); focusIn('.layer:last-child [role=dialog]'); }
function closeDlg() { const d = S.dlg.pop(); d?.onClose?.(); render(); refocus(d?.from); }
const refocus = el => { if (el?.isConnected && !el.closest('[inert]')) el.focus({ preventScroll: true }); else (S.dlg.length ? $('.layer:last-child [role=dialog]') : $('#main'))?.focus({ preventScroll: true }); };
const focusIn = s => { const d = $(s); if (!d) return; (d.querySelector('[data-focus]') || (mobile() ? d : d.querySelector('.body input:not([type=file]), .body textarea, .body select, .body button') || d)).focus({ preventScroll: true }); };
A.close = () => closeDlg();
function openMenu(type, el, o = {}) { if (S.menu?.type === type && S.menu.el === el) return closeMenu(); const r = el.getBoundingClientRect(); S.menu = { type, el, r: { l: r.left, t: r.top, b: r.bottom, rr: r.right }, ...o }; render(); const m = $('#menu'); if (m) { place(m); (m.querySelector('[aria-checked=true],[data-focus]') || m.querySelector('button,a,input'))?.focus({ preventScroll: true }); } }
function closeMenu(back = true) { const m = S.menu; S.menu = null; render(); if (back) refocus(m?.el); }
function place(m) { if (mobile()) return; const { l, t, b, rr } = S.menu.r, w = m.offsetWidth, h = m.offsetHeight; m.style.left = Math.max(8, Math.min(S.menu.right ? rr - w : l, innerWidth - w - 8)) + 'px'; m.style.top = (b + 6 + h > innerHeight - 8 && t - h - 6 > 8 ? t - h - 6 : Math.min(b + 6, Math.max(8, innerHeight - h - 8))) + 'px'; }
const mi = (label, a, o = {}) => `<button type="button" role="${o.on != null ? 'menuitemradio' : 'menuitem'}" class="mi ${o.c || ''}" data-a="${a}"${at({ 'data-v': o.v, disabled: o.disabled, 'aria-checked': o.on != null ? String(!!o.on) : null })}>${o.i ? ic(o.i) : o.lead || ''}<span>${label}${o.d ? `<small>${o.d}</small>` : ''}</span>${o.on ? ic('check', 14) : ''}</button>`;

/* 提示与撤销：可逆操作立即生效并给撤销，不可逆操作才确认 */
let toastT;
function toast(text, o = {}) { clearTimeout(toastT); S.toast = { text, id: nid('t'), ...o }; paint(); toastT = setTimeout(() => { S.toast = null; paint(); }, o.undo || o.act ? 8000 : 4200); }
function doIt(text, fn) { const before = JSON.stringify(db), r = fn(); save(); toast(text, { undo: before }); return r; }
A.undo = () => { const t = S.toast; if (!t?.undo) return; const keep = { session: db.session, theme: db.theme, pal: db.pal, ...(t.sess ? {} : { sessions: db.sessions }) }; db = Object.assign(JSON.parse(t.undo), keep); S.sel = []; save(); toast('已撤销'); $('#main')?.focus({ preventScroll: true }); };
A.toastact = () => { const f = S.toast?.go; S.toast = null; f?.(); };
A.toastx = () => { S.toast = null; };

/* 剪贴板与文件 */
async function copy(text, what) {
  let ok = false; try { await navigator.clipboard.writeText(text); ok = true; } catch { const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; const f = document.activeElement; document.body.append(t); t.select(); try { ok = document.execCommand('copy'); } catch { } t.remove(); f?.focus?.({ preventScroll: true }); }
  if (S.sim.clip) ok = false;
  ok ? toast(`已复制${what}`, { code: text.length < 90 ? text : '' }) : openDlg('manual', { text, what });
}
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
function zip(files) {
  const E = new TextEncoder(), out = [], cd = []; let off = 0;
  for (const [name, text] of files) {
    const n = E.encode(name), d = E.encode(text); let c = ~0; for (const b of d) c = CRC[(c ^ b) & 255] ^ c >>> 8; c = ~c >>> 0;
    const h = (sig, extra, tail) => { const b = new DataView(new ArrayBuffer(30 + extra)); let o = 0; const w2 = v => { b.setUint16(o, v, true); o += 2; }, w4 = v => { b.setUint32(o, v, true); o += 4; }; w4(sig); if (extra) w2(20); w2(20); w2(0x800); w2(0); w2(0); w2(0x5D97); w4(c); w4(d.length); w4(d.length); w2(n.length); w2(0); if (extra) { w2(0); w2(0); w2(0); w4(0); w4(off); } return new Uint8Array(b.buffer); };
    const L = h(0x04034b50, 0); out.push(L, n, d); cd.push(h(0x02014b50, 16), n); off += L.length + n.length + d.length;
  }
  const size = cd.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...out, ...cd, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
function saveFile(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
const cssOf = (cfg, icons) => `@font-face {\n  font-family: "${cfg.family}";\n  src: ${cfg.formats.map(f => `url("${cfg.dir}${cfg.file}.${f}") format("${f === 'ttf' ? 'truetype' : f}")`).join(',\n       ')};\n}\n.${cfg.base} {\n  font-family: "${cfg.family}" !important;\n  font-style: normal;\n  -webkit-font-smoothing: antialiased;\n}\n` + icons.filter(i => i.mode === 'font').map(i => `.${cfg.prefix}${i.slug}::before { content: "\\${i.u}"; }`).join('\n') + '\n';
function zipRelease(P, r) {
  const f = `${P.slug}-v${r.v}`; saveFile(f + '.zip', zip([[f + '/README.txt', `${P.name} v${r.v}\n演示包：SVG、CSS、清单和许可为真实内容；字体文件需由正式产品编译，此处不含。\n`], [`${f}/${r.cfg.file}.css`, cssOf(r.cfg, r.icons)], [f + '/icons.json', JSON.stringify(r.icons.map(i => ({ slug: i.slug, name: i.name, unicode: i.u, mode: i.mode })), null, 2)], [f + '/LICENSES.txt', r.icons.map(i => `${i.slug}\t${i.src.label}\t${i.src.lic}`).join('\n')], ...r.icons.map(i => [`${f}/svg/${i.slug}.svg`, svgFile(i.p, i.t)])]));
  toast(`已下载 ${f}.zip`);
}
function exportSvgs(name, list) { list.length === 1 ? saveFile(list[0].slug + '.svg', svgFile(list[0].p, list[0].t)) : saveFile(name + '-svg.zip', zip(list.map(i => [`${i.lib ? i.lib + '/' : ''}${i.slug}.svg`, svgFile(i.p, i.t)]))); toast(`已导出 ${list.length} 枚 SVG`); }

/* 事件 */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (S.menu && !e.target.closest('#menu') && !(el && S.menu.el === el)) { S.menu = null; if (!el) return render(); }
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') { if (e.target.classList?.contains('mask') && !S.dlg.at(-1)?.hard) closeDlg(); return; }
  const inMenu = el.closest('#menu'), m = S.menu; if (inMenu && !el.hasAttribute('data-stay')) { S.menu = null; }
  A[el.dataset.a]?.(el, e, m); if (inMenu && !S.menu && !S.dlg.length && document.activeElement === document.body) refocus(m?.el); paint();
});
document.addEventListener('input', e => { const m = e.target.dataset?.m; if (!m) return; put(m, e.target.value); M[m]?.(e.target.value, e.target); paint(); });
document.addEventListener('change', e => { const t = e.target.dataset?.then; if (t) { A[t]?.(e.target, e); paint(); } });
document.addEventListener('submit', e => { e.preventDefault(); const a = e.target.dataset.a; if (a) { A[a](e.target, e); paint(); } });
addEventListener('resize', () => { if (S.menu) S.menu = null; paint(); });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => paint());
const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.nodeName);
document.addEventListener('keydown', e => {
  if (e.isComposing) return;
  const lay = S.menu ? $('#menu') : S.dlg.length ? $('.layer:last-child [role=dialog]') : null;
  if (e.key === 'Escape') { if (S.menu) { closeMenu(); } else if (S.dlg.length) { if (!S.dlg.at(-1).hard) closeDlg(); } else if (!escape(e)) return; e.preventDefault(); return; }
  if (S.menu && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && e.target.nodeName !== 'SELECT') { const b = $$('button:not(:disabled),a,input', lay), i = b.indexOf(document.activeElement); e.preventDefault(); b[e.key === 'Home' ? 0 : e.key === 'End' ? b.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus(); return; }
  if (e.key === 'Tab' && lay) { const f = $$('button:not(:disabled),a[href],input,select,textarea,[tabindex="0"]', lay).filter(x => x.offsetParent && x.tabIndex >= 0); if (!f.length) return e.preventDefault(); const i = f.indexOf(document.activeElement); if (S.menu) { e.preventDefault(); return closeMenu(); } if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && me()) { e.preventDefault(); if (S.dlg.at(-1)?.type === 'cmd') closeDlg(); else { S.f.cmd = ''; openDlg('cmd'); } return; }
  if (lay) { if (S.dlg.at(-1)?.type === 'cmd') cmdKey(e); return; }
  pageKey(e);
});
