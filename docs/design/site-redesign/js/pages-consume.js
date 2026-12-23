/* 消费态页面：首页广场、已发布图标库；项目列表。 */
(function () {
  const { I, esc, glyph, on } = App;
  const S = () => App.state;
  const ui = App.ui;

  function latest(p) { return p.releases[0]; }
  /* 已发布快照：最新版本不含“新增”，修改项按发布时的默认参数展示 */
  function snapshot(p, v) {
    const rel = p.releases.find((r) => r.v === v) || latest(p);
    if (!rel) return [];
    const base = p.icons.filter((i) => i.change !== 'new').map((i) => (i.change === 'mod' ? { ...i, params: { scale: 1, dx: 0, dy: 0, rot: 0 } } : i));
    const del = (p.deleted || []).map((d) => ({ id: p.id + ':' + d.slug, slug: d.slug, name: d.name, glyph: d.glyph, group: null, keywords: [], mode: 'font', unicode: 'E0FF', params: {}, source: '本地 SVG', license: '团队自有', updatedBy: d.by }));
    const all = base.concat(rel === latest(p) ? del : []);
    return all.slice(0, rel.total);
  }
  App.snapshot = snapshot;

  /* ======================= 首页 ======================= */
  App.page('home', {
    title: '首页',
    render() {
      const s = S();
      const libs = s.projects.filter((p) => p.releases.length);
      const totalIcons = libs.reduce((n, p) => n + latest(p).total, 0);
      const q = ui.query.trim().toLowerCase();
      const flt = ui.filter;
      const shown = libs.filter((p) => (flt === 'all' || (flt === 'active' ? p.status === 'active' : p.status === 'archived'))).map((p) => {
        const icons = snapshot(p);
        if (!q) return { p, icons, hits: [] };
        const nameHit = p.name.toLowerCase().includes(q) || p.slug.includes(q) || p.desc.includes(q);
        const hits = icons.filter((i) => i.name.includes(q) || i.slug.includes(q) || (i.unicode || '').toLowerCase() === q || i.keywords.some((k) => k.includes(q)));
        return nameHit || hits.length ? { p, icons, hits } : null;
      }).filter(Boolean);

      const sessions = s.sessions.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2);
      const pending = s.projects.filter((p) => p.status === 'active' && App.changeCounts(p).total).slice(0, 2);
      const cont = [
        ...sessions.map((se) => {
          const p = App.proj(se.projectId);
          const cands = Object.values(se.candidates);
          const hold = cands.filter((c) => c.status === 'shelved').length;
          return `<a class="continue-card wave" href="#/wb/${se.projectId}/studio?src=ai&s=${se.id}"><span class="kind ai">${I('sparkle', 14)}AI 创作 · ${esc(p ? p.name : '')}</span><b>${esc(se.title)}</b><span class="thumbs">${cands.slice(0, 5).map((c) => `<span>${glyph(c.glyph, c.versions.find((v) => v.id === c.current).p)}</span>`).join('')}</span><span class="faint" style="font-size:12px">${se.turns.filter((t) => t.role === 'user').length} 轮对话${hold ? ` · <span style="color:var(--amber)">${hold} 枚悬置</span>` : ''} · ${App.ago(se.updatedAt)}</span></a>`;
        }),
        ...pending.map((p) => {
          const c = App.changeCounts(p);
          return `<a class="continue-card wave" href="#/wb/${p.id}/drafts?filter=changed"><span class="kind draft">${I('edit', 14)}待发布 · ${esc(p.name)}</span><b>${c.total} 项草稿修改尚未发布</b><span class="thumbs">${p.icons.filter((i) => i.change).slice(0, 5).map((i) => `<span>${App.iconSvg(i)}</span>`).join('')}</span><span class="faint" style="font-size:12px">新增 ${c.n} · 修改 ${c.m} · 删除 ${c.d} · ${App.ago(p.updatedAt)}</span></a>`;
        }),
      ].join('');

      const cards = shown.map(({ p, icons, hits }, i) => {
        const r = latest(p);
        const strip = (hits.length ? hits : icons).slice(0, 7);
        return `<article class="lib-card" aria-labelledby="lib-${p.id}">
          <a class="cover-link" href="#/use/${p.id}" aria-label="进入 ${esc(p.name)} 图标库"></a>
          <div class="row1"><span class="idx">${String(i + 1).padStart(2, '0')}</span><h3 id="lib-${p.id}">${esc(p.name)}</h3>${p.status === 'archived' ? '<span class="tag amber">已归档 · 只读</span>' : ''}</div>
          <p class="desc">${esc(p.desc)}</p>
          <div class="strip">${strip.map((ic) => `<a href="#/use/${p.id}?icon=${ic.slug}" class="${hits.includes(ic) ? 'hit' : ''}" data-tip="${esc(ic.name)} · ${esc(ic.slug)}" aria-label="查看 ${esc(ic.name)}" style="aspect-ratio:1;display:grid;place-items:center;background:var(--bg-subtle);color:var(--ink)">${App.iconSvg(ic)}</a>`).join('')}${Array.from({ length: Math.max(0, 7 - strip.length) }).map(() => '<span></span>').join('')}</div>
          <div class="foot"><span class="mono">${esc(r.v)}</span><span class="mono">${r.total} 枚</span>${hits.length ? `<span style="color:var(--accent)">命中 ${hits.length} 枚</span>` : `<span>${App.ago(r.at)}发布</span>`}<span class="grow"></span><button class="btn sm ghost" data-act="dlZip" data-p="${p.id}" aria-label="下载 ${esc(p.name)} ${esc(r.v)} ZIP">${I('download', 14)}ZIP</button></div>
        </article>`;
      }).join('');

      return `<section class="hero">
          <div class="hero-copy">
            <p class="eyebrow">Rinova / 图标广场</p>
            <h1>团队图标交付库<i>.</i></h1>
            <p class="muted" style="max-width:560px">这里只展示已发布的版本。检索名称、标识或 Unicode，点开任意图标即可复制引用、下载 SVG 或离线字体包。</p>
            <button class="hero-search" data-act="palette">${I('search', 20)}<span>搜索图标，例如「购物」「cart」「E00A」</span><span class="kbd">⌘K</span></button>
            <div class="hero-stats"><div class="stat"><b>${libs.length}</b><span>已发布图标库</span></div><div class="stat"><b>${totalIcons}</b><span>可取用图标</span></div><div class="stat"><b>${libs.filter((p) => Date.now() - latest(p).at < 7 * 864e5).length}</b><span>本周有更新</span></div></div>
          </div>
          ${App.comp.stage()}
        </section>
        <div class="page">
          ${cont ? `<section class="section"><div class="section-head"><h2>继续上次的工作</h2><span class="faint" style="font-size:13px">只有你能看到</span><span class="grow"></span><a class="link" href="#/projects">全部项目 →</a></div><div class="continue-row">${cont}</div></section>` : ''}
          <section class="section" style="padding-top:0">
            <div class="toolbar">
              <div class="input-wrap search">${I('search')}<input class="input" id="home-q" placeholder="筛选图标库与图标" value="${esc(ui.query)}" data-input="homeQ" aria-label="筛选图标库与图标"></div>
              <span class="grow"></span>
              <div class="seg sm" role="radiogroup" aria-label="状态">${[['all', `全部 ${libs.length}`], ['active', '使用中'], ['archived', '已归档']].map(([k, l]) => `<button role="radio" aria-checked="${flt === k}" data-act="homeFlt" data-k="${k}">${l}</button>`).join('')}</div>
            </div>
            ${cards ? `<div class="lib-grid" style="margin-top:16px">${cards}</div>` : `<div class="empty" style="margin-top:16px"><div class="art">${I('search', 28)}</div><h3>没有找到「${esc(ui.query)}」</h3><p>试试英文标识或 Unicode；未发布的草稿不会出现在首页。</p><button class="btn" data-act="homeClear">清除筛选</button></div>`}
          </section>
        </div>`;
    },
    mount() { App.comp.mountStage(); },
  });
  on('homeQ', (el) => { ui.query = el.value; App.update(); });
  on('homeFlt', (el) => { ui.filter = el.getAttribute('data-k'); App.update(); });
  on('homeClear', () => { ui.query = ''; ui.filter = 'all'; App.update(); });
  on('dlZip', (el) => { const p = App.proj(el.getAttribute('data-p')); const r = latest(p); App.toast(`正在下载 ${p.font.fileName}-${r.v}.zip（演示）`, { tone: 'ok' }); });

  /* ======================= 已发布库 ======================= */
  const useUi = { v: null, size: 28 };
  App.page('use', {
    title: (r) => (App.proj(r.parts[1]) || {}).name || '图标库',
    render(route) {
      const p = App.proj(route.parts[1]);
      if (!p) return `<div class="page"><div class="empty" style="margin-top:40px"><h3>图标库不存在</h3><a class="btn" href="#/home">返回首页</a></div></div>`;
      if (!p.releases.length) return `<div class="page"><div class="empty" style="margin-top:40px"><div class="art">${I('archive', 28)}</div><h3>「${esc(p.name)}」尚未发布正式版本</h3><p>已发布库只展示冻结的版本快照，草稿请到工作台查看。</p><a class="btn primary" href="#/wb/${p.id}/drafts">前往项目工作台</a></div></div>`;
      if (route.query.icon && !ui.inspect) ui.inspect = route.query.icon;
      const v = useUi.v && p.releases.some((r) => r.v === useUi.v) && useUi.pid === p.id ? useUi.v : latest(p).v;
      const rel = p.releases.find((r) => r.v === v);
      let icons = snapshot(p, v);
      const groups = [...new Set(icons.map((i) => i.group).filter(Boolean))];
      const q = ui.query.trim().toLowerCase();
      const gIcons = icons.filter((i) => ui.group === 'all' || (ui.group === 'none' ? !i.group : i.group === ui.group));
      const list = gIcons.filter((i) => !q || i.name.includes(q) || i.slug.includes(q) || (i.unicode || '').toLowerCase() === q || i.keywords.some((k) => k.includes(q)));
      const insp = ui.inspect && icons.find((i) => i.slug === ui.inspect);
      const n = ui.selected.size;
      const writable = S().projects.filter((x) => x.status === 'active' && x.id !== p.id);
      return `<div class="page">
        <div class="page-head">
          <div class="titles"><nav class="crumbs" aria-label="面包屑"><a href="#/home">首页</a><span class="sep">/</span><span>图标库</span></nav><h1>${esc(p.name)} ${p.status === 'archived' ? '<span class="tag amber" style="vertical-align:middle">已归档 · 只读</span>' : ''}</h1><p class="sub">${esc(p.desc)} · <span class="mono">${rel.total}</span> 枚 · ${esc(rel.by)} 发布于 ${App.fmtDate(rel.at)}</p></div>
          <div class="actions">
            ${App.select({ id: 'use-v', value: v, label: '版本', options: p.releases.map((r, i) => ({ v: r.v, l: `${r.v}${i === 0 ? '（最新）' : ''}`, meta: App.fmtDate(r.at) })), act: 'useV' })}
            <button class="btn" data-act="guide" data-p="${p.id}" data-v="${v}">${I('book')}接入指南</button>
            <button class="btn primary" data-act="dlZip" data-p="${p.id}">${I('download')}下载 ${esc(v)} ZIP</button>
            <button class="btn icon" data-act="useMore" data-p="${p.id}" aria-label="更多操作" aria-haspopup="menu">${I('more')}</button>
          </div>
        </div>
        ${v !== latest(p).v ? `<div class="banner info" style="margin:0 0 12px;border:1px solid var(--line);border-left:4px solid var(--accent)">${I('history')}<span class="grow">正在查看历史版本 <b class="mono">${esc(v)}</b>，内容已冻结。</span><button class="text-btn accent" data-act="useV" data-latest="1">回到最新 ${esc(latest(p).v)}</button></div>` : ''}
        <div class="toolbar">
          <div class="input-wrap search">${I('search')}<input class="input" id="use-q" placeholder="搜索名称、标识、关键词或 Unicode" value="${esc(ui.query)}" data-input="useQ" aria-label="搜索图标"></div>
          <div class="tabs sm" role="tablist" aria-label="分组" style="border:0">${[['all', '全部', icons.length], ...groups.map((g) => [g, g, icons.filter((i) => i.group === g).length]), ...(icons.some((i) => !i.group) && groups.length ? [['none', '未分组', icons.filter((i) => !i.group).length]] : [])].map(([k, l, c]) => `<button role="tab" aria-selected="${ui.group === k}" data-act="useGroup" data-k="${esc(k)}">${esc(l)} <span class="count">${c}</span></button>`).join('')}</div>
          <span class="grow"></span>
          <div class="seg sm" role="radiogroup" aria-label="预览底色"><button role="radio" aria-checked="${!ui.dark}" data-act="useDark" data-d="0">${I('sun', 14)}浅底</button><button role="radio" aria-checked="${ui.dark}" data-act="useDark" data-d="1">${I('moon', 14)}深底</button></div>
          <div class="seg sm" role="radiogroup" aria-label="预览尺寸">${[[22, 'S'], [28, 'M'], [36, 'L']].map(([z, l]) => `<button role="radio" aria-checked="${useUi.size === z}" data-act="useSize" data-z="${z}" aria-label="${l === 'S' ? '小' : l === 'M' ? '中' : '大'}图标">${l}</button>`).join('')}</div>
          <button class="btn sm ${ui.selecting ? 'primary' : ''}" data-act="toggleSelecting" aria-pressed="${ui.selecting}">${I('check', 14)}${ui.selecting ? '完成' : '多选'}</button>
        </div>
        <div class="split" style="--sticky-offset:${S().offline ? 214 : 176}px">
          <div style="min-width:0;padding-top:16px">
            ${list.length ? App.comp.grid(list, { dark: ui.dark, selecting: ui.selecting, gs: useUi.size, label: p.name + ' 图标', quick: (ic) => `<button class="btn xs icon" data-act="useCopyClass" data-p="${p.id}" data-slug="${ic.slug}" aria-label="复制类名 ${esc(ic.slug)}" data-tip="复制类名">${I('copy', 13)}</button><button class="btn xs icon" data-act="useBasketOne" data-p="${p.id}" data-slug="${ic.slug}" aria-label="加入图标篮" data-tip="加入图标篮">${I('basket', 13)}</button>` }) : `<div class="empty"><div class="art">${I('search', 28)}</div><h3>没有匹配「${esc(ui.query)}」的图标</h3><button class="btn" data-act="useClearQ">清除搜索</button></div>`}
            ${App.comp.batchbar({ count: n, total: list.length, primary: `<button class="btn sm" data-act="useBatchBasket" data-p="${p.id}">${I('basket', 14)}加入图标篮</button><button class="btn sm" data-act="useBatchCopy" data-p="${p.id}" ${writable.length ? '' : 'disabled'}>${I('copy', 14)}复制到项目…</button>`, secondary: `<button class="btn sm ghost" data-act="useBatchExport">${I('download', 14)}<span class="lbl-md">导出 </span>SVG</button>` })}
          </div>
          ${insp ? inspectorRO(p, insp, v) : ''}
        </div>
      </div>`;
    },
  });
  function inspectorRO(p, ic, v) {
    const cls = `${p.font.baseClass} ${p.font.prefix}${ic.slug}`;
    return `<aside class="inspector" aria-label="图标检视：${esc(ic.name)}">
      <header class="inspector-head"><div class="title"><b>${esc(ic.name)}</b><span>${esc(ic.slug)}${ic.unicode ? ' · U+' + ic.unicode : ''}</span></div><button class="btn ghost icon sm" data-act="inspPrev" aria-label="上一个" data-tip="上一个 (←)">${I('chevronL')}</button><button class="btn ghost icon sm" data-act="inspNext" aria-label="下一个" data-tip="下一个 (→)">${I('chevronR')}</button><button class="btn ghost icon sm" data-act="inspClose" aria-label="关闭检视" data-tip="关闭 (Esc)">${I('close')}</button></header>
      <div class="inspector-body">
        <div class="ins-sec"><div class="stage-box ${ui.dark ? 'dark' : ''}"><span class="keyline"></span><svg class="g" viewBox="0 0 24 24">${App.iconSvg(ic).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</svg></div>${App.comp.sizes((s) => App.iconSvg(ic, s), ui.dark)}</div>
        <div class="ins-sec"><h3>界面实景</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><span class="btn sm primary" style="pointer-events:none">${App.iconSvg(ic, 16)}${esc(ic.name)}</span><span class="btn sm" style="pointer-events:none">${App.iconSvg(ic, 16)}操作</span><span style="display:flex;align-items:center;gap:8px;padding:0 10px;height:30px;border:1px solid var(--line);font-size:13px">${App.iconSvg(ic, 16)}列表项目<span class="faint" style="margin-left:12px">›</span></span></div></div>
        <div class="ins-sec">
          ${ic.mode === 'svg' ? '<p class="tag">仅独立 SVG，不进入字体</p>' : App.comp.codeBlock('HTML 引用', `<i class="${cls}" aria-hidden="true"></i>`, 'HTML') + App.comp.codeBlock('类名', `${p.font.prefix}${ic.slug}`, '类名')}
          ${ic.unicode ? App.comp.codeBlock('Unicode', `\\${ic.unicode.toLowerCase()}`, 'Unicode') : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="dlSvg" data-slug="${ic.slug}">${I('download', 14)}下载 SVG</button><button class="btn sm" data-act="useBasketOne" data-p="${p.id}" data-slug="${ic.slug}">${I('basket', 14)}加入图标篮</button></div>
        </div>
        <div class="ins-sec"><dl class="kv"><dt>输出</dt><dd>${ic.mode === 'svg' ? '仅独立 SVG' : '字体 + SVG'}</dd><dt>分组</dt><dd>${esc(ic.group || '未分组')}</dd><dt>关键词</dt><dd>${esc(ic.keywords.join('、'))}</dd><dt>来源</dt><dd>${esc(ic.source)}</dd><dt>许可</dt><dd>${esc(ic.license)}</dd><dt>版本</dt><dd class="mono">${esc(v)}</dd></dl></div>
      </div>
    </aside>`;
  }
  on('useV', (el, val) => { const p = App.proj(App.route.parts[1]); useUi.pid = p.id; useUi.v = el.getAttribute('data-latest') ? latest(p).v : val; ui.inspect = null; App.update(); });
  on('useQ', (el) => { ui.query = el.value; App.update(); });
  on('useClearQ', () => { ui.query = ''; App.update(); });
  on('useGroup', (el) => { ui.group = el.getAttribute('data-k'); App.update(); });
  on('useDark', (el) => { ui.dark = el.getAttribute('data-d') === '1'; App.update(); });
  on('useSize', (el) => { useUi.size = +el.getAttribute('data-z'); App.update(); });
  on('toggleSelecting', () => { ui.selecting = !ui.selecting; if (!ui.selecting) ui.selected.clear(); App.update(); });
  on('gridSel', (el) => { const s = el.getAttribute('data-slug'); ui.selected.has(s) ? ui.selected.delete(s) : ui.selected.add(s); ui.selecting = true; App.update(); });
  on('gridOpen', (el) => {
    const s = el.getAttribute('data-slug');
    if (ui.selecting) { ui.selected.has(s) ? ui.selected.delete(s) : ui.selected.add(s); App.update(); return; }
    ui.inspect = ui.inspect === s && !App.isMobile() ? s : s; App.update();
  });
  on('gridAll', () => {
    const cells = [...document.querySelectorAll('.specimen .cell [data-slug].sel')].map((b) => b.getAttribute('data-slug'));
    const all = cells.every((c) => ui.selected.has(c));
    ui.selected.clear(); if (!all) cells.forEach((c) => ui.selected.add(c)); App.update();
  });
  on('gridClear', () => { ui.selected.clear(); ui.selecting = false; App.update(); });
  on('inspClose', () => { ui.inspect = null; App.update(); });
  function stepInspect(d) {
    const cells = [...document.querySelectorAll('.specimen .cell .sel[data-slug]')].map((b) => b.getAttribute('data-slug'));
    const i = cells.indexOf(ui.inspect);
    if (i < 0) return;
    ui.inspect = cells[(i + d + cells.length) % cells.length]; App.update();
  }
  on('inspPrev', () => stepInspect(-1));
  on('inspNext', () => stepInspect(1));
  App.stepInspect = stepInspect;
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,[role="slider"],.range') || App.stack.length) return;
    if (!ui.inspect || !document.querySelector('.inspector')) {
      if (e.key === 'Escape' && ui.selected.size) { ui.selected.clear(); ui.selecting = false; App.update(); }
      return;
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); stepInspect(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); stepInspect(-1); }
    if (e.key === 'Escape' && !(App.wbDirty && App.wbDirty())) { ui.inspect = null; App.update(); }
  });
  on('useCopyClass', (el) => { const p = App.proj(el.getAttribute('data-p')); App.copy(p.font.prefix + el.getAttribute('data-slug'), p.font.prefix + el.getAttribute('data-slug')); });
  on('useBasketOne', (el) => { const p = App.proj(el.getAttribute('data-p')); App.addToBasket(p.id, [el.getAttribute('data-slug')], `${p.name} · ${latest(p) ? latest(p).v : '草稿'}`); });
  on('useBatchBasket', (el) => { const p = App.proj(el.getAttribute('data-p')); App.addToBasket(p.id, [...ui.selected], `${p.name} · ${latest(p).v}`); ui.selected.clear(); ui.selecting = false; App.update(); });
  on('useBatchExport', () => { App.toast(`已打包 ${ui.selected.size} 枚 SVG（演示）`, { tone: 'ok' }); });
  on('dlSvg', (el) => App.toast(`已下载 ${el.getAttribute('data-slug')}.svg（演示）`, { tone: 'ok' }));
  on('useBatchCopy', (el) => { App.copyToProject(el.getAttribute('data-p'), [...ui.selected], el); });
  on('useMore', (el) => {
    const p = App.proj(el.getAttribute('data-p'));
    App.menu(el, [
      { label: '管理此项目', icon: 'edit', run: () => App.go(`#/wb/${p.id}/drafts`) },
      { label: '版本记录', icon: 'history', run: () => App.go(`#/wb/${p.id}/versions`) },
      { label: '复制库链接', icon: 'link', run: () => App.copy(location.href.split('#')[0] + `#/use/${p.id}`, '库链接') },
    ], { place: 'bottom-end', w: 200 });
  });

  /* 原地复制到项目（就近气泡选择目标 → 预检 → 写入草稿） */
  App.copyToProject = (fromPid, slugs, anchor) => {
    const from = App.proj(fromPid);
    const targets = S().projects.filter((x) => x.status === 'active' && x.id !== fromPid);
    App.menu(anchor, [{ header: true, label: `复制 ${slugs.length} 枚到…` }, ...targets.map((t) => {
      const conflicts = slugs.filter((s) => t.icons.some((i) => i.slug === s)).length;
      return { label: t.name, value: t.id, meta: conflicts ? `${conflicts} 个冲突将改名` : '无冲突', run: () => {
        slugs.forEach((sl) => { const ic = from.icons.find((i) => i.slug === sl) || App.snapshot(from).find((i) => i.slug === sl); if (!ic) return; let slug = sl; while (t.icons.some((i) => i.slug === slug)) slug += '-2'; t.icons.push({ ...App.clone(ic), id: t.id + ':' + slug, slug, change: 'new', group: null, updatedBy: S().profile.name, updatedAt: Date.now(), source: `复制自 ${from.name}` }); });
        t.updatedAt = Date.now(); App.save(); ui.selected.clear(); ui.selecting = false; App.update();
        App.toast(`已复制 ${slugs.length} 枚到「${t.name}」草稿${conflicts ? `，${conflicts} 枚已自动改名` : ''}`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${t.id}/drafts?filter=changed`) } });
      } };
    })], { place: 'top-start', w: 300 });
  };

  /* 接入指南抽屉 */
  on('guide', (el) => {
    const p = App.proj(el.getAttribute('data-p')); const v = el.getAttribute('data-v') || latest(p).v;
    const f = p.font;
    App.drawer({ title: `${p.name} 接入指南`, sub: `版本 ${v} · 离线可用`, w: 560, body: `<ol style="display:grid;gap:24px;counter-reset:s">
      ${[
        ['下载并解压', `<p class="muted">ZIP 内含字体文件、CSS、独立 SVG、demo.html 与第三方许可清单。</p><pre class="code">${esc(`${f.fileName}-${v}/\n├── ${f.fontDir}${f.fileName}.woff2\n├── ${f.fileName}.css\n├── svg/*.svg\n├── demo.html\n└── THIRD_PARTY_LICENSES.txt`)}</pre><button class="btn sm primary" data-act="dlZip" data-p="${p.id}">${I('download', 14)}下载 ${esc(v)} ZIP</button>`],
        ['在 &lt;head&gt; 引入样式', App.comp.codeBlock('样式引用', `<link rel="stylesheet" href="./${f.fileName}.css">`, '样式引用')],
        ['插入图标', App.comp.codeBlock('字体图标', `<i class="${f.baseClass} ${f.prefix}${p.icons[0].slug}" aria-hidden="true"></i>`, 'HTML') + App.comp.codeBlock('独立 SVG', `<img src="./svg/${p.icons[0].slug}.svg" alt="${p.icons[0].name}" width="24" height="24">`, 'SVG')],
        ['核对显示效果', `<p class="muted">打开 demo.html 核对全部图标；许可信息见 THIRD_PARTY_LICENSES.txt。编程助手可通过只读 MCP 检索本库，令牌在「个人资料 → 访问令牌」创建。</p>`],
      ].map(([t, b], i) => `<li style="display:grid;grid-template-columns:28px 1fr;gap:12px"><b class="mono" style="width:28px;height:28px;display:grid;place-items:center;background:var(--ink);color:var(--bg)">${i + 1}</b><div style="display:grid;gap:10px;min-width:0"><h3 style="font-size:15px">${t}</h3>${b}</div></li>`).join('')}</ol>` });
  });

  /* ======================= 项目列表 ======================= */
  App.page('projects', {
    title: '项目',
    render() {
      const s = S();
      const q = ui.query.trim().toLowerCase();
      const f = ui.filter;
      const all = s.projects.slice().sort((a, b) => b.updatedAt - a.updatedAt);
      const counts = { all: all.length, active: all.filter((p) => p.status === 'active').length, changed: all.filter((p) => p.status === 'active' && App.changeCounts(p).total).length, archived: all.filter((p) => p.status === 'archived').length };
      const list = all.filter((p) => (f === 'all' || (f === 'active' && p.status === 'active') || (f === 'archived' && p.status === 'archived') || (f === 'changed' && p.status === 'active' && App.changeCounts(p).total)) && (!q || p.name.toLowerCase().includes(q) || p.slug.includes(q) || p.desc.includes(q)));
      const rows = list.map((p, i) => {
        const c = App.changeCounts(p);
        const r = latest(p);
        const status = p.status === 'archived' ? '<span class="tag amber">已归档 · 只读</span>' : !r ? '<span class="tag">草稿 · 未发布</span>' : c.total ? `<span class="tag warn dot">${c.total} 项未发布</span>` : `<span class="tag ok">与 ${esc(r.v)} 一致</span>`;
        return `<div class="prow" role="row">
          <a class="cover-link" href="#/wb/${p.id}/drafts" aria-label="打开 ${esc(p.name)} 工作台"></a>
          <span class="idx">${String(i + 1).padStart(2, '0')}</span>
          <div class="name"><b>${esc(p.name)} <span class="mono">${esc(p.slug)}</span> ${status}</b><p>${esc(p.desc)}</p></div>
          <div class="thumbs">${p.icons.slice(0, 5).map((ic) => `<button data-act="openIconWb" data-p="${p.id}" data-slug="${ic.slug}" aria-label="检视 ${esc(ic.name)}" data-tip="${esc(ic.name)}">${App.iconSvg(ic)}</button>`).join('')}${p.icons.length > 5 ? `<span class="faint mono" style="font-size:12px;align-self:center;padding-left:6px">+${p.icons.length - 5}</span>` : ''}</div>
          <div class="meta"><b>${p.icons.length} 枚 · ${r ? esc(r.v) : '未发布'}</b><span>${p.groups.length ? p.groups.length + ' 个分组' : '无分组'}</span></div>
          <div class="meta upd"><span>更新于 ${App.ago(p.updatedAt)}</span><span>创建者 ${esc(p.creator)}</span></div>
          <div class="row-actions">${r ? `<a class="btn sm ghost icon" href="#/use/${p.id}" aria-label="查看已发布库" data-tip="查看已发布库">${I('eye')}</a>` : ''}<button class="btn sm ghost icon" data-act="projMore" data-p="${p.id}" aria-label="更多操作：${esc(p.name)}" aria-haspopup="menu">${I('more')}</button></div>
        </div>`;
      }).join('');
      return `<div class="page">
        <div class="page-head"><div class="titles"><p class="eyebrow">团队共享</p><h1>项目</h1><p class="sub">所有成员共享项目与草稿。整行进入工作台，缩略图直达对应图标。</p></div>
          <div class="actions"><button class="btn" data-act="importBackup">${I('upload')}导入项目备份</button><button class="btn primary" data-act="newProject">${I('plus')}新建项目</button></div></div>
        <div class="toolbar">
          <div class="input-wrap search">${I('search')}<input class="input" id="proj-q" placeholder="搜索名称、标识或简介" value="${esc(ui.query)}" data-input="projQ" aria-label="搜索项目"></div>
          <div class="tabs sm" role="tablist" aria-label="项目状态" style="border:0">${[['all', '全部'], ['active', '使用中'], ['changed', '待发布'], ['archived', '已归档']].map(([k, l]) => `<button role="tab" aria-selected="${f === k}" data-act="projFlt" data-k="${k}">${l} <span class="count">${counts[k]}</span></button>`).join('')}</div>
        </div>
        ${list.length ? `<div class="plist" role="table" aria-label="项目列表"><div class="plist-head" role="row"><span></span><span>项目</span><span>草稿样张</span><span>规模</span><span class="upd">更新</span><span></span></div>${rows}</div>` : `<div class="empty" style="margin-top:16px"><div class="art">${I('projects', 28)}</div><h3>${q ? `没有匹配「${esc(ui.query)}」的项目` : '这里还没有项目'}</h3><p>${q ? '换个关键词，或清除筛选。' : '新建一个项目，或从备份导入。'}</p>${q ? '<button class="btn" data-act="projClear">清除筛选</button>' : '<button class="btn primary" data-act="newProject">新建项目</button>'}</div>`}
      </div>`;
    },
  });
  on('projQ', (el) => { ui.query = el.value; App.update(); });
  on('projFlt', (el) => { ui.filter = el.getAttribute('data-k'); App.update(); });
  on('projClear', () => { ui.query = ''; ui.filter = 'all'; App.update(); });
  on('openIconWb', (el) => App.go(`#/wb/${el.getAttribute('data-p')}/drafts?icon=${el.getAttribute('data-slug')}`));
  on('projMore', (el) => {
    const s = S(); const p = App.proj(el.getAttribute('data-p'));
    const canArchive = s.role === 'admin' || p.creator === s.profile.name;
    App.menu(el, [
      ...(p.releases.length ? [{ label: '查看已发布库', icon: 'eye', run: () => App.go(`#/use/${p.id}`) }, { label: `下载 ${latest(p).v} ZIP`, icon: 'download', run: () => App.toast('正在下载（演示）', { tone: 'ok' }) }] : []),
      { label: '版本管理', icon: 'history', run: () => App.go(`#/wb/${p.id}/versions`) },
      { label: '项目设置', icon: 'gear', run: () => App.go(`#/wb/${p.id}/settings`) },
      { label: '导出项目备份', icon: 'archive', disabled: !canArchive, run: () => App.toast(`已导出 ${p.slug}.rinova-project.zip（演示）`, { tone: 'ok' }) },
      '-',
      p.status === 'archived'
        ? { label: '解除归档', icon: 'archive', disabled: !canArchive, run: () => { p.status = 'active'; App.save(); App.update(); App.toast(`「${p.name}」已解除归档`, { tone: 'ok' }); } }
        : { label: '归档项目…', icon: 'archive', disabled: !canArchive, run: () => App.confirmNear(el, { title: `归档「${p.name}」？`, text: '归档后项目只读，成员仍可浏览与下载历史版本。可随时解除归档。', ok: '归档', danger: false, onOk: () => { p.status = 'archived'; App.save(); App.update(); App.toast(`已归档「${p.name}」`, { action: { label: '撤销', run: () => { p.status = 'active'; App.save(); App.update(); } } }); } }) },
      ...(s.role === 'admin' ? [{ label: '永久删除…', icon: 'trash', danger: true, disabled: p.status !== 'archived', run: () => App.deleteProject(p) }] : []),
    ], { place: 'bottom-end', w: 220 });
  });
  App.deleteProject = (p, after) => {
    const m = App.modal({ title: '永久删除项目', sub: '此操作不可撤销', w: 480, body: `<div style="display:grid;gap:14px"><p>将永久删除「<b>${esc(p.name)}</b>」的草稿、全部 ${p.releases.length} 个历史版本与 ZIP 文件。已部署到业务系统的离线包不受影响。</p><div class="field"><label for="del-name">输入项目名称「${esc(p.name)}」以确认</label><input class="input" id="del-name" autocomplete="off"></div></div>`, foot: `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn danger solid" id="del-ok" disabled>永久删除</button>` });
    const inp = m.el.querySelector('#del-name'), ok = m.el.querySelector('#del-ok');
    inp.addEventListener('input', () => { ok.disabled = inp.value.trim() !== p.name; });
    ok.addEventListener('click', () => { S().projects = S().projects.filter((x) => x !== p); App.save(); m.close(); App.toast(`已永久删除「${p.name}」`); if (after) after(); else App.update(); });
  };

  function slugify(name) {
    const map = { 商城: 'mall', 后台: 'admin', 管理: 'admin', 移动: 'mobile', 端: '', 活动: 'campaign', 官网: 'site', 图标: 'icons', 设计: 'design', 系统: 'system', 支付: 'pay', 会员: 'member', 数据: 'data' };
    let out = name.trim();
    Object.entries(map).forEach(([k, v]) => { out = out.split(k).join(' ' + v + ' '); });
    out = out.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return out || '';
  }
  on('newProject', () => {
    const m = App.modal({ title: '新建项目', sub: '创建后进入工作台添加图标', w: 520, body: `<form id="np-form" style="display:grid;gap:16px" novalidate>
      <div class="field"><label for="np-name">项目名称 <span class="req">*</span></label><input class="input" id="np-name" maxlength="60" placeholder="例如 会员中心" autofocus><span class="err" id="np-err" hidden></span></div>
      <div class="field"><label for="np-slug">英文标识</label><input class="input mono" id="np-slug" maxlength="40" placeholder="自动生成"><span class="hint">用于字体文件名与 MCP 检索，创建后不可修改。</span></div>
      <div class="field"><label for="np-desc">简介</label><textarea class="textarea" id="np-desc" rows="2" maxlength="300" placeholder="选填，帮助成员判断用途"></textarea></div></form>`, foot: `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" id="np-ok">创建并进入工作台</button>` });
    const name = m.el.querySelector('#np-name'), slug = m.el.querySelector('#np-slug');
    let touched = false;
    slug.addEventListener('input', () => { touched = true; });
    name.addEventListener('input', () => { if (!touched) slug.value = slugify(name.value); name.removeAttribute('aria-invalid'); m.el.querySelector('#np-err').hidden = true; });
    const submit = (e) => {
      e && e.preventDefault();
      const n = name.value.trim(); const sl = slug.value.trim() || slugify(n) || 'project-' + App.uid('').slice(0, 4);
      const err = m.el.querySelector('#np-err');
      if (!n) { name.setAttribute('aria-invalid', 'true'); err.hidden = false; err.textContent = '请输入项目名称。'; name.focus(); return; }
      if (S().projects.some((p) => p.slug === sl)) { slug.setAttribute('aria-invalid', 'true'); err.hidden = false; err.textContent = `标识「${sl}」已被使用，请换一个。`; slug.focus(); return; }
      const id = App.uid('p');
      S().projects.unshift({ id, name: n, slug: sl, desc: m.el.querySelector('#np-desc').value.trim(), creator: S().profile.name, status: 'active', updatedAt: Date.now(), groups: [], font: { family: sl, baseClass: 'icon', prefix: 'icon-', fileName: sl, fontDir: 'fonts/', formats: ['woff2', 'woff', 'ttf'] }, icons: [], releases: [], deleted: [] });
      App.save(); m.close(); App.go(`#/wb/${id}/drafts`); App.toast(`已创建「${n}」`, { tone: 'ok' });
    };
    m.el.querySelector('#np-ok').addEventListener('click', submit);
    m.el.querySelector('#np-form').addEventListener('submit', submit);
  });

  on('importBackup', () => {
    const st = { file: null, mode: 'new' };
    const admin = S().role === 'admin';
    const body = () => !st.file ? `<div class="dropzone" style="cursor:pointer" data-pick>${I('upload', 28)}<b>选择或拖入 .rinova-project.zip</b><span class="faint" style="font-size:12px">先分析内容，确认后才会写入</span><button class="btn sm" data-pick>选择文件</button></div>` : `
      <div class="card card-pad" style="display:grid;gap:10px"><div style="display:flex;gap:10px;align-items:center">${I('archive', 18)}<b class="mono" style="flex:1;overflow-wrap:anywhere">${st.file}</b><button class="text-btn" data-pick>重新选择</button></div><dl class="kv"><dt>项目</dt><dd>商城前台 · mall-web</dd><dt>图标</dt><dd class="mono">28</dd><dt>历史版本</dt><dd class="mono">3（v1–v3）</dd><dt>备份时间</dt><dd class="mono">2026-12-20 18:04</dd></dl><p class="tag warn" style="justify-self:start">与已有项目「商城前台」标识相同</p></div>
      <div class="field" style="margin-top:16px"><span class="field-label">导入方式</span><div class="radio-row" role="radiogroup">
        <button class="radio-card" role="radio" aria-checked="${st.mode === 'new'}" data-mode="new"><b>导入为新项目</b><span>创建者为你，标识自动改为 mall-web-2</span></button>
        <button class="radio-card" role="radio" aria-checked="${st.mode === 'over'}" data-mode="over" ${admin ? '' : 'disabled aria-disabled="true"'}><b>覆盖「商城前台」</b><span>${admin ? '覆盖前自动备份目标项目，保留双方已用 Unicode' : '仅管理员可覆盖已有项目'}</span></button></div></div>`;
    const foot = () => `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn ${st.mode === 'over' ? 'danger solid' : 'primary'}" data-ok ${st.file ? '' : 'disabled'}>${st.mode === 'over' ? '确认覆盖' : '确认导入'}</button>`;
    const m = App.modal({ title: '导入项目备份', w: 560, body: body(), foot: foot() });
    const redraw = () => { m.el.querySelector('.modal-body').innerHTML = body(); m.el.querySelector('.modal-foot').innerHTML = foot(); };
    m.el.addEventListener('click', (e) => {
      if (e.target.closest('[data-pick]')) { st.file = 'mall-web-2026-12-20.rinova-project.zip'; redraw(); }
      const md = e.target.closest('[data-mode]'); if (md && !md.disabled) { st.mode = md.getAttribute('data-mode'); redraw(); }
      if (e.target.closest('[data-ok]')) {
        const b = e.target.closest('[data-ok]'); b.disabled = true; b.innerHTML = '<span class="spin"></span>' + (st.mode === 'over' ? '正在备份并覆盖…' : '正在导入…');
        setTimeout(() => {
          if (st.mode === 'new') { const src = App.proj('mall'); const cp = App.clone(src); cp.id = App.uid('p'); cp.name = '商城前台（导入）'; cp.slug = 'mall-web-2'; cp.creator = S().profile.name; cp.updatedAt = Date.now(); S().projects.unshift(cp); }
          App.save(); m.close(); App.update(); App.toast(st.mode === 'new' ? '已导入为新项目「商城前台（导入）」' : '已覆盖「商城前台」，覆盖前的自动备份可在平台管理还原', { tone: 'ok' });
        }, 900);
      }
    });
  });
})();
