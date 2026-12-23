/* 添加图标创作台：来源切换 + 导入 SVG 核对清单 + 外部图标库 + 跨项目复用。AI 创作见 ai.js。 */
(function () {
  const { I, esc, glyph, on } = App;
  const S = () => App.state;
  const st = { last: 'ai', svgItems: [], svgGroup: '', lib: 'all', libFlt: 'all', libQ: '', libSel: new Set(), libPage: 1, projSrc: null, projScope: 'release', projQ: '', projSel: new Set() };
  const SRC = [['ai', 'sparkle', 'AI 创作'], ['svg', 'upload', '导入 SVG'], ['lib', 'library', '外部图标库'], ['proj', 'projects', '从其他项目']];

  App.studio = {
    lastSrc: () => st.last,
    render(p, route) {
      const src = route.query.src || st.last;
      st.last = src;
      if (p.status !== 'active') return `<div class="page"><div class="empty" style="margin-top:40px"><div class="art">${I('lock', 28)}</div><h3>归档项目不能添加图标</h3><p>解除归档后才能继续编辑。</p><a class="btn" href="#/wb/${p.id}/drafts">返回草稿</a></div></div>`;
      const rail = `<nav class="studio-rail" aria-label="添加方式"><div class="rail-title" style="font:600 11px var(--mono);letter-spacing:.1em;color:var(--ink-3);padding:6px 16px 8px">添加方式</div>${SRC.map(([k, ic, l]) => `<a class="rail-item" data-src="${k}" href="#/wb/${p.id}/studio?src=${k}" aria-current="${src === k ? 'page' : 'false'}" aria-selected="${src === k}">${I(ic)}${l}</a>`).join('')}
        <div style="margin:16px;padding:12px;border:1px solid var(--line);font-size:12px;color:var(--ink-2);line-height:1.6">加入后进入<b>共享草稿</b>，发布前不会影响已发布版本。</div></nav>`;
      const tabs = `<div class="studio-src-tabs"><div class="tabs" role="tablist" aria-label="添加方式">${SRC.map(([k, ic, l]) => `<a role="tab" data-src="${k}" href="#/wb/${p.id}/studio?src=${k}" aria-selected="${src === k}" style="${k === 'ai' ? 'color:var(--violet)' : ''}">${I(ic, 15)}${l}</a>`).join('')}</div><span class="note">加入后进入共享草稿，发布前不影响已发布版本</span></div>`;
      let body = '';
      if (src === 'ai') body = App.ai.render(p, route);
      if (src === 'svg') body = svgView(p);
      if (src === 'lib') body = libView(p);
      if (src === 'proj') body = projView(p);
      return `<div class="studio">${tabs}<div class="studio-body" data-keep-scroll="studio-${src}">${body}</div></div>`;
    },
    mount(p, route) { fitStudio(); if ((route.query.src || st.last) === 'ai') App.ai.mount(p, route); },
  };

  /* 创作台撑满剩余视口高度（顶栏、横幅、底栏高度都可能变化） */
  function fitStudio() {
    const el = document.querySelector('.studio'); const main = document.getElementById('main');
    if (!el || !main) return;
    const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
    el.style.height = Math.max(480, main.clientHeight - top) + 'px';
  }
  window.addEventListener('resize', fitStudio);

  /* ===================== 导入 SVG ===================== */
  const SAMPLE = [
    { file: '会员.svg', name: '会员', slug: 'member', glyph: 'user', issue: null },
    { file: 'shopping-cart.svg', name: '购物车', slug: 'cart', glyph: 'cart', issue: 'conflict' },
    { file: 'coffee.svg', name: '咖啡', slug: 'coffee', glyph: 'coffee', issue: 'history' },
    { file: 'promo-badge.svg', name: '促销', slug: 'promo', glyph: 'tag', issue: 'duplicate' },
    { file: 'banner-colorful.svg', name: '彩色横幅', slug: 'banner-colorful', glyph: 'flag', issue: 'multicolor' },
    { file: 'tracker.svg', name: 'tracker', slug: 'tracker', glyph: 'eye', issue: 'unsafe' },
  ];
  function svgView(p) {
    const items = st.svgItems;
    const ready = items.filter((x) => x.decision !== 'skip' && x.issue !== 'unsafe' && (!x.issue || x.decision));
    const pending = items.filter((x) => x.issue && x.issue !== 'unsafe' && !x.decision);
    const issueTag = (x) => ({
      conflict: `<span class="tag warn">标识冲突</span>`, history: `<span class="tag amber">历史标识</span>`, duplicate: `<span class="tag amber">重复图形</span>`, multicolor: `<span class="tag">多色 · 仅 SVG</span>`, unsafe: `<span class="tag danger">含脚本，已拦截</span>`,
    })[x.issue] || '<span class="tag ok">可导入</span>';
    const decide = (x, i) => {
      if (x.issue === 'conflict') return App.select({ id: 'dec-' + i, value: x.decision || '', options: [{ v: '', l: '选择处理方式' }, { v: 'replace', l: '替换现有 cart' }, { v: 'rename', l: '改名为 cart-2' }, { v: 'skip', l: '跳过' }], act: 'svgDecide', cls: 'sm' });
      if (x.issue === 'history') return App.select({ id: 'dec-' + i, value: x.decision || '', options: [{ v: '', l: '确认复用？' }, { v: 'reuse', l: '复用 coffee（不继承旧编码）' }, { v: 'skip', l: '跳过' }], act: 'svgDecide', cls: 'sm' });
      if (x.issue === 'duplicate') return App.select({ id: 'dec-' + i, value: x.decision || '', options: [{ v: '', l: '与 tag 图形相同' }, { v: 'keep', l: '仍然导入' }, { v: 'skip', l: '跳过' }], act: 'svgDecide', cls: 'sm' });
      if (x.issue === 'multicolor') return App.select({ id: 'dec-' + i, value: x.decision || 'svg', options: [{ v: 'svg', l: '保留多色，仅 SVG' }, { v: 'mono', l: '转为单色进入字体' }, { v: 'skip', l: '跳过' }], act: 'svgDecide', cls: 'sm' });
      if (x.issue === 'unsafe') return `<button class="text-btn" data-act="svgWhy" data-tip="SVG 中含 <script> 与 onload 事件">为什么？</button>`;
      return `<button class="btn ghost xs icon" data-act="svgRemove" data-i="${i}" aria-label="移出清单">${I('close', 14)}</button>`;
    };
    return `<div style="max-width:1080px;margin:0 auto;padding:24px var(--page-x) 120px;display:grid;gap:20px">
      <div><h2 style="font-size:22px">导入 SVG</h2><p class="muted">支持批量文件与粘贴代码。所有 SVG 先净化、检测冲突，确认后才写入草稿。</p></div>
      <div style="display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px" class="svg-in">
        <button class="dropzone" data-act="svgPick">${I('upload', 28)}<b>拖入 SVG 文件，或点击选择</b><span class="faint" style="font-size:12px">单次最多 500 个 · 文件名会自动转为英文标识</span></button>
        <div class="field"><label for="svg-paste">粘贴 SVG 代码</label><textarea class="textarea mono" id="svg-paste" rows="5" placeholder="<svg viewBox=&quot;0 0 24 24&quot;>…</svg>" style="font-size:12px"></textarea><button class="btn sm" data-act="svgPaste" style="justify-self:start">加入清单</button></div>
      </div>
      ${items.length ? `<section style="display:grid;gap:12px"><div class="section-head" style="margin:0"><h2 style="font-size:16px">核对清单 <span class="mono faint">${items.length}</span></h2>${pending.length ? `<span class="tag warn">${pending.length} 项待处理</span>` : '<span class="tag ok">全部已核对</span>'}<span class="grow"></span><span class="field-label" style="font-weight:400">加入分组</span>${App.select({ id: 'svg-group', value: st.svgGroup, options: [{ v: '', l: '未分组' }, ...p.groups.map((g) => ({ v: g, l: g }))], act: 'svgGroup', cls: 'sm' })}</div>
        <div class="checklist">${items.map((x, i) => `<div class="cl-row ${x.decision === 'skip' || x.issue === 'unsafe' ? 'skip' : ''}"><span class="gl">${glyph(x.glyph, x.issue === 'multicolor' && x.decision !== 'mono' ? {} : {})}</span><div class="field" style="gap:2px"><input class="input sm" id="svn-${i}" value="${esc(x.name)}" data-input="svgName" data-i="${i}" aria-label="显示名称" ${x.issue === 'unsafe' ? 'disabled' : ''}><span class="faint mono" style="font-size:11px">${esc(x.file)}</span></div><div class="slug-col"><input class="input sm mono" id="svs-${i}" value="${esc(x.decision === 'rename' ? x.slug + '-2' : x.slug)}" data-input="svgSlug" data-i="${i}" aria-label="英文标识" ${x.issue === 'unsafe' ? 'disabled' : ''}></div><span>${issueTag(x)}</span><span>${decide(x, i)}</span></div>`).join('')}</div></section>
        <div class="batchbar" style="position:sticky"><b class="count">${ready.length} 枚可加入</b><span class="faint lbl-md" style="font-size:13px">${pending.length ? `还有 ${pending.length} 项需要选择处理方式` : `写入「${esc(p.name)}」草稿${st.svgGroup ? ' · ' + esc(st.svgGroup) : ''}`}</span><span class="grow"></span><button class="btn sm ghost" data-act="svgClear">清空清单</button><button class="btn primary" data-act="svgCommit" ${ready.length && !pending.length ? '' : 'disabled'}>确认加入草稿</button></div>`
        : `<div class="empty" style="border-style:solid"><p class="faint">清单为空。选择文件后，在这里统一核对名称、标识与冲突。</p></div>`}
    </div>`;
  }
  on('svgPick', () => { if (!st.svgItems.length) st.svgItems = App.clone(SAMPLE); App.update(); App.toast('已读取 6 个文件（演示样例）'); });
  on('svgPaste', () => { const t = document.getElementById('svg-paste'); if (!t.value.trim().startsWith('<svg')) { App.toast('没有识别到 <svg> 根节点，请检查粘贴内容', { tone: 'danger' }); t.focus(); return; } st.svgItems.push({ file: '粘贴内容', name: '粘贴图标', slug: 'pasted-' + (st.svgItems.length + 1), glyph: 'star', issue: null }); App.update(); });
  on('svgDecide', (el, v) => { const i = +el.id.split('-')[1]; st.svgItems[i].decision = v || null; App.update(); });
  on('svgName', (el) => { st.svgItems[+el.getAttribute('data-i')].name = el.value; });
  on('svgSlug', (el) => { st.svgItems[+el.getAttribute('data-i')].slug = el.value; });
  on('svgRemove', (el) => { st.svgItems.splice(+el.getAttribute('data-i'), 1); App.update(); });
  on('svgClear', () => { st.svgItems = []; App.update(); });
  on('svgGroup', (el, v) => { st.svgGroup = v; App.update(); });
  on('svgWhy', (el) => App.pop(el, `<div class="pop-body"><div class="pop-title">已拦截不安全内容</div><p class="pop-text">该文件包含 &lt;script&gt; 与 onload 事件属性。为保护使用者，平台不会导入含脚本、外部引用或实体声明的 SVG。请在设计工具中重新导出纯图形。</p></div>`, { w: 300 }));
  on('svgCommit', (el) => {
    const p = App.proj(App.route.parts[1]);
    el.disabled = true; el.innerHTML = '<span class="spin"></span>加入中…';
    setTimeout(() => {
      let n = 0;
      st.svgItems.forEach((x) => {
        if (x.issue === 'unsafe' || x.decision === 'skip' || (x.issue && !x.decision && x.issue !== 'multicolor')) return;
        let slug = x.decision === 'rename' ? x.slug + '-2' : x.slug;
        if (x.decision === 'replace') { const ex = p.icons.find((i) => i.slug === slug); if (ex) { ex.change = ex.change || 'mod'; ex.updatedAt = Date.now(); n++; return; } }
        while (p.icons.some((i) => i.slug === slug)) slug += '-2';
        const svgOnly = x.issue === 'multicolor' && x.decision !== 'mono';
        p.icons.push({ id: p.id + ':' + slug, slug, name: x.name, glyph: x.glyph, group: st.svgGroup || null, keywords: [x.name], mode: svgOnly ? 'svg' : 'font', unicode: svgOnly ? null : 'E0' + (0x40 + p.icons.length).toString(16).toUpperCase(), change: 'new', source: '本地 SVG · ' + x.file, license: '团队自有', updatedBy: S().profile.name, updatedAt: Date.now(), params: { scale: 1, dx: 0, dy: 0, rot: 0 }, multicolor: svgOnly });
        n++;
      });
      p.updatedAt = Date.now(); st.svgItems = []; App.save(); App.update();
      App.toast(`已加入 ${n} 枚到「${p.name}」草稿`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${p.id}/drafts?filter=changed`) } });
    }, 700);
  });

  /* ===================== 外部图标库 ===================== */
  const LIB_STYLE = { tabler: { sw: 2 }, lucide: { sw: 1.8 }, phosphor: { sw: 1.5 }, team: { sw: 1.6, fill: false, join: 'miter' }, material: { sw: 2, fill: true } };
  function libIcons(src) {
    const GL = window.RI_GLYPHS.list;
    const off = { tabler: 0, lucide: 7, phosphor: 13, team: 21 }[src.id] || 0;
    return GL.map((g, i) => GL[(i + off) % GL.length]).map((g) => ({ key: src.id + ':' + g.slug, src, slug: g.slug, name: g.name, glyph: g.slug, kw: g.kw, p: LIB_STYLE[src.id] || {} }));
  }
  function libView(p) {
    const s = S();
    const libs = s.sources.filter((x) => x.enabled && (!s.offline || x.synced));
    const hidden = s.sources.filter((x) => x.enabled && s.offline && !x.synced);
    const active = st.lib === 'all' ? libs : libs.filter((x) => x.id === st.lib);
    let icons = active.flatMap(libIcons);
    const q = st.libQ.trim().toLowerCase();
    if (q) icons = icons.filter((x) => x.name.includes(q) || x.slug.includes(q) || x.kw.some((k) => k.includes(q)));
    const has = (x) => p.icons.some((i) => i.slug === x.slug);
    if (st.libFlt === 'new') icons = icons.filter((x) => !has(x));
    if (st.libFlt === 'added') icons = icons.filter(has);
    const shown = icons.slice(0, st.libPage * 40);
    const sel = st.libSel;
    return `<div class="lib-tools">
        <div class="tabs sm" role="tablist" aria-label="图库" style="border:0;flex:0 1 auto">${[['all', '全部', null], ...libs.map((x) => [x.id, x.name, x.total])].map(([k, l, n]) => `<button role="tab" aria-selected="${st.lib === k}" data-act="libTab" data-k="${k}">${esc(l)}${n ? ` <span class="count">${n.toLocaleString()}</span>` : ''}</button>`).join('')}</div>
        <span class="grow"></span>
        <div class="input-wrap" style="width:220px">${I('search')}<input class="input sm" id="lib-q" placeholder="中英文搜索，如「购物」" value="${esc(st.libQ)}" data-input="libQ" aria-label="搜索外部图标"></div>
        ${App.select({ id: 'lib-flt', value: st.libFlt, options: [{ v: 'all', l: '全部状态' }, { v: 'new', l: '未加入项目' }, { v: 'added', l: '已在项目中' }], act: 'libFlt', cls: 'sm', label: '加入状态' })}
        <button class="btn sm" data-act="libManage" aria-haspopup="dialog">${I('gear', 14)}管理</button>
      </div>
      ${hidden.length ? `<div class="banner" style="border-left-width:4px">${I('offline')}<span class="grow">离线中，已隐藏未同步的图库：${hidden.map((x) => esc(x.name)).join('、')}</span></div>` : ''}
      <div style="padding:16px 20px 120px">
        ${shown.length ? `<div class="specimen ${sel.size ? 'selecting' : ''}" style="--cell:116px">${shown.map((x) => { const on = sel.has(x.key); const added = has(x); return `<div class="cell lib-cell wave ${on ? 'selected' : ''}"><button class="sel" data-act="libSel" data-k="${x.key}" role="checkbox" aria-checked="${on}" aria-label="选择 ${esc(x.name)}（${esc(x.src.name)}）" style="z-index:2">${I('check')}</button><button data-act="libSel" data-k="${x.key}" style="position:absolute;inset:0" aria-hidden="true" tabindex="-1"></button><span class="glyph" style="pointer-events:none">${glyph(x.glyph, x.p)}</span><span class="name" style="pointer-events:none">${esc(x.name)}<span class="slug" style="display:block">${esc(x.src.name)}</span></span>${added ? '<span class="added tag ok" style="height:18px;font-size:11px;pointer-events:none">已加入</span>' : ''}</div>`; }).join('')}</div>
        ${shown.length < icons.length ? `<div style="display:grid;justify-items:center;padding:20px"><button class="btn" data-act="libMore">加载更多 · 剩余 ${icons.length - shown.length}</button></div>` : `<p class="faint" style="text-align:center;padding:16px;font-size:12px">已显示全部 ${icons.length} 枚（演示数据）</p>`}`
        : `<div class="empty"><div class="art">${I('search', 28)}</div><h3>没有匹配的图标</h3><button class="btn" data-act="libReset">清除筛选</button></div>`}
        ${sel.size ? `<div class="batchbar" style="position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom))"><b class="count">已选 ${sel.size}</b><button class="text-btn" data-act="libView">查看已选</button><span class="grow"></span><span class="faint lbl-md" style="font-size:12px">保留来源与许可信息</span><button class="btn sm ghost" data-act="libClear">清空</button><button class="btn primary" data-act="libAdd">${I('plus')}加入</button></div>` : ''}
      </div>`;
  }
  on('libTab', (el) => { st.lib = el.getAttribute('data-k'); st.libPage = 1; App.update(); });
  on('libQ', (el) => { st.libQ = el.value; st.libPage = 1; App.update(); });
  on('libFlt', (el, v) => { st.libFlt = v; App.update(); });
  on('libSel', (el) => { const k = el.getAttribute('data-k'); st.libSel.has(k) ? st.libSel.delete(k) : st.libSel.add(k); App.update(); });
  on('libMore', () => { st.libPage++; App.update(); });
  on('libReset', () => { st.libQ = ''; st.libFlt = 'all'; st.lib = 'all'; App.update(); });
  on('libClear', () => { st.libSel.clear(); App.update(); });
  on('libView', (el) => {
    const all = S().sources.flatMap(libIcons); const sel = all.filter((x) => st.libSel.has(x.key));
    App.pop(el, `<div class="pop-body"><div class="pop-title">已选 ${sel.length} 枚</div><div style="display:grid;gap:4px;max-height:260px;overflow:auto">${sel.map((x) => `<div style="display:flex;align-items:center;gap:8px;font-size:13px"><span style="width:28px;height:28px;display:grid;place-items:center;background:var(--bg-subtle)">${glyph(x.glyph, x.p, 16)}</span><span style="flex:1">${esc(x.name)} <span class="faint mono" style="font-size:11px">${esc(x.src.name)}</span></span><button class="btn ghost xs icon" data-act="libSel" data-k="${x.key}" data-close aria-label="移出">${I('close', 12)}</button></div>`).join('')}</div></div>`, { w: 300, place: 'top-start' });
  });
  on('libManage', (el) => {
    const s = S();
    const p2 = App.pop(el, `<div class="pop-body"><div class="pop-title">我的图库范围</div><p class="pop-text">只影响你在此处浏览的范围，不改变平台启用状态。</p><div style="display:grid;gap:8px">${s.sources.filter((x) => x.enabled).map((x) => `<label class="check on" style="justify-content:space-between"><span style="display:flex;gap:8px;align-items:center"><input type="checkbox" checked><span class="box">${I('check')}</span>${esc(x.name)}</span><span class="faint" style="font-size:12px">${x.synced ? '已同步' : '在线'} · ${esc(x.license)}</span></label>`).join('')}</div>${s.role === 'admin' ? `<a class="link" href="#/admin/sync" style="font-size:13px">新增或同步图库 →</a>` : '<p class="faint" style="font-size:12px">新增图库请联系管理员。</p>'}</div>`, { w: 320, place: 'bottom-end' });
  });
  on('libAdd', (el) => {
    const p = App.proj(App.route.parts[1]);
    const all = S().sources.flatMap(libIcons); const sel = all.filter((x) => st.libSel.has(x.key));
    el.disabled = true; el.innerHTML = '<span class="spin"></span>加入中…';
    setTimeout(() => {
      let n = 0, renamed = 0;
      sel.forEach((x) => { let slug = x.slug; if (p.icons.some((i) => i.slug === slug)) { slug = `${x.slug}-${x.src.id}`; renamed++; } if (p.icons.some((i) => i.slug === slug)) return; p.icons.push({ id: p.id + ':' + slug, slug, name: x.name, glyph: x.glyph, group: null, keywords: x.kw, mode: 'font', unicode: 'E0' + (0x60 + p.icons.length).toString(16).toUpperCase(), change: 'new', source: `Iconify · ${x.src.name}`, license: x.src.license, updatedBy: S().profile.name, updatedAt: Date.now(), params: { scale: 1, dx: 0, dy: 0, rot: 0, sw: x.p.sw } }); n++; });
      st.libSel.clear(); p.updatedAt = Date.now(); App.save(); App.update();
      App.toast(`已加入 ${n} 枚到「${p.name}」草稿${renamed ? `，${renamed} 枚因标识重复自动加上来源后缀` : ''}`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${p.id}/drafts?filter=changed`) } });
    }, 600);
  });

  /* ===================== 从其他项目复用 ===================== */
  function projView(p) {
    const others = S().projects.filter((x) => x.id !== p.id && x.icons.length);
    if (!st.projSrc || !others.some((x) => x.id === st.projSrc)) st.projSrc = others[0] && others[0].id;
    const src = App.proj(st.projSrc);
    if (!src) return `<div class="page"><div class="empty" style="margin-top:32px"><h3>没有可复用的其他项目</h3></div></div>`;
    const scopes = [...src.releases.map((r, i) => ({ v: r.v, l: `${r.v}${i === 0 ? '（最新发布）' : ''}` })), ...(src.status === 'active' ? [{ v: 'draft', l: '当前草稿（未发布）' }] : [])];
    if (!scopes.some((s) => s.v === st.projScope)) st.projScope = scopes[0].v;
    let icons = st.projScope === 'draft' ? src.icons : App.snapshot(src, st.projScope);
    const q = st.projQ.trim().toLowerCase();
    if (q) icons = icons.filter((i) => i.name.includes(q) || i.slug.includes(q));
    const sel = st.projSel;
    const conflicts = [...sel].filter((s) => p.icons.some((i) => i.slug === s));
    return `<div style="display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100%" class="proj-src">
      <nav class="rail" aria-label="来源项目" style="max-height:none"><div class="rail-title">来源项目</div>${others.map((x) => `<button class="rail-item" aria-selected="${x.id === src.id}" data-act="projSrc" data-k="${x.id}"><span style="width:20px">${App.iconSvg(x.icons[0], 16)}</span><span style="overflow:hidden;text-overflow:ellipsis">${esc(x.name)}</span><span class="count">${x.icons.length}</span></button>`).join('')}<p class="faint" style="font-size:12px;padding:12px 16px">只显示你有权读取的内容；复制不会修改来源。</p></nav>
      <div style="min-width:0">
        <div class="lib-tools"><b>${esc(src.name)}</b>${App.select({ id: 'proj-scope', value: st.projScope, options: scopes, act: 'projScope', cls: 'sm', label: '来源版本' })}<span class="grow"></span><div class="input-wrap" style="width:220px">${I('search')}<input class="input sm" id="proj-q2" placeholder="搜索" value="${esc(st.projQ)}" data-input="projQ2" aria-label="搜索来源图标"></div></div>
        <div style="padding:16px 20px 120px">${App.comp.grid(icons, { cell: 112, selecting: true, selAct: 'projSel', openAct: 'projSel', label: '来源图标' }).replace(/class="cell wave /g, (m) => m)}</div>
        ${sel.size ? `<div class="batchbar" style="position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom))"><b class="count">已选 ${sel.size}</b>${conflicts.length ? `<span class="tag warn">${conflicts.length} 个标识冲突</span>` : '<span class="tag ok">预检通过</span>'}<span class="grow"></span><button class="btn sm ghost" data-act="projClear">清空</button><button class="btn primary" data-act="projAdd">加入当前项目</button></div>` : ''}
      </div></div>`;
  }
  on('projSrc', (el) => { st.projSrc = el.getAttribute('data-k'); st.projSel.clear(); st.projScope = 'release'; App.update(); });
  on('projScope', (el, v) => { st.projScope = v; st.projSel.clear(); App.update(); });
  on('projQ2', (el) => { st.projQ = el.value; App.update(); });
  on('projSel', (el) => { const k = el.getAttribute('data-slug'); st.projSel.has(k) ? st.projSel.delete(k) : st.projSel.add(k); App.ui.selected = st.projSel; App.update(); });
  on('projClear', () => { st.projSel.clear(); App.update(); });
  on('projAdd', () => {
    const p = App.proj(App.route.parts[1]); const src = App.proj(st.projSrc);
    const pool = st.projScope === 'draft' ? src.icons : App.snapshot(src, st.projScope);
    const sel = pool.filter((i) => st.projSel.has(i.slug));
    const conflicts = sel.filter((i) => p.icons.some((x) => x.slug === i.slug));
    const doAdd = (mode) => {
      let n = 0;
      sel.forEach((i) => { const c = p.icons.find((x) => x.slug === i.slug); if (c) { if (mode === 'skip') return; if (mode === 'replace') { c.glyph = i.glyph; c.params = { ...i.params }; c.change = c.change || 'mod'; n++; return; } } let slug = i.slug; while (p.icons.some((x) => x.slug === slug)) slug += '-2'; p.icons.push({ ...App.clone(i), id: p.id + ':' + slug, slug, change: 'new', group: null, source: `复制自 ${src.name} · ${st.projScope === 'draft' ? '草稿' : st.projScope}`, updatedBy: S().profile.name, updatedAt: Date.now() }); n++; });
      st.projSel.clear(); p.updatedAt = Date.now(); App.save(); App.update();
      App.toast(`已加入 ${n} 枚到「${p.name}」草稿`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${p.id}/drafts?filter=changed`) } });
    };
    if (!conflicts.length) { doAdd('rename'); return; }
    const m = App.modal({ title: '处理标识冲突', sub: `${conflicts.length} 枚与当前项目已有图标同名`, w: 520, body: `<div style="display:grid;gap:12px">${conflicts.map((i) => `<div style="display:flex;align-items:center;gap:12px"><span style="width:32px;height:32px;display:grid;place-items:center;background:var(--bg-subtle)">${App.iconSvg(i, 18)}</span><span class="mono" style="flex:1">${esc(i.slug)}</span><span class="faint">已存在</span></div>`).join('')}<div class="radio-row" role="radiogroup"><button class="radio-card" role="radio" aria-checked="true" data-cm="rename"><b>自动改名</b><span>加 -2 后缀，作为新图标</span></button><button class="radio-card" role="radio" aria-checked="false" data-cm="replace"><b>替换现有</b><span>保留原标识与 Unicode</span></button><button class="radio-card" role="radio" aria-checked="false" data-cm="skip"><b>跳过</b><span>只加入无冲突的</span></button></div></div>`, foot: `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" data-cm-ok>确认加入</button>` });
    let mode = 'rename';
    m.el.addEventListener('click', (e) => { const r = e.target.closest('[data-cm]'); if (r) { mode = r.getAttribute('data-cm'); m.el.querySelectorAll('[data-cm]').forEach((b) => b.setAttribute('aria-checked', b === r)); } if (e.target.closest('[data-cm-ok]')) { m.close(); doAdd(mode); } });
  });
})();
