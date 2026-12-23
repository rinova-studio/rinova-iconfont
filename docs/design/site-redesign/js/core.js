/* Demo 核心：状态、路由、渲染、事件委托、浮层与通用组件。 */
(function () {
  const STORE = 'rinova_redesign_demo_v1';
  const SEED = window.RI_SEED;
  const GL = window.RI_GLYPHS;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- 界面图标（与示例图形区分，统一 1.6 线宽） ---------- */
  const UI = {
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20',
    basket: 'M4 9h16l-1.5 11h-13zM8.5 9 12 4l3.5 5M9 13v3M15 13v3',
    palette: 'M12 3a9 9 0 1 0 0 18V3z',
    user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-3.6 3.1-6 7-6s7 2.4 7 6',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
    download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
    chevron: 'M6 9l6 6 6-6',
    chevronR: 'M9 6l6 6-6 6',
    chevronL: 'M15 6l-6 6 6 6',
    back: 'M19 12H5M11 6l-6 6 6 6',
    close: 'M6 6l12 12M18 6 6 18',
    check: 'M5 12.5 10 17.5 19 7',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z',
    copy: 'M8 8h12v12H8zM4 16V4h12',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    edit: 'M4 20h4L19 9l-4-4L4 16z',
    folderIn: 'M3 6h6l2 2h10v12H3zM12 11v6M9 14h6',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
    folder: 'M3 6h6l2 2h10v12H3z',
    admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v8',
    send: 'M12 19V5M6 11l6-6 6 6',
    stop: 'M7 7h10v10H7z',
    undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
    redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
    move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
    crop: 'M6 2v16h16M2 6h16v16',
    rotate: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    flip: 'M12 3v18M8 7 3 12l5 5zM16 7l5 5-5 5z',
    zoomIn: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20M10.5 8v5M8 10.5h5',
    zoomOut: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 20 20M8 10.5h5',
    reset: 'M4 12a8 8 0 1 0 2.3-5.7L4 8.6M4 4v4.6h4.6',
    compare: 'M4 5h7v14H4zM13 5h7v14h-7z',
    contrast: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18',
    focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    sidebar: 'M3 4h18v16H3zM9 4v16',
    branch: 'M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9c0 5-12 3-12 9',
    image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6',
    library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 2.5 15.5-3.5 1z',
    projects: 'M3 7h18v13H3zM7 7V4h10v3',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    book: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-5a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h6z',
    archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
    key: 'M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11.5 11H21M18 11v3M15 11v2',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    cloud: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z',
    offline: 'M3 3l18 18M8.5 16a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 4-2.3M2 9a15 15 0 0 1 4.4-2.7M14.5 10a10 10 0 0 1 4.5 2.5M17.5 6.3A15 15 0 0 1 22 9',
    logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
    filter: 'M3 5h18l-7 8v6l-4 2v-8z',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    tag: 'M3 12V3h9l9 9-9 9z',
    warn: 'M12 3 2 20h20zM12 10v4M12 17h.01',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
    play: 'M8 5l11 7-11 7z',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    hold: 'M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8',
    cmd: 'M9 6a3 3 0 1 0-3 3h3zM9 9V6M15 6a3 3 0 1 1 3 3h-3zM15 9V6M9 15a3 3 0 1 1-3-3h3zM9 15v3M15 15a3 3 0 1 0 3-3h-3zM15 15v3M9 9h6v6H9z',
  };
  function I(name, size, extra) {
    const d = UI[name] || UI.info;
    const s = size ? ` width="${size}" height="${size}"` : ' width="16" height="16"';
    return `<svg viewBox="0 0 24 24"${s} fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra || ''}><path d="${d}"/></svg>`;
  }

  /* ---------- 示例图形渲染（含光学参数 / AI 版本参数） ---------- */
  function glyph(slug, p = {}, size) {
    const g = GL.bySlug[slug] || GL.bySlug.star;
    const sw = p.sw ?? 1.8;
    const scale = p.scale ?? 1, rot = p.rot ?? 0, dx = p.dx ?? 0, dy = p.dy ?? 0;
    const fx = p.flip ? -1 : 1;
    const t = `translate(${12 + dx} ${12 + dy}) rotate(${rot}) scale(${scale * fx} ${scale}) translate(-12 -12)`;
    const join = p.join || 'round', cap = p.cap || (join === 'miter' ? 'square' : 'round');
    const fill = p.fill ? 'currentColor' : 'none';
    const badge = p.badge ? `<circle cx="19" cy="5" r="2.6" fill="currentColor" stroke="none"/>` : '';
    const spark = p.spark ? `<path d="M19.5 1.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="currentColor" stroke="none"/>` : '';
    const plus = p.plus ? `<path d="M18 2.5v6M15 5.5h6" stroke-width="${sw}"/>` : '';
    const sz = size ? ` width="${size}" height="${size}"` : '';
    return `<svg viewBox="0 0 24 24"${sz} fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="${cap}" stroke-linejoin="${join}" aria-hidden="true" focusable="false"><g transform="${t}"><path d="${g.d}" fill="${fill}"/></g>${badge}${spark}${plus}</svg>`;
  }
  function iconSvg(icon, size) { return glyph(icon.glyph, icon.params || {}, size); }

  /* ---------- 状态与持久化 ---------- */
  function freshState() {
    return {
      v: 1, authed: true, initialized: true, role: 'admin', theme: 'slate', invert: false, offline: false, simulateFail: false,
      projects: clone(SEED.projects), basket: clone(SEED.basket), sessions: clone(SEED.seedSessions), members: clone(SEED.members),
      ai: clone(SEED.ai), tokens: clone(SEED.tokens), autoBackups: clone(SEED.autoBackups), siteBackups: clone(SEED.siteBackups), sources: clone(SEED.sources),
      offlineSync: true, profile: { name: '林设计', login: 'lin' }, recent: [],
    };
  }
  let state;
  try { state = JSON.parse(localStorage.getItem(STORE)); } catch (e) { state = null; }
  if (!state || state.v !== 1) state = freshState();
  let saveTimer = 0;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} }, 120); }
  function reset() { localStorage.removeItem(STORE); state = freshState(); App.state = state; applyTheme(); location.hash = '#/home'; render(); toast('演示数据已重置'); }

  /* 页面级临时 UI 状态（不持久化） */
  const ui = { selected: new Set(), selecting: false, inspect: null, dark: false, query: '', group: 'all', filter: 'all' };

  function applyTheme() {
    const r = document.documentElement;
    r.classList.remove('theme-slate', 'theme-terracotta', 'theme-sage');
    r.classList.add('theme-' + state.theme);
    r.classList.toggle('invert', !!state.invert);
  }

  /* ---------- 路由 ---------- */
  function parseHash() {
    const raw = (location.hash || '#/home').slice(1);
    const [path, qs] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    const query = Object.fromEntries(new URLSearchParams(qs || ''));
    return { parts, query, path: '/' + parts.join('/') };
  }
  function go(hash, opts = {}) {
    if (opts.replace) history.replaceState(null, '', hash); else location.hash = hash;
    if (opts.replace) onRoute();
  }
  const pages = {};
  function page(name, def) { pages[name] = def; }
  let route = parseHash();
  let lastPageKey = '';
  let guard = null; /* 离页守卫：返回 true 表示需要拦截 */
  function onRoute() {
    const next = parseHash();
    if (guard && guard.check && guard.check(next)) {
      const target = location.hash;
      history.replaceState(null, '', '#' + route.path + (Object.keys(route.query).length ? '?' + new URLSearchParams(route.query) : ''));
      guard.prompt(target);
      return;
    }
    route = next;
    closeAllOverlays();
    const key = route.parts.slice(0, 3).join('/');
    if (key !== lastPageKey) { ui.selected.clear(); ui.selecting = false; ui.inspect = null; ui.query = ''; ui.group = 'all'; ui.filter = 'all'; guard = null; }
    render({ scrollTop: key !== lastPageKey });
    lastPageKey = key;
  }

  function resolve() {
    const p = route.parts;
    if (!state.initialized) return ['setup'];
    if (!state.authed) return ['login'];
    const map = { home: 'home', use: 'use', projects: 'projects', wb: 'workbench', admin: 'admin', profile: 'profile', login: 'login', setup: 'setup' };
    const name = map[p[0]] || 'home';
    if (name === 'admin' && state.role !== 'admin') return ['forbidden'];
    return [name];
  }

  /* ---------- 渲染 ---------- */
  function render(opts = {}) {
    const root = document.getElementById('app');
    const [name] = resolve();
    const def = pages[name] || pages.home;
    const mainEl = document.getElementById('main');
    const prevScroll = mainEl ? mainEl.scrollTop : 0;
    const keep = captureFocus();
    const keepScrolls = captureScrolls();
    if (def.bare) {
      root.innerHTML = def.render(route);
      root.className = '';
    } else {
      root.className = 'app';
      root.innerHTML = App.shell.masthead(name) + App.shell.banners(name) + `<main class="main" id="main" tabindex="-1">${def.render(route)}</main>` + App.shell.tabbar(name);
    }
    const m = document.getElementById('main');
    if (m) m.scrollTop = opts.scrollTop ? 0 : prevScroll;
    restoreScrolls(keepScrolls);
    restoreFocus(keep);
    def.mount && def.mount(route);
    App.shell.renderDemo();
    document.title = (def.title ? (typeof def.title === 'function' ? def.title(route) : def.title) + ' · ' : '') + 'Rinova Iconfont';
  }
  /* 局部刷新：只重绘当前页主体 */
  function update() { render(); }

  function captureFocus() {
    const a = document.activeElement;
    if (!a || a === document.body) return null;
    const id = a.id || a.getAttribute('data-focus-key');
    if (!id) return null;
    return { id, byKey: !a.id, s: a.selectionStart, e: a.selectionEnd };
  }
  function restoreFocus(k) {
    if (!k) return;
    const el = k.byKey ? document.querySelector(`[data-focus-key="${k.id}"]`) : document.getElementById(k.id);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (k.s != null && el.setSelectionRange) { try { el.setSelectionRange(k.s, k.e); } catch (e) {} }
  }
  function captureScrolls() {
    const out = {};
    document.querySelectorAll('[data-keep-scroll]').forEach((el) => { out[el.getAttribute('data-keep-scroll')] = el.scrollTop; });
    return out;
  }
  function restoreScrolls(m) {
    Object.entries(m).forEach(([k, v]) => { const el = document.querySelector(`[data-keep-scroll="${k}"]`); if (el) el.scrollTop = v; });
  }

  /* ---------- 事件委托 ---------- */
  const actions = {};
  function on(name, fn) { actions[name] = fn; }
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el || el.closest('[disabled]') || el.getAttribute('aria-disabled') === 'true') return;
    const name = el.getAttribute('data-act');
    const fn = actions[name];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-input]');
    if (el && actions[el.getAttribute('data-input')]) actions[el.getAttribute('data-input')](el, ev);
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-change]');
    if (el && actions[el.getAttribute('data-change')]) actions[el.getAttribute('data-change')](el, ev);
  });
  document.addEventListener('pointerenter', (ev) => {
    const t = ev.target;
    if (!(t instanceof HTMLElement) || !t.classList.contains('wave')) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--hit', `${(ev.clientX - r.left).toFixed(1)}px ${(ev.clientY - r.top).toFixed(1)}px`);
  }, true);

  /* ---------- 浮层栈 ---------- */
  const stack = [];
  function layer() { return document.getElementById('overlays'); }
  function pushOverlay(entry) {
    entry.returnFocus = document.activeElement;
    stack.push(entry);
    return entry;
  }
  function closeTop() { const e = stack[stack.length - 1]; if (e) closeOverlay(e); }
  function closeOverlay(e, silent) {
    const i = stack.indexOf(e);
    if (i < 0) return;
    stack.splice(i, 1);
    e.nodes.forEach((n) => n.remove());
    if (e.anchor) e.anchor.setAttribute('aria-expanded', 'false');
    if (!silent && e.onClose) e.onClose();
    if (e.returnFocus && document.contains(e.returnFocus)) e.returnFocus.focus({ preventScroll: true });
  }
  function closeAllOverlays() { while (stack.length) closeOverlay(stack[stack.length - 1], true); }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && stack.length) { ev.preventDefault(); closeTop(); return; }
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); if (state.authed && actions.palette) actions.palette(); return; }
    const top = stack[stack.length - 1];
    if (top && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && top.type === 'menu') {
      const items = [...top.nodes[0].querySelectorAll('[role="option"],[role="menuitem"],[role="menuitemradio"]')].filter((x) => !x.disabled);
      if (!items.length) return;
      ev.preventDefault();
      let i = items.indexOf(document.activeElement);
      i = ev.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[i].focus();
    }
    if (top && ev.key === 'Tab' && (top.type === 'modal' || top.type === 'drawer')) {
      const f = [...top.nodes[top.nodes.length - 1].querySelectorAll('button:not([disabled]),input:not([disabled]),textarea,select,a[href],[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  });
  document.addEventListener('pointerdown', (ev) => {
    const top = stack[stack.length - 1];
    if (!top || !top.dismissOutside) return;
    if (top.nodes.some((n) => n.contains(ev.target))) return;
    if (top.anchor && top.anchor.contains(ev.target)) return;
    closeOverlay(top);
  }, true);

  function html2node(h) { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }
  function position(el, anchor, place = 'bottom-start') {
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let top = r.bottom + 6, left = place.endsWith('end') ? r.right - w : r.left;
    if (place.startsWith('top') || top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    left = Math.min(Math.max(8, left), vw - w - 8);
    el.style.top = top + 'px'; el.style.left = left + 'px';
  }

  /* 锚定气泡 / 菜单 */
  function pop(anchor, inner, o = {}) {
    if (o.toggle && anchor.getAttribute('aria-expanded') === 'true') { const ex = stack.find((s) => s.anchor === anchor); if (ex) { closeOverlay(ex); return null; } }
    const el = html2node(`<div class="popover ${o.cls || ''}" role="${o.role || 'dialog'}" ${o.label ? `aria-label="${esc(o.label)}"` : ''} style="${o.w ? `width:${o.w}px` : ''}">${inner}</div>`);
    layer().appendChild(el);
    position(el, anchor, o.place);
    anchor.setAttribute('aria-expanded', 'true');
    const entry = pushOverlay({ type: o.type || 'pop', nodes: [el], anchor, dismissOutside: true, onClose: o.onClose });
    const f = el.querySelector(o.focus || '[aria-selected="true"],[aria-checked="true"],[role="option"],[role="menuitem"],[role="menuitemradio"],input,button');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 0);
    el.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) closeOverlay(entry); });
    return { el, close: () => closeOverlay(entry) };
  }
  function menu(anchor, items, o = {}) {
    const body = items.map((it) => {
      if (it === '-') return '<div class="sep" role="separator"></div>';
      if (it.label && it.header) return `<div class="label">${esc(it.label)}</div>`;
      const role = o.role === 'listbox' ? 'option' : (it.radio ? 'menuitemradio' : 'menuitem');
      const sel = o.role === 'listbox' ? `aria-selected="${!!it.selected}"` : (it.radio ? `aria-checked="${!!it.selected}"` : '');
      return `<button type="button" role="${role}" ${sel} class="${it.danger ? 'danger' : ''}" data-mi="${esc(it.value ?? it.label)}" ${it.disabled ? 'disabled' : ''}>${it.icon ? I(it.icon) : ''}${it.html || esc(it.label)}${it.meta ? `<span class="faint mono" style="margin-left:auto;font-size:11px">${esc(it.meta)}</span>` : ''}</button>`;
    }).join('');
    const p = pop(anchor, `<div class="menu" role="${o.role === 'listbox' ? 'listbox' : 'menu'}">${body}</div>`, { cls: 'menu-pop', role: 'presentation', type: 'menu', place: o.place, w: o.w, toggle: true });
    if (!p) return;
    p.el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mi]');
      if (!b) return;
      const it = items.find((x) => x !== '-' && String(x.value ?? x.label) === b.getAttribute('data-mi'));
      p.close();
      if (it && it.run) it.run(); else if (o.onPick) o.onPick(b.getAttribute('data-mi'));
    });
    return p;
  }
  /* RSelect：按钮 + listbox */
  function select({ id, value, options, act, label, cls = '', disabled }) {
    const cur = options.find((o) => String(o.v) === String(value)) || options[0];
    return `<button type="button" class="select ${cls}" id="${id}" role="combobox" aria-haspopup="listbox" aria-expanded="false" ${label ? `aria-label="${esc(label)}"` : ''} data-act="__select" data-select-act="${act}" data-options='${esc(JSON.stringify(options))}' data-value="${esc(value)}" ${disabled ? 'disabled' : ''}><span class="val">${esc(cur ? cur.l : '')}</span>${I('chevron')}</button>`;
  }
  on('__select', (el) => {
    const opts = JSON.parse(el.getAttribute('data-options'));
    const v = el.getAttribute('data-value');
    menu(el, opts.map((o) => ({ label: o.l, value: o.v, selected: String(o.v) === v, meta: o.meta, disabled: o.disabled })), {
      role: 'listbox', w: Math.max(el.offsetWidth, 160), onPick: (val) => { const fn = actions[el.getAttribute('data-select-act')]; fn && fn(el, val); },
    });
  });

  /* 就近确认气泡（无蒙层） */
  function confirmNear(anchor, { title, text, ok = '确认', danger = true, onOk }) {
    const p = pop(anchor, `<div class="pop-body"><div class="pop-title">${esc(title)}</div>${text ? `<div class="pop-text">${text}</div>` : ''}<div class="pop-actions"><button class="btn sm" data-close>取消</button><button class="btn sm ${danger ? 'danger solid' : 'primary'}" data-ok>${esc(ok)}</button></div></div>`, { w: 300, place: 'bottom-end', focus: '[data-ok]' });
    if (!p) return;
    p.el.querySelector('[data-ok]').addEventListener('click', () => { p.close(); onOk && onOk(); });
  }

  /* 弹窗 / 抽屉 */
  function modal({ title, sub, body, foot, w, onClose, cls = '', label }) {
    const scrim = html2node(`<div class="scrim modal-scrim"></div>`);
    const el = html2node(`<section class="modal ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label || title)}" style="--w:${w || 560}px"><header class="modal-head"><h2>${esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</h2><button class="btn ghost icon sm" data-close aria-label="关闭">${I('close')}</button></header><div class="modal-body">${body}</div>${foot ? `<footer class="modal-foot">${foot}</footer>` : ''}</section>`);
    layer().append(scrim, el);
    const entry = pushOverlay({ type: 'modal', nodes: [scrim, el], onClose });
    scrim.addEventListener('click', () => closeOverlay(entry));
    el.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) closeOverlay(entry); });
    setTimeout(() => { const f = el.querySelector('[autofocus]') || el.querySelector('.modal-body input, .modal-body textarea, .modal-foot .primary, .modal-foot .btn'); f && f.focus(); }, 30);
    return { el, close: () => closeOverlay(entry), entry };
  }
  function drawer({ title, sub, body, foot, w, onClose, label }) {
    const scrim = html2node(`<div class="scrim"></div>`);
    const el = html2node(`<aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(label || title)}" style="--w:${w || 520}px"><header class="drawer-head"><h2>${esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</h2><button class="btn ghost icon sm" data-close aria-label="关闭">${I('close')}</button></header><div class="drawer-body">${body}</div>${foot ? `<footer class="drawer-foot">${foot}</footer>` : ''}</aside>`);
    layer().append(scrim, el);
    const entry = pushOverlay({ type: 'drawer', nodes: [scrim, el], onClose });
    scrim.addEventListener('click', () => closeOverlay(entry));
    el.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) closeOverlay(entry); });
    setTimeout(() => { const f = el.querySelector('[autofocus]') || el.querySelector('.drawer-head button'); f && f.focus(); }, 30);
    return { el, close: () => closeOverlay(entry), entry, refresh(bodyHtml, footHtml) { el.querySelector('.drawer-body').innerHTML = bodyHtml; if (footHtml != null) el.querySelector('.drawer-foot').innerHTML = footHtml; } };
  }

  /* Toast：可关闭、可带操作、成功/危险/AI 色调 */
  function toast(msg, o = {}) {
    let host = document.querySelector('.toasts');
    if (!host) { host = html2node('<div class="toasts" role="status" aria-live="polite"></div>'); document.body.appendChild(host); }
    const el = html2node(`<div class="toast ${o.tone || ''}"><span class="grow">${esc(msg)}</span>${o.action ? `<button type="button" data-ta>${esc(o.action.label)}</button>` : ''}<button type="button" class="x" aria-label="关闭提示">${I('close', 14)}</button></div>`);
    host.appendChild(el);
    const kill = () => el.remove();
    el.querySelector('.x').addEventListener('click', kill);
    if (o.action) el.querySelector('[data-ta]').addEventListener('click', () => { kill(); o.action.run(); });
    setTimeout(kill, o.timeout || (o.action ? 6000 : 3600));
  }

  /* 提示气泡 */
  let tipEl = null, tipTimer = 0;
  function showTip(t) {
    const text = t.getAttribute('data-tip');
    if (!text) return;
    hideTip();
    tipTimer = setTimeout(() => {
      tipEl = html2node(`<div class="tip" role="tooltip">${esc(text)}</div>`);
      document.body.appendChild(tipEl);
      const r = t.getBoundingClientRect();
      const w = tipEl.offsetWidth;
      tipEl.style.left = Math.min(Math.max(6, r.left + r.width / 2 - w / 2), window.innerWidth - w - 6) + 'px';
      tipEl.style.top = (r.top - tipEl.offsetHeight - 6 < 4 ? r.bottom + 6 : r.top - tipEl.offsetHeight - 6) + 'px';
    }, 380);
  }
  function hideTip() { clearTimeout(tipTimer); if (tipEl) { tipEl.remove(); tipEl = null; } }
  document.addEventListener('pointerover', (e) => { const t = e.target.closest('[data-tip]'); if (t && e.pointerType === 'mouse') showTip(t); });
  document.addEventListener('pointerout', (e) => { if (e.target.closest('[data-tip]')) hideTip(); });
  document.addEventListener('focusin', (e) => { const t = e.target.closest('[data-tip]'); if (t && t.matches(':focus-visible')) showTip(t); });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('pointerdown', hideTip);

  /* ---------- 工具 ---------- */
  function proj(id) { return state.projects.find((p) => p.id === id); }
  function changeCounts(p) {
    const n = p.icons.filter((i) => i.change === 'new').length;
    const m = p.icons.filter((i) => i.change === 'mod').length;
    const d = (p.deleted || []).length;
    return { n, m, d, total: n + m + d };
  }
  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    if (s < 86400 * 30) return Math.floor(s / 86400) + ' 天前';
    return fmtDate(t);
  }
  function fmtDate(t, withTime) {
    const d = new Date(t);
    const pad = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` + (withTime ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}` : '');
  }
  function uid(p = 'x') { return p + Math.random().toString(36).slice(2, 8); }
  function isMobile() { return window.matchMedia('(max-width: 860px)').matches; }
  function setGuard(g) { guard = g; }
  function copy(text, label) { try { navigator.clipboard && navigator.clipboard.writeText(text); } catch (e) {} toast(`已复制${label ? '「' + label + '」' : ''}`, { tone: 'ok' }); }
  function pct(v, min, max) { return ((v - min) / (max - min) * 100).toFixed(1) + '%'; }

  window.addEventListener('hashchange', onRoute);
  window.addEventListener('resize', () => { const top = stack[stack.length - 1]; if (top && top.anchor && document.contains(top.anchor)) position(top.nodes[0], top.anchor); });

  window.App = {
    get state() { return state; }, set state(v) { state = v; },
    ui, I, glyph, iconSvg, esc, clone, save, reset, applyTheme, go, page, pages, on, actions, render, update,
    get route() { return route; }, pop, menu, select, confirmNear, modal, drawer, toast, closeTop, closeAllOverlays, closeOverlay,
    proj, changeCounts, ago, fmtDate, uid, isMobile, setGuard, copy, pct, shell: {}, html2node, onRoute,
    get stack() { return stack; },
  };
})();
