/* 全局外壳：顶栏、移动底栏、横幅、外观、成员菜单、图标篮、命令面板、演示控制、登录与初始化。 */
(function () {
  const { I, esc, glyph, on } = App;
  const S = () => App.state;

  const LOGO = (size = 26, cls = 'brand-mark') => `<svg class="${cls}" viewBox="3 3 26 26" width="${size}" height="${size}" aria-hidden="true"><path fill="var(--ink)" d="M5 5H10.5V27H5Z"/><path fill="var(--ink)" d="M12.33 5H20.58V10.5H12.33Z"/><path fill="var(--accent)" d="M22.42 5H27V20.58H22.42Z"/><path fill="var(--ink)" d="M12.33 15.08H20.58V20.58H12.33Z"/><path fill="var(--ink)" d="M12.33 22.42H20.58L27 27H17.83Z"/></svg>`;
  App.LOGO = LOGO;

  const THEMES = [
    { id: 'slate', name: '雾蓝石青', hex: '#33599A' },
    { id: 'terracotta', name: '陶土柔砂', hex: '#B5533C' },
    { id: 'sage', name: '鼠尾草玉', hex: '#2E6B5B' },
  ];

  function navItems() {
    const items = [{ id: 'home', label: '首页', href: '#/home', icon: 'home', match: ['home', 'use'] }, { id: 'projects', label: '项目', href: '#/projects', icon: 'projects', match: ['projects', 'workbench'] }];
    if (S().role === 'admin') items.push({ id: 'admin', label: '平台管理', href: '#/admin/members', icon: 'admin', match: ['admin'] });
    return items;
  }

  App.shell.masthead = (pageName) => {
    const s = S();
    const bc = s.basket.length;
    const nav = navItems().map((n) => `<a href="${n.href}" ${n.match.includes(pageName) ? 'aria-current="page"' : ''}>${n.label}</a>`).join('');
    return `<a class="skip-link" href="#main" data-act="skip">跳到主要内容</a>
    <header class="masthead">
      <a class="brand" href="#/home" aria-label="Rinova Iconfont 首页">${LOGO()}<span class="brand-word">Rinova <span>Iconfont</span></span></a>
      <nav class="nav" aria-label="主导航">${nav}</nav>
      <button class="mast-search" data-act="palette" aria-label="搜索项目、图标与操作" aria-keyshortcuts="Meta+K Control+K">${I('search')}<span class="lbl">搜索项目、图标或操作…</span><span class="kbd">⌘K</span></button>
      <div class="mast-tools">
        <button class="mast-btn" data-act="basket" aria-label="图标篮，${bc} 枚">${I('basket', 18)}<span class="lbl">图标篮</span><span class="count-badge ${bc ? 'on' : ''}">${bc}</span></button>
        <button class="mast-btn theme-btn" data-act="appearance" aria-haspopup="dialog" aria-expanded="false">${I('palette', 18)}<span class="lbl">外观</span></button>
        <button class="mast-btn user" data-act="usermenu" aria-haspopup="menu" aria-expanded="false" aria-label="成员菜单：${esc(s.profile.name)}"><span class="avatar">${esc(s.profile.name.slice(0, 1))}<span class="dot ${s.offline ? 'off' : ''}"></span></span><span class="lbl">${esc(s.profile.name)} · ${s.role === 'admin' ? '管理员' : '成员'}</span></button>
      </div>
    </header>`;
  };

  App.shell.tabbar = (pageName) => {
    const s = S();
    const items = [
      { label: '首页', href: '#/home', icon: 'home', match: ['home', 'use'] },
      { label: '项目', href: '#/projects', icon: 'projects', match: ['projects', 'workbench'] },
      { label: '图标篮', href: '#basket', icon: 'basket', act: 'basket', badge: s.basket.length },
      { label: '我的', href: '#/profile', icon: 'user', match: ['profile', 'admin'] },
    ];
    return `<nav class="tabbar" aria-label="底部导航" style="--n:${items.length}">${items.map((t) => `<a href="${t.href}" ${t.act ? `data-act="${t.act}"` : ''} ${t.match && t.match.includes(pageName) ? 'aria-current="page"' : ''}>${I(t.icon, 22)}<span>${t.label}</span>${t.badge ? `<span class="count-badge on">${t.badge}</span>` : ''}</a>`).join('')}</nav>`;
  };

  App.shell.banners = (pageName) => {
    const s = S();
    let out = '';
    if (s.offline) {
      out += `<div class="banner" role="status">${I('offline')}<span class="grow"><b>内网离线模式</b> · 本地上传、字体发布与历史 ZIP 下载照常可用；未同步的外部图库已隐藏。</span><button class="text-btn" data-act="offlineInfo">了解影响</button></div>`;
    }
    return out;
  };

  on('skip', () => { const m = document.getElementById('main'); m && m.focus(); });

  /* 外观：非模态，切换不收起 */
  function appearanceHtml() {
    const s = S();
    return `<div class="pop-body" style="gap:12px">
      <div class="pop-title">外观</div>
      <div role="radiogroup" aria-label="色系" class="menu" style="padding:0">
        ${THEMES.map((t, i) => `<button role="menuitemradio" aria-checked="${s.theme === t.id}" data-theme="${t.id}"><span class="swatch" style="background:${t.hex}"></span>${t.name}<span class="kbd" style="margin-left:auto">${i + 1}</span></button>`).join('')}
      </div>
      <div style="display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);padding-top:12px">${I('moon')}<span style="flex:1">夜间模式</span><button class="switch" role="switch" aria-checked="${!!s.invert}" data-invert aria-label="夜间模式"></button></div>
      <p class="pop-text" style="font-size:12px">快捷键：1 / 2 / 3 切换色系，Shift + D 切换夜间。设置仅保存在本机。</p>
    </div>`;
  }
  on('appearance', (el) => {
    const p = App.pop(el, appearanceHtml(), { w: 248, place: 'bottom-end', toggle: true, label: '外观设置' });
    if (!p) return;
    p.el.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-theme]');
      const inv = ev.target.closest('[data-invert]');
      if (t) { S().theme = t.getAttribute('data-theme'); }
      if (inv) { S().invert = !S().invert; }
      if (t || inv) {
        App.applyTheme(); App.save();
        const focusSel = t ? `[data-theme="${t.getAttribute('data-theme')}"]` : '[data-invert]';
        p.el.innerHTML = appearanceHtml();
        p.el.querySelector(focusSel).focus();
      }
    });
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.target.closest('input,textarea,[contenteditable]') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const idx = ['1', '2', '3'].indexOf(ev.key);
    if (idx >= 0 && !App.stack.length && S().authed) { S().theme = THEMES[idx].id; App.applyTheme(); App.save(); App.toast(`已切换为「${THEMES[idx].name}」`); }
    if (ev.key === 'D' && ev.shiftKey && S().authed) { S().invert = !S().invert; App.applyTheme(); App.save(); }
  });

  on('usermenu', (el) => {
    const s = S();
    App.menu(el, [
      { header: true, label: `${s.profile.name} · @${s.profile.login}` },
      { label: '个人资料与访问令牌', icon: 'user', run: () => App.go('#/profile') },
      ...(s.role === 'admin' ? [{ label: '平台管理', icon: 'admin', run: () => App.go('#/admin/members') }] : []),
      { label: '外观', icon: 'palette', run: () => setTimeout(() => App.actions.appearance(document.querySelector('.mast-btn.user')), 0) },
      '-',
      { label: '退出登录', icon: 'logout', run: () => { s.authed = false; App.save(); App.go('#/login'); App.render(); } },
    ], { place: 'bottom-end', w: 240 });
  });

  on('offlineInfo', (el) => {
    App.pop(el, `<div class="pop-body"><div class="pop-title">离线时仍可用</div><ul class="pop-text" style="display:grid;gap:4px;list-style:disc;padding-left:18px"><li>上传本地 SVG、中文转标识</li><li>已同步的外部图库（Tabler、Lucide、设计组精选）</li><li>字体编译、发布版本与历史 ZIP 下载</li></ul><div class="pop-title" style="margin-top:6px">暂不可用</div><p class="pop-text">未同步的在线图库（Phosphor）、云端 AI 模型。内网模型不受影响。</p></div>`, { w: 320 });
  });

  /* ---------- 图标篮 ---------- */
  const basketUi = { sel: new Set(), target: null, phase: 'list' };
  function basketItems() {
    return S().basket.map((b, i) => { const p = App.proj(b.pid); const ic = p && p.icons.find((x) => x.slug === b.slug); return ic ? { ...b, i, ic, p } : null; }).filter(Boolean);
  }
  function basketBody() {
    const items = basketItems();
    if (!items.length) return `<div class="empty"><div class="art">${I('basket', 28)}</div><h3>图标篮是空的</h3><p>在已发布库或草稿中选择图标，点「加入图标篮」即可跨项目暂存。</p><a class="btn" href="#/home" data-close>去首页挑选</a></div>`;
    const all = items.length && items.every((x) => basketUi.sel.has(x.i));
    const some = items.some((x) => basketUi.sel.has(x.i));
    return `<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      <button class="check ${all ? 'on' : some ? 'mixed' : ''}" data-bk="all" role="checkbox" aria-checked="${all ? 'true' : some ? 'mixed' : 'false'}"><span class="box">${I('check')}</span>全选</button>
      <span class="faint" style="flex:1;font-size:12px">按账号保存，刷新不丢失；移除不影响来源</span>
      <button class="text-btn danger" data-bk="clear">清空</button></div>
      <div class="specimen compact" style="--cell:104px">${items.map((x) => `<button class="cell ${basketUi.sel.has(x.i) ? 'selected' : ''}" data-bk="t" data-i="${x.i}" aria-pressed="${basketUi.sel.has(x.i)}"><span class="sel">${I('check')}</span><span class="glyph">${App.iconSvg(x.ic)}</span><span class="name">${esc(x.ic.name)}</span><span class="slug" style="display:block">${esc(x.from)}</span></button>`).join('')}</div>
      ${basketUi.phase === 'copy' ? copyPanel(items.filter((x) => basketUi.sel.has(x.i))) : ''}`;
  }
  function copyPanel(sel) {
    const targets = S().projects.filter((p) => p.status === 'active');
    const t = basketUi.target ? App.proj(basketUi.target) : null;
    let pre = '';
    if (t) {
      const conflicts = sel.filter((x) => t.icons.some((i) => i.slug === x.slug));
      pre = `<div class="card card-pad" style="display:grid;gap:8px;margin-top:12px"><b>预检结果</b><div class="hint-row"><span class="tag ok">可复制 ${sel.length - conflicts.length}</span>${conflicts.length ? `<span class="tag warn">标识冲突 ${conflicts.length}</span>` : ''}</div>${conflicts.map((c) => `<div style="display:flex;gap:8px;align-items:center;font-size:13px"><span style="width:24px">${App.iconSvg(c.ic, 18)}</span><span class="mono" style="flex:1">${esc(c.slug)}</span><span class="faint">将改名为</span><span class="mono">${esc(c.slug)}-2</span></div>`).join('')}</div>`;
    }
    return `<div class="section" style="margin-top:16px"><div class="field"><label>复制到项目草稿</label>${App.select({ id: 'bk-target', value: basketUi.target || '', options: [{ v: '', l: '选择目标项目' }, ...targets.map((p) => ({ v: p.id, l: p.name }))], act: 'bkTarget' })}<span class="hint">只写入目标项目草稿，不修改来源与已发布版本。</span></div>${pre}</div>`;
  }
  function basketFoot() {
    const n = basketUi.sel.size;
    if (basketUi.phase === 'copy') return `<button class="btn" data-bk="cancel">返回</button><span class="grow"></span><button class="btn primary" data-bk="commit" ${basketUi.target ? '' : 'disabled'}>确认复制 ${n} 枚</button>`;
    return `<span class="grow faint" style="font-size:13px">${n ? `已选 ${n} 枚` : '选择图标后可批量操作'}</span><button class="btn" data-bk="remove" ${n ? '' : 'disabled'}>移除</button><button class="btn" data-bk="export" ${n ? '' : 'disabled'}>导出 SVG</button><button class="btn primary" data-bk="copy" ${n ? '' : 'disabled'}>复制到项目…</button>`;
  }
  let basketDrawer = null;
  function refreshBasket() { if (basketDrawer) basketDrawer.refresh(basketBody(), basketFoot()); refreshMastCount(); }
  function refreshMastCount() {
    const n = S().basket.length;
    document.querySelectorAll('.mast-btn[data-act="basket"] .count-badge').forEach((b) => { b.textContent = n; b.classList.toggle('on', n > 0); });
    const tb = document.querySelector('.tabbar a[data-act="basket"]');
    if (tb) { let b = tb.querySelector('.count-badge'); if (n && !b) { tb.insertAdjacentHTML('beforeend', `<span class="count-badge on">${n}</span>`); } else if (b) { n ? (b.textContent = n) : b.remove(); } }
  }
  App.refreshMastCount = refreshMastCount;
  on('basket', () => {
    basketUi.sel.clear(); basketUi.phase = 'list'; basketUi.target = null;
    basketDrawer = App.drawer({ title: '图标篮', sub: '跨项目暂存与复用', body: basketBody(), foot: basketFoot(), w: 560, onClose: () => { basketDrawer = null; } });
    basketDrawer.el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-bk]');
      if (!b) return;
      const k = b.getAttribute('data-bk');
      const items = basketItems();
      if (k === 't') { const i = +b.getAttribute('data-i'); basketUi.sel.has(i) ? basketUi.sel.delete(i) : basketUi.sel.add(i); }
      if (k === 'all') { const all = items.every((x) => basketUi.sel.has(x.i)); basketUi.sel.clear(); if (!all) items.forEach((x) => basketUi.sel.add(x.i)); }
      if (k === 'clear') { App.confirmNear(b, { title: '清空图标篮？', text: '仅移出暂存，来源图标不受影响。', ok: '清空', onOk: () => { S().basket = []; basketUi.sel.clear(); App.save(); refreshBasket(); App.toast('图标篮已清空'); } }); return; }
      if (k === 'remove') { const removed = S().basket.filter((_, i) => basketUi.sel.has(i)); S().basket = S().basket.filter((_, i) => !basketUi.sel.has(i)); basketUi.sel.clear(); App.save(); App.toast(`已移出 ${removed.length} 枚`, { action: { label: '撤销', run: () => { S().basket.push(...removed); App.save(); refreshBasket(); } } }); }
      if (k === 'export') { App.toast(`已导出 ${basketUi.sel.size} 枚 SVG（演示）`, { tone: 'ok' }); }
      if (k === 'copy') basketUi.phase = 'copy';
      if (k === 'cancel') basketUi.phase = 'list';
      if (k === 'commit') {
        const t = App.proj(basketUi.target);
        const sel = items.filter((x) => basketUi.sel.has(x.i));
        sel.forEach((x) => { let slug = x.slug; if (t.icons.some((i) => i.slug === slug)) slug += '-2'; t.icons.push({ ...App.clone(x.ic), id: t.id + ':' + slug, slug, change: 'new', updatedBy: S().profile.name, updatedAt: Date.now(), group: null, source: '图标篮 · ' + x.from }); });
        t.updatedAt = Date.now(); App.save();
        basketDrawer.close();
        App.toast(`已复制 ${sel.length} 枚到「${t.name}」草稿`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${t.id}/drafts`) } });
        App.update();
        return;
      }
      refreshBasket();
    });
  });
  on('bkTarget', (el, v) => { basketUi.target = v || null; refreshBasket(); });
  App.addToBasket = (pid, slugs, from) => {
    let added = 0;
    slugs.forEach((slug) => { if (!S().basket.some((b) => b.pid === pid && b.slug === slug)) { S().basket.push({ pid, slug, from }); added++; } });
    App.save(); refreshMastCount();
    App.toast(added ? `已加入图标篮 ${added} 枚` + (added < slugs.length ? `，${slugs.length - added} 枚已在篮中` : '') : '所选图标已在图标篮中', { tone: added ? 'ok' : '', action: { label: '打开图标篮', run: () => App.actions.basket() } });
  };

  /* ---------- 命令面板 ---------- */
  on('palette', () => {
    const s = S();
    const scrim = App.html2node('<div class="scrim modal-scrim"></div>');
    const el = App.html2node(`<div class="palette" role="dialog" aria-modal="true" aria-label="全局搜索"><div class="p-input">${I('search', 20)}<input id="pal-q" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" placeholder="搜索项目、图标名称 / 标识 / Unicode，或输入操作" autocomplete="off"><span class="kbd">Esc</span></div><div class="p-list" id="pal-list" role="listbox"></div><div class="p-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> 选择</span><span><span class="kbd">Enter</span> 打开</span><span>只搜索你有权查看的内容</span></div></div>`);
    document.getElementById('overlays').append(scrim, el);
    const entry = { type: 'modal', nodes: [scrim, el], returnFocus: document.activeElement };
    App.stack.push(entry);
    scrim.addEventListener('click', () => App.closeOverlay(entry));
    const input = el.querySelector('input'); const list = el.querySelector('.p-list');
    let items = [], idx = 0;
    const acts = [
      { kind: '操作', label: '新建项目', icon: 'plus', run: () => { App.go('#/projects'); setTimeout(() => App.actions.newProject(), 60); } },
      { kind: '操作', label: 'AI 创作图标（商城前台）', icon: 'sparkle', run: () => App.go('#/wb/mall/studio?src=ai') },
      { kind: '操作', label: '切换夜间模式', icon: 'moon', run: () => { s.invert = !s.invert; App.applyTheme(); App.save(); } },
      { kind: '操作', label: '打开图标篮', icon: 'basket', run: () => App.actions.basket() },
      { kind: '操作', label: '管理访问令牌', icon: 'key', run: () => App.go('#/profile?tab=tokens') },
      ...(s.role === 'admin' ? [{ kind: '操作', label: 'AI 服务配置', icon: 'admin', run: () => App.go('#/admin/ai') }, { kind: '操作', label: '备份与恢复', icon: 'archive', run: () => App.go('#/admin/backup') }] : []),
    ];
    function build(q) {
      q = q.trim().toLowerCase();
      const out = [];
      s.projects.forEach((p) => { if (!q || p.name.toLowerCase().includes(q) || p.slug.includes(q)) out.push({ kind: '项目', label: p.name, meta: p.slug, gl: p.icons[0] && App.iconSvg(p.icons[0]), run: () => App.go(p.releases.length ? `#/use/${p.id}` : `#/wb/${p.id}/drafts`) }); });
      if (q) s.projects.forEach((p) => p.icons.forEach((ic) => { if (ic.name.includes(q) || ic.slug.includes(q) || (ic.unicode || '').toLowerCase() === q.replace('u+', '') || ic.keywords.some((k) => k.includes(q))) out.push({ kind: '图标', label: `${ic.name}`, meta: `${p.name} · ${ic.slug}${ic.unicode ? ' · U+' + ic.unicode : ''}`, gl: App.iconSvg(ic), run: () => App.go(p.releases.length && !ic.change ? `#/use/${p.id}?icon=${ic.slug}` : `#/wb/${p.id}/drafts?icon=${ic.slug}`) }); }));
      acts.forEach((a) => { if (!q || a.label.toLowerCase().includes(q)) out.push(a); });
      return out.slice(0, 40);
    }
    function draw() {
      let last = '';
      list.innerHTML = items.length ? items.map((it, i) => { const g = it.kind !== last ? `<div class="p-group">${it.kind}</div>` : ''; last = it.kind; return `${g}<button class="p-item" role="option" id="pi-${i}" aria-selected="${i === idx}" data-i="${i}"><span class="gl">${it.gl || I(it.icon || 'search', 18)}</span><span>${esc(it.label)}</span>${it.meta ? `<span class="meta">${esc(it.meta)}</span>` : ''}</button>`; }).join('') : `<div class="empty" style="border:0;padding:32px">没有匹配结果。试试图标中文名、英文标识或 Unicode（如 E00A）。</div>`;
      input.setAttribute('aria-activedescendant', items.length ? 'pi-' + idx : '');
      const sel = list.querySelector('[aria-selected="true"]'); sel && sel.scrollIntoView({ block: 'nearest' });
    }
    function run(i) { const it = items[i]; if (!it) return; App.closeOverlay(entry); it.run(); }
    input.addEventListener('input', () => { items = build(input.value); idx = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); draw(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(idx); }
    });
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) run(+b.getAttribute('data-i')); });
    items = build(''); draw(); setTimeout(() => input.focus(), 20);
  });

  /* ---------- 演示控制（不属于产品界面） ---------- */
  let demoOpen = false;
  App.shell.renderDemo = () => {
    let host = document.getElementById('demo');
    if (!host) { host = document.createElement('div'); host.id = 'demo'; document.body.appendChild(host); }
    const s = S();
    const flows = [
      ['登录页', '#/login', 'login'], ['首次初始化', '#/setup', 'setup'], ['首页广场', '#/home'], ['已发布库', '#/use/mall'], ['项目列表', '#/projects'],
      ['工作台草稿', '#/wb/mall/drafts'], ['AI 创作（历史会话）', '#/wb/mall/studio?src=ai&s=sess-bag'], ['AI 创作（新会话）', '#/wb/mall/studio?src=ai&new=1'], ['导入 SVG', '#/wb/mall/studio?src=svg'], ['外部图库', '#/wb/mall/studio?src=lib'],
      ['版本管理', '#/wb/mall/versions'], ['项目设置', '#/wb/mall/settings'], ['归档项目', '#/wb/legacy/drafts'], ['平台管理 · AI', '#/admin/ai'], ['个人资料', '#/profile'],
    ];
    host.innerHTML = `<button class="demo-fab" data-act="demoToggle" aria-expanded="${demoOpen}">DEMO 导览</button>${demoOpen ? `<div class="demo-panel" role="dialog" aria-label="演示控制">
      <h4>主要流程</h4><div class="row">${flows.map(([l, h, special]) => `<button data-act="demoGo" data-h="${h}" data-sp="${special || ''}">${l}</button>`).join('')}</div>
      <h4>身份</h4><div class="row"><button data-act="demoRole" data-r="admin" aria-pressed="${s.role === 'admin'}">管理员</button><button data-act="demoRole" data-r="member" aria-pressed="${s.role === 'member'}">普通成员</button></div>
      <h4>环境</h4><div class="row"><button data-act="demoOffline" aria-pressed="${s.offline}">离线模式</button><button data-act="demoFail" aria-pressed="${s.simulateFail}">下次 AI 生成失败</button><button data-act="demoAiOff" aria-pressed="${!s.ai.enabled}">AI 服务关闭</button></div>
      <h4>数据</h4><div class="row"><button data-act="demoReset">重置演示数据</button></div>
      <p style="color:#999;line-height:1.5">此面板仅用于评审导览，不属于产品界面。数据保存在本机 localStorage。</p></div>` : ''}`;
  };
  on('demoToggle', () => { demoOpen = !demoOpen; App.shell.renderDemo(); });
  on('demoGo', (el) => {
    const sp = el.getAttribute('data-sp');
    if (sp === 'login') { S().authed = false; }
    if (sp === 'setup') { S().initialized = false; S().authed = false; }
    App.save(); demoOpen = false;
    if (location.hash === el.getAttribute('data-h')) App.render(); else App.go(el.getAttribute('data-h'));
    if (sp) App.render();
  });
  on('demoRole', (el) => { S().role = el.getAttribute('data-r'); App.save(); App.render(); App.toast(S().role === 'admin' ? '已切换为管理员视角' : '已切换为普通成员视角'); });
  on('demoOffline', () => { S().offline = !S().offline; App.save(); App.render(); });
  on('demoFail', () => { S().simulateFail = !S().simulateFail; App.save(); App.shell.renderDemo(); App.toast(S().simulateFail ? '下一次 AI 生成将模拟失败' : '已恢复正常生成'); });
  on('demoAiOff', () => { S().ai.enabled = !S().ai.enabled; App.save(); App.render(); });
  on('demoReset', () => { demoOpen = false; App.reset(); });

  /* ---------- 登录 / 初始化 ---------- */
  function authArt(title) {
    const cells = ['home', 'search', 'bag', 'star', 'bell', 'heart', 'cloud', 'layers', 'gift', 'shield', 'bolt', 'chat'];
    return `<div class="auth-art">
      <div style="display:flex;align-items:center;gap:11px">${LOGO(28)}<span class="brand-word">Rinova <span>Iconfont</span></span></div>
      <div style="align-self:center;display:grid;gap:24px">
        <p class="eyebrow">私有化图标字体平台</p>
        <p class="big">团队共享，<br>精确铸<em>形</em>。</p>
        <div class="specimen" style="--cell:72px;max-width:440px">${cells.map((c) => `<div class="cell" style="aspect-ratio:1;padding:0"><span class="glyph" style="--gs:24px">${glyph(c)}</span></div>`).join('')}</div>
      </div>
      <p class="faint" style="font-size:12px">${title}</p>
    </div>`;
  }
  App.page('login', {
    bare: true, title: '登录',
    render: () => `<div class="auth">${authArt('数据全部保存在你的服务器，断网也能发布与下载。')}<div class="auth-form"><form data-form="login" novalidate>
      <div><p class="eyebrow">成员登录</p><h1 style="margin-top:10px">登录到工作台</h1><p class="muted" style="margin-top:6px">账号由管理员创建。忘记密码请联系管理员重置。</p></div>
      <div class="field"><label for="lg-u">登录名</label><input class="input" id="lg-u" autocomplete="username" value="lin"></div>
      <div class="field"><label for="lg-p">密码</label><div class="input-wrap"><input class="input" id="lg-p" type="password" autocomplete="current-password" value="demo-pass" style="padding-right:56px"><button type="button" class="btn ghost xs clear" data-act="togglePw" aria-label="显示密码">显示</button></div><span class="err" id="lg-err" role="alert" hidden></span></div>
      <button class="btn primary block" type="submit" style="height:44px">登录</button>
      <p class="faint" style="font-size:12px">演示：任意密码均可登录；留空可查看错误提示。</p></form></div></div>`,
    mount: () => {
      document.querySelector('[data-form="login"]').addEventListener('submit', (e) => {
        e.preventDefault();
        const u = document.getElementById('lg-u'), p = document.getElementById('lg-p'), err = document.getElementById('lg-err');
        if (!u.value.trim() || !p.value) { err.hidden = false; err.textContent = '请输入登录名和密码。'; (u.value.trim() ? p : u).setAttribute('aria-invalid', 'true'); (u.value.trim() ? p : u).focus(); return; }
        const btn = e.target.querySelector('[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>登录中…';
        setTimeout(() => { S().authed = true; App.save(); if (!location.hash || location.hash.startsWith('#/login')) App.go('#/home'); App.render(); }, 500);
      });
    },
  });
  on('togglePw', (el) => { const i = el.parentElement.querySelector('input'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; el.textContent = show ? '隐藏' : '显示'; el.setAttribute('aria-label', show ? '隐藏密码' : '显示密码'); });
  App.page('setup', {
    bare: true, title: '初始化',
    render: () => `<div class="auth">${authArt('首次部署：只需创建一位管理员，其余成员由管理员添加。')}<div class="auth-form"><form data-form="setup" novalidate>
      <div><p class="eyebrow">第 1 步，共 1 步</p><h1 style="margin-top:10px">创建首位管理员</h1><p class="muted" style="margin-top:6px">此页面只在首次部署时出现。完成后不能再次初始化。</p></div>
      <div class="field"><label for="su-u">登录名 <span class="req">*</span></label><input class="input" id="su-u" autocomplete="username" placeholder="例如 admin"><span class="hint">创建后不可修改，用于登录。</span></div>
      <div class="field"><label for="su-n">显示昵称 <span class="req">*</span></label><input class="input" id="su-n" placeholder="例如 林设计"></div>
      <div class="field"><label for="su-p">密码 <span class="req">*</span></label><input class="input" id="su-p" type="password" autocomplete="new-password"><span class="hint">至少 8 位，与个人中心修改密码的规则一致。</span><span class="err" id="su-err" role="alert" hidden></span></div>
      <button class="btn primary block" type="submit" style="height:44px">完成初始化并进入</button></form></div></div>`,
    mount: () => {
      document.querySelector('[data-form="setup"]').addEventListener('submit', (e) => {
        e.preventDefault();
        const u = document.getElementById('su-u'), n = document.getElementById('su-n'), p = document.getElementById('su-p'), err = document.getElementById('su-err');
        [u, n, p].forEach((x) => x.removeAttribute('aria-invalid'));
        const bad = !u.value.trim() ? u : !n.value.trim() ? n : p.value.length < 8 ? p : null;
        if (bad) { bad.setAttribute('aria-invalid', 'true'); err.hidden = false; err.textContent = bad === p ? '密码至少 8 位。' : '请填写所有必填项。'; bad.focus(); return; }
        S().initialized = true; S().authed = true; S().profile = { name: n.value.trim(), login: u.value.trim() }; S().role = 'admin'; App.save(); App.go('#/home'); App.render(); App.toast('初始化完成，欢迎使用', { tone: 'ok' });
      });
    },
  });
  App.page('forbidden', { title: '无权访问', render: () => `<div class="page"><div class="empty" style="margin-top:48px"><div class="art">${I('lock', 28)}</div><h3>平台管理仅管理员可见</h3><p>你当前是普通成员。如需修改成员、备份或 AI 配置，请联系管理员。</p><a class="btn" href="#/home">返回首页</a></div></div>` });
})();
