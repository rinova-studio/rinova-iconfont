/* 生产态：项目工作台（草稿 / 检视编辑 / 批量 / 版本 / 发布向导 / 设置）。 */
(function () {
  const { I, esc, glyph, on } = App;
  const S = () => App.state;
  const ui = App.ui;
  const wb = { edit: null, saving: false, failNext: false, newGroup: false, settingsTab: 'basic', settingsDraft: null, ver: null };

  function canWrite(p) { return p.status === 'active'; }
  function canArchive(p) { return S().role === 'admin' || p.creator === S().profile.name; }
  function nextVersion(p) {
    const r = p.releases[0];
    if (!r) return 'v1';
    const m = r.v.match(/^(.*?)(\d+)$/);
    return m ? m[1] + (+m[2] + 1) : 'v' + (p.releases.length + 1);
  }
  App.nextVersion = nextVersion;

  /* ---------- 编辑状态 ---------- */
  function iconOf(p, slug) { return p.icons.find((i) => i.slug === slug); }
  function beginEdit(p, slug) {
    const ic = iconOf(p, slug);
    if (!ic) { wb.edit = null; return; }
    wb.edit = { pid: p.id, slug, d: { name: ic.name, slug: ic.slug, keywords: ic.keywords.join('，'), group: ic.group || '', mode: ic.mode, params: { ...ic.params } }, state: 'saved' };
  }
  function isDirty() {
    const e = wb.edit; if (!e) return false;
    const p = App.proj(e.pid); const ic = p && iconOf(p, e.slug); if (!ic) return false;
    const d = e.d;
    return d.name !== ic.name || d.slug !== ic.slug || d.keywords !== ic.keywords.join('，') || (d.group || '') !== (ic.group || '') || d.mode !== ic.mode || ['scale', 'dx', 'dy', 'rot'].some((k) => +d.params[k] !== +ic.params[k]);
  }
  App.wbDirty = isDirty;
  function guardSwitch(then) {
    if (!isDirty()) { then(); return; }
    const m = App.modal({ title: '有未保存的修改', w: 460, body: `<p>「${esc(wb.edit.d.name)}」的修改尚未保存。离开后这些修改将丢失。</p>`, foot: `<button class="btn" data-close>取消</button><span class="grow"></span><button class="btn danger" data-b="discard">放弃修改</button><button class="btn primary" data-b="save">保存后继续</button>` });
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      if (b.getAttribute('data-b') === 'discard') { wb.edit = null; m.close(); then(); }
      else { commitEdit(true); m.close(); then(); }
    });
  }
  function installGuard() {
    App.setGuard({
      check: (next) => isDirty() && !(next.parts[0] === 'wb' && next.parts[1] === wb.edit.pid && (next.parts[2] || 'drafts') === 'drafts'),
      prompt: (target) => guardSwitch(() => { wb.edit = null; location.hash = target; }),
    });
  }
  function commitEdit(silent) {
    const e = wb.edit; if (!e) return;
    const p = App.proj(e.pid); const ic = iconOf(p, e.slug);
    const d = e.d;
    const slugChanged = d.slug !== ic.slug;
    Object.assign(ic, { name: d.name.trim() || ic.name, slug: d.slug.trim() || ic.slug, keywords: d.keywords.split(/[，,\s]+/).filter(Boolean), group: d.group || null, mode: d.mode, params: { ...d.params } });
    if (!ic.change) ic.change = 'mod';
    if (slugChanged) { ic.renamedFrom = e.slug; ui.inspect = ic.slug; }
    ic.updatedBy = S().profile.name; ic.updatedAt = Date.now(); p.updatedAt = Date.now();
    e.slug = ic.slug; e.state = 'saved';
    App.save();
    if (!silent) App.toast(`已保存「${ic.name}」到草稿`, { tone: 'ok' });
  }

  /* ---------- 页面 ---------- */
  App.page('workbench', {
    title: (r) => { const p = App.proj(r.parts[1]); return p ? p.name + ' · 工作台' : '工作台'; },
    render(route) {
      const p = App.proj(route.parts[1]);
      if (!p) return `<div class="page"><div class="empty" style="margin-top:40px"><h3>项目不存在或已删除</h3><a class="btn" href="#/projects">返回项目列表</a></div></div>`;
      const tab = route.parts[2] || 'drafts';
      if (route.query.filter && ui.filter === 'all' && !wb._fltApplied) { ui.filter = route.query.filter; wb._fltApplied = true; }
      if (route.query.icon && ui.inspect !== route.query.icon && !wb._iconApplied) { ui.inspect = route.query.icon; wb._iconApplied = true; }
      let body = '';
      if (tab === 'drafts') body = drafts(p);
      else if (tab === 'versions') body = versions(p);
      else if (tab === 'settings') body = settings(p);
      else if (tab === 'studio') body = App.studio ? App.studio.render(p, route) : '';
      return head(p, tab) + body;
    },
    mount(route) {
      const p = App.proj(route.parts[1]);
      if (!p) return;
      installGuard();
      if (route.parts[2] === 'studio' && App.studio) App.studio.mount(p, route);
    },
  });
  window.addEventListener('hashchange', () => { wb._fltApplied = false; wb._iconApplied = false; });

  function head(p, tab) {
    const c = App.changeCounts(p);
    const r = p.releases[0];
    const w = canWrite(p);
    const status = p.status === 'archived' ? '<span class="tag amber">已归档 · 只读</span>' : c.total ? `<button class="change-pill" data-act="openPublish" data-p="${p.id}" data-tip="查看待发布变更"><span>待发布</span><b class="n">+${c.n}</b><b class="m">~${c.m}</b><b class="d">−${c.d}</b></button>` : r ? `<span class="tag ok">与 ${esc(r.v)} 一致</span>` : '<span class="tag">尚未发布</span>';
    const inStudio = tab === 'studio';
    const actions = inStudio
      ? `<a class="btn" href="#/wb/${p.id}/drafts">${I('back')}<span class="lbl">返回草稿</span></a>`
      : p.status === 'archived'
        ? (canArchive(p) ? `<button class="btn" data-act="unarchive" data-p="${p.id}">${I('archive')}解除归档</button>` : '')
        : `${r ? `<a class="btn ghost" href="#/use/${p.id}" data-tip="查看已发布库">${I('eye')}<span class="lbl lbl-md">已发布库</span></a>` : ''}<a class="btn" href="#/wb/${p.id}/studio?src=${App.studio ? App.studio.lastSrc() : 'ai'}">${I('plus')}<span class="lbl">添加图标</span></a><button class="btn primary" data-act="openPublish" data-p="${p.id}" ${c.total || !r ? '' : 'aria-disabled="true" data-tip="草稿与最新版本一致"'}>${I('upload')}发布 ${esc(nextVersion(p))}</button>`;
    const tabs = [['drafts', '图标草稿', p.icons.length], ['versions', '版本', p.releases.length], ['settings', '设置', null]];
    return `<div class="wb-head">
        <div class="proj"><nav class="crumbs" aria-label="面包屑"><a href="#/projects">项目</a><span class="sep">/</span></nav>
          <button class="switcher" data-act="switchProject" data-p="${p.id}" aria-haspopup="menu" aria-label="切换项目，当前 ${esc(p.name)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span>${I('chevron')}</button>${status}</div>
        <div class="actions">${actions}</div>
      </div>
      ${inStudio ? '' : `<div class="wb-tabs"><div class="tabs" role="tablist" aria-label="工作台">${tabs.map(([k, l, n]) => `<a role="tab" href="#/wb/${p.id}/${k}" aria-selected="${tab === k}">${l}${n != null ? ` <span class="count">${n}</span>` : ''}${k === 'settings' && wb.settingsDraft && wb.settingsDraft.pid === p.id && settingsDirty(p) ? ' <span class="tag warn" style="height:18px">未保存</span>' : ''}</a>`).join('')}</div></div>`}
      ${p.status === 'archived' && !inStudio ? `<div class="banner archived" role="status">${I('archive')}<span class="grow">项目已归档，内容只读。成员仍可浏览、下载历史版本和复制图标到其他项目。</span>${canArchive(p) ? `<button class="text-btn accent" data-act="unarchive" data-p="${p.id}">解除归档</button>` : '<span class="faint" style="font-size:12px">仅创建者或管理员可解除归档</span>'}</div>` : ''}`;
  }
  on('switchProject', (el) => {
    const cur = el.getAttribute('data-p');
    const tab = App.route.parts[2] || 'drafts';
    App.menu(el, [{ header: true, label: '切换项目' }, ...S().projects.map((x) => ({ label: x.name, value: x.id, radio: true, selected: x.id === cur, meta: x.status === 'archived' ? '已归档' : `${x.icons.length} 枚`, run: () => guardSwitch(() => App.go(`#/wb/${x.id}/${tab === 'studio' ? 'drafts' : tab}`)) }))], { w: 280 });
  });
  on('unarchive', (el) => { const p = App.proj(el.getAttribute('data-p')); p.status = 'active'; App.save(); App.update(); App.toast(`「${p.name}」已解除归档，可以继续编辑`, { tone: 'ok' }); });

  /* ======================= 图标草稿 ======================= */
  function drafts(p) {
    const w = canWrite(p);
    if (!p.icons.length) return emptyProject(p);
    const q = ui.query.trim().toLowerCase();
    const grp = ui.group, flt = ui.filter;
    const byGroup = p.icons.filter((i) => grp === 'all' || (grp === 'none' ? !i.group : i.group === grp));
    const list = byGroup.filter((i) => (flt === 'all' || (flt === 'changed' && i.change) || (flt === 'svg' && i.mode === 'svg') || (flt === 'ai' && (i.source || '').startsWith('AI'))) && (!q || i.name.includes(q) || i.slug.includes(q) || i.keywords.some((k) => k.includes(q)) || (i.unicode || '').toLowerCase() === q));
    if (ui.inspect && (!wb.edit || wb.edit.slug !== ui.inspect) && iconOf(p, ui.inspect)) beginEdit(p, ui.inspect);
    if (!ui.inspect) wb.edit = null;
    const changed = p.icons.filter((i) => i.change).length;
    const groups = [['all', '全部', p.icons.length], ...p.groups.map((g) => [g, g, p.icons.filter((i) => i.group === g).length]), ['none', '未分组', p.icons.filter((i) => !i.group).length]];
    const rail = `<nav class="rail" aria-label="分组"><div class="rail-title"><span class="grow">分组</span>${w ? `<button class="btn ghost xs icon" data-act="newGroup" aria-label="新建分组" data-tip="新建分组">${I('plus', 14)}</button>` : ''}</div>
      ${groups.map(([k, l, n]) => `<div style="position:relative"><button class="rail-item" aria-selected="${grp === k}" data-act="wbGroup" data-k="${esc(k)}">${I(k === 'all' ? 'grid' : k === 'none' ? 'tag' : 'folder')}<span style="overflow:hidden;text-overflow:ellipsis">${esc(l)}</span><span class="count">${n}</span></button>${w && k !== 'all' && k !== 'none' ? `<button class="btn ghost xs icon more" style="position:absolute;right:36px;top:6px" data-act="groupMore" data-k="${esc(k)}" aria-label="分组操作：${esc(l)}">${I('more', 14)}</button>` : ''}</div>`).join('')}
      ${wb.newGroup ? `<form class="rail-new" style="padding:6px 12px 6px 16px;display:flex;gap:4px" data-form="newGroup"><input class="input sm" id="ng-name" placeholder="分组名称" maxlength="20" autofocus><button class="btn sm primary" type="submit">添加</button></form>` : ''}
    </nav>`;
    const chips = `<div class="group-chips" role="tablist" aria-label="分组">${groups.map(([k, l, n]) => `<button class="chip" role="tab" aria-selected="${grp === k}" data-act="wbGroup" data-k="${esc(k)}">${esc(l)} <span class="count">${n}</span></button>`).join('')}${w ? `<button class="chip" data-act="newGroupPrompt">${I('plus', 14)}分组</button>` : ''}</div>`;
    const n = ui.selected.size;
    const ic = ui.inspect && iconOf(p, ui.inspect);
    return `<div class="drafts">
      ${rail}
      <div class="drafts-main">
        ${chips}
        <div class="toolbar">
          <div class="input-wrap search">${I('search')}<input class="input" id="wb-q" placeholder="搜索名称、标识、关键词" value="${esc(ui.query)}" data-input="wbQ" aria-label="搜索草稿图标"></div>
          <div class="seg sm" role="radiogroup" aria-label="筛选">${[['all', '全部'], ['changed', `待发布 ${changed}`], ['svg', '仅 SVG'], ['ai', 'AI 创作']].map(([k, l]) => `<button role="radio" aria-checked="${flt === k}" data-act="wbFlt" data-k="${k}">${l}</button>`).join('')}</div>
          <span class="grow"></span>
          <div class="seg sm" role="radiogroup" aria-label="预览底色"><button role="radio" aria-checked="${!ui.dark}" data-act="useDark" data-d="0" aria-label="浅底">${I('sun', 14)}</button><button role="radio" aria-checked="${ui.dark}" data-act="useDark" data-d="1" aria-label="深底">${I('moon', 14)}</button></div>
          <button class="btn sm ${ui.selecting ? 'primary' : ''}" data-act="toggleSelecting" aria-pressed="${ui.selecting}">${I('check', 14)}${ui.selecting ? '完成' : '多选'}</button>
        </div>
        <div style="padding-top:16px">
        ${list.length ? App.comp.grid(list, {
          dark: ui.dark, selecting: ui.selecting, showChanges: true, openAct: 'wbOpen', label: '草稿图标',
          quick: (x) => `<button class="btn xs icon" data-act="useCopyClass" data-p="${p.id}" data-slug="${x.slug}" aria-label="复制类名" data-tip="复制类名">${I('copy', 13)}</button><button class="btn xs icon" data-act="useBasketOne" data-p="${p.id}" data-slug="${x.slug}" aria-label="加入图标篮" data-tip="加入图标篮">${I('basket', 13)}</button>${w ? `<button class="btn xs icon" data-act="wbDelOne" data-p="${p.id}" data-slug="${x.slug}" aria-label="从草稿删除" data-tip="从草稿删除">${I('trash', 13)}</button>` : ''}`,
          tail: w && !q && flt === 'all' ? `<a class="cell add-tile wave" href="#/wb/${p.id}/studio?src=${App.studio ? App.studio.lastSrc() : 'ai'}" aria-label="添加图标"><span class="glyph">${I('plus', 24)}</span><span class="name">添加图标</span></a>` : '',
        }) : `<div class="empty"><div class="art">${I('search', 28)}</div><h3>没有符合条件的图标</h3><p>${flt === 'changed' ? '草稿与最新版本一致。' : '换个关键词或分组试试。'}</p><button class="btn" data-act="wbReset">清除筛选</button></div>`}
        ${App.comp.batchbar({ count: n, total: list.length, primary: w ? `<button class="btn sm" data-act="wbMove" data-p="${p.id}">${I('folderIn', 14)}移入分组</button><button class="btn sm" data-act="wbBatchBasket" data-p="${p.id}">${I('basket', 14)}<span class="lbl-md">加入</span>图标篮</button><button class="btn sm danger" data-act="wbBatchDel" data-p="${p.id}">${I('trash', 14)}删除</button>` : `<button class="btn sm" data-act="wbBatchBasket" data-p="${p.id}">${I('basket', 14)}加入图标篮</button>`, secondary: `<button class="btn sm ghost" data-act="useBatchExport">${I('download', 14)}<span class="lbl-md">导出 </span>SVG</button><button class="btn sm ghost" data-act="useBatchCopy" data-p="${p.id}">${I('copy', 14)}<span class="lbl-md">复制到</span>项目</button>` })}
        </div>
      </div>
      ${ic ? inspector(p, ic) : ''}
    </div>`;
  }
  function emptyProject(p) {
    const srcs = [['ai', 'sparkle', 'AI 创作', '用一句话描述用途，连续对话改到满意再加入', true], ['svg', 'upload', '导入 SVG', '拖入文件或粘贴代码，统一核对标识与冲突'], ['lib', 'library', '外部图标库', 'Tabler、Lucide 等已同步图库，离线可用'], ['proj', 'projects', '从其他项目复用', '选择已发布版本或草稿，预检后复制']];
    return `<div class="page"><div style="max-width:860px;margin:48px auto;display:grid;gap:24px"><div><p class="eyebrow">第一步</p><h2 style="font-size:28px;margin-top:10px">给「${esc(p.name)}」添加第一批图标</h2><p class="muted" style="margin-top:8px">图标先进入共享草稿，满意后手动发布为不可变的版本 ZIP。</p></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));border-top:1px solid var(--line);border-left:1px solid var(--line)">${srcs.map(([k, icn, t, d, ai]) => `<a class="wave" href="#/wb/${p.id}/studio?src=${k}" style="display:grid;gap:10px;padding:20px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);text-decoration:none"><span style="width:40px;height:40px;display:grid;place-items:center;background:${ai ? 'var(--violet-soft)' : 'var(--bg-subtle)'};color:${ai ? 'var(--violet)' : 'var(--ink)'}">${I(icn, 20)}</span><b>${t}</b><span class="muted" style="font-size:13px">${d}</span></a>`).join('')}</div></div></div>`;
  }

  function inspector(p, ic) {
    const e = wb.edit; const d = e.d; const w = canWrite(p);
    const dirty = isDirty();
    const st = wb.saving ? 'saving' : e.state === 'failed' ? 'failed' : dirty ? 'dirty' : 'saved';
    const stLabel = { saved: ic.change ? '已保存到草稿 · 待发布' : '已保存', dirty: '有未保存修改', saving: '保存中…', failed: '保存失败，修改仍保留' }[st];
    const preview = (s) => glyph(ic.glyph, d.params, s);
    const ro = w ? '' : 'disabled';
    const slider = (k, l, min, max, step, unit) => `<div class="slider-row"><label for="sl-${k}">${l}</label><input type="range" class="range" id="sl-${k}" min="${min}" max="${max}" step="${step}" value="${d.params[k]}" data-input="wbSlide" data-k="${k}" style="--p:${App.pct(d.params[k], min, max)}" ${ro}><output id="out-${k}">${fmtParam(k, d.params[k])}</output></div>`;
    return `<aside class="inspector" aria-label="图标检视：${esc(ic.name)}" style="--sticky-offset:${S().offline ? 236 : 198}px">
      <header class="inspector-head"><div class="title"><b>${esc(ic.name)}</b><span>${esc(ic.slug)}${ic.unicode ? ' · U+' + ic.unicode : ' · 仅 SVG'}</span></div>
        <button class="btn ghost icon sm" data-act="wbStep" data-d="-1" aria-label="上一个" data-tip="上一个 (←)">${I('chevronL')}</button><button class="btn ghost icon sm" data-act="wbStep" data-d="1" aria-label="下一个" data-tip="下一个 (→)">${I('chevronR')}</button><button class="btn ghost icon sm" data-act="wbClose" aria-label="关闭检视" data-tip="关闭">${I('close')}</button></header>
      <div class="inspector-body">
        <div class="ins-sec">
          <div class="stage-box ${ui.dark ? 'dark' : ''}" id="ins-stage"><span class="keyline"></span><span class="keyline sq"></span>${preview().replace('<svg ', '<svg class="g" ')}</div>
          <div id="ins-sizes">${App.comp.sizes(preview, ui.dark)}</div>
          ${w ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><a class="btn ai" href="#/wb/${p.id}/studio?src=ai&adjust=${ic.slug}">${I('sparkle')}AI 调整</a><button class="btn" data-act="wbReplace" data-slug="${ic.slug}">${I('upload')}替换 SVG</button></div>` : ''}
        </div>
        <div class="ins-sec"><h3>基本信息</h3>
          <div class="field"><label for="ed-name">显示名称</label><input class="input" id="ed-name" value="${esc(d.name)}" data-input="wbField" data-k="name" ${ro}></div>
          <div class="field"><label for="ed-slug">英文标识</label><input class="input mono" id="ed-slug" value="${esc(d.slug)}" data-input="wbField" data-k="slug" ${ro} ${d.slug !== ic.slug ? 'aria-describedby="slug-warn"' : ''}>${d.slug !== ic.slug ? `<span class="hint" id="slug-warn" style="color:var(--warn)">${I('warn', 12)} 旧类名 ${esc(p.font.prefix + ic.slug)} 将在下一版失效，发布时需确认。</span>` : '<span class="hint">用于类名与 SVG 文件名，项目内唯一。</span>'}</div>
          <div class="field"><label for="ed-kw">搜索关键词</label><input class="input" id="ed-kw" value="${esc(d.keywords)}" data-input="wbField" data-k="keywords" placeholder="用逗号分隔" ${ro}></div>
          <div class="field"><span class="field-label">分组</span>${App.select({ id: 'ed-group', value: d.group, options: [{ v: '', l: '未分组' }, ...p.groups.map((g) => ({ v: g, l: g }))], act: 'wbGroupPick', disabled: !w })}</div>
        </div>
        <div class="ins-sec"><h3>光学微调<span class="grow"></span>${w ? `<button class="text-btn" data-act="wbResetParams">${I('reset', 13)}恢复默认</button>` : ''}</h3>
          ${slider('scale', '缩放', 0.6, 1.4, 0.01)}${slider('dx', '水平', -3, 3, 0.25)}${slider('dy', '垂直', -3, 3, 0.25)}${slider('rot', '旋转', -180, 180, 1)}
          <p class="hint faint" style="font-size:12px">只影响输出，原始 SVG 始终保留，可随时恢复。</p>
        </div>
        <div class="ins-sec"><h3>输出</h3>
          <div class="seg" role="radiogroup" aria-label="输出模式"><button role="radio" aria-checked="${d.mode === 'font'}" data-act="wbMode" data-m="font" ${ro}>字体 + SVG</button><button role="radio" aria-checked="${d.mode === 'svg'}" data-act="wbMode" data-m="svg" ${ro}>仅独立 SVG</button></div>
          ${ic.multicolor ? `<div class="banner" style="border:1px solid var(--line);border-left:4px solid var(--warn)">${I('warn')}<span class="grow">检测到多色，进入字体前需转为单色。</span><button class="btn xs" data-act="wbMono" data-slug="${ic.slug}" ${ro}>转为单色…</button></div>` : ''}
          <details><summary class="text-btn" style="cursor:pointer">引用代码</summary><div style="display:grid;gap:10px;margin-top:10px">${App.comp.codeBlock('类名', p.font.prefix + ic.slug, '类名')}${ic.unicode ? App.comp.codeBlock('Unicode', '\\' + ic.unicode.toLowerCase(), 'Unicode') : ''}</div></details>
        </div>
        <div class="ins-sec"><dl class="kv"><dt>来源</dt><dd>${esc(ic.source)}</dd><dt>许可</dt><dd>${esc(ic.license)}</dd><dt>最后修改</dt><dd>${esc(ic.updatedBy)} · ${App.ago(ic.updatedAt)}</dd><dt>状态</dt><dd>${ic.change === 'new' ? '<span class="mark new">新增</span>' : ic.change === 'mod' ? '<span class="mark mod">已修改</span>' : '与最新版本一致'}</dd></dl>
          ${w ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="useBasketOne" data-p="${p.id}" data-slug="${ic.slug}">${I('basket', 14)}加入图标篮</button><span class="grow" style="flex:1"></span><button class="btn sm danger" data-act="wbDelOne" data-p="${p.id}" data-slug="${ic.slug}">${I('trash', 14)}从草稿删除</button></div>` : ''}</div>
      </div>
      ${w ? `<footer class="inspector-foot"><span class="state ${st}" id="ins-state" role="status">${stLabel}</span>${st === 'failed' ? `<button class="btn sm" data-act="wbSave">重试保存</button>` : `<button class="btn sm ghost" data-act="wbDiscard" ${dirty ? '' : 'disabled'}>放弃</button><button class="btn sm primary" data-act="wbSave" ${dirty && !wb.saving ? '' : 'disabled'}>${wb.saving ? '<span class="spin"></span>保存中' : '保存'}</button>`}</footer>` : `<footer class="inspector-foot"><span class="state">归档项目只读</span></footer>`}
    </aside>`;
  }
  function fmtParam(k, v) { v = +v; return k === 'scale' ? Math.round(v * 100) + '%' : k === 'rot' ? v + '°' : (v > 0 ? '+' : '') + v.toFixed(2); }

  /* 实时预览：拖动滑块时只局部更新，避免整页重绘 */
  function livePreview() {
    const e = wb.edit; const p = App.proj(e.pid); const ic = iconOf(p, e.slug);
    const st = document.getElementById('ins-stage');
    if (st) { const old = st.querySelector('svg.g'); old.outerHTML = glyph(ic.glyph, e.d.params).replace('<svg ', '<svg class="g" '); }
    const sz = document.getElementById('ins-sizes'); if (sz) sz.innerHTML = App.comp.sizes((s) => glyph(ic.glyph, e.d.params, s), ui.dark);
    const cell = document.querySelector(`.cell [data-focus-key="cell-${e.slug}"]`);
    if (cell) { const g = cell.parentElement.querySelector('.glyph'); if (g) g.innerHTML = glyph(ic.glyph, e.d.params); }
    const stEl = document.getElementById('ins-state');
    if (stEl) { const dirty = isDirty(); stEl.className = 'state ' + (dirty ? 'dirty' : 'saved'); stEl.textContent = dirty ? '有未保存修改' : '已保存'; const foot = stEl.parentElement; foot.querySelectorAll('[data-act="wbSave"],[data-act="wbDiscard"]').forEach((b) => (b.disabled = !dirty)); }
  }
  on('wbSlide', (el) => { const k = el.getAttribute('data-k'); wb.edit.d.params[k] = +el.value; el.style.setProperty('--p', App.pct(+el.value, +el.min, +el.max)); document.getElementById('out-' + k).textContent = fmtParam(k, el.value); livePreview(); });
  on('wbField', (el) => { const k = el.getAttribute('data-k'); wb.edit.d[k] = el.value; if (k === 'slug' || k === 'name') { clearTimeout(wb._t); wb._t = setTimeout(() => App.update(), 350); } else livePreview(); });
  on('wbGroupPick', (el, v) => { wb.edit.d.group = v; App.update(); });
  on('wbMode', (el) => { wb.edit.d.mode = el.getAttribute('data-m'); App.update(); });
  on('wbResetParams', () => { wb.edit.d.params = { scale: 1, dx: 0, dy: 0, rot: 0 }; App.update(); });
  on('wbDiscard', () => { const p = App.proj(wb.edit.pid); beginEdit(p, wb.edit.slug); App.update(); App.toast('已放弃未保存的修改'); });
  on('wbSave', () => {
    const e = wb.edit; const p = App.proj(e.pid);
    if (e.d.slug !== iconOf(p, e.slug).slug && p.icons.some((i) => i.slug === e.d.slug.trim())) { App.toast(`标识「${e.d.slug}」已被占用，请换一个`, { tone: 'danger' }); document.getElementById('ed-slug').focus(); return; }
    wb.saving = true; App.update();
    setTimeout(() => {
      wb.saving = false;
      if (wb.failNext) { wb.failNext = false; e.state = 'failed'; App.update(); App.toast('保存失败：网络连接中断，修改仍保留在面板中', { tone: 'danger', action: { label: '重试', run: () => App.actions.wbSave() } }); return; }
      commitEdit(); App.update();
    }, 600);
  });
  on('wbOpen', (el) => {
    const s = el.getAttribute('data-slug');
    if (ui.selecting) { ui.selected.has(s) ? ui.selected.delete(s) : ui.selected.add(s); App.update(); return; }
    if (wb.edit && wb.edit.slug === s) return;
    guardSwitch(() => { ui.inspect = s; wb.edit = null; App.update(); });
  });
  on('wbClose', () => guardSwitch(() => { ui.inspect = null; wb.edit = null; App.update(); }));
  on('wbStep', (el) => guardSwitch(() => { wb.edit = null; App.stepInspect(+el.getAttribute('data-d')); }));
  on('wbQ', (el) => { ui.query = el.value; App.update(); });
  on('wbFlt', (el) => { ui.filter = el.getAttribute('data-k'); App.update(); });
  on('wbGroup', (el) => { ui.group = el.getAttribute('data-k'); App.update(); });
  on('wbReset', () => { ui.query = ''; ui.filter = 'all'; ui.group = 'all'; App.update(); });
  on('newGroup', () => { wb.newGroup = true; App.update(); setTimeout(() => { const f = document.querySelector('[data-form="newGroup"]'); if (!f) return; f.querySelector('input').focus(); f.addEventListener('submit', (e) => { e.preventDefault(); addGroup(f.querySelector('input').value); }); f.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); wb.newGroup = false; App.update(); } }); }, 0); });
  on('newGroupPrompt', (el) => {
    const pp = App.pop(el, `<form class="pop-body" data-ng><div class="field"><label for="ng2">新建分组</label><input class="input" id="ng2" maxlength="20" placeholder="分组名称"></div><div class="pop-actions"><button type="button" class="btn sm" data-close>取消</button><button class="btn sm primary">添加</button></div></form>`, { w: 280, focus: 'input' });
    pp.el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); pp.close(); addGroup(pp.el.querySelector('input').value); });
  });
  function addGroup(name) {
    const p = App.proj(App.route.parts[1]); name = (name || '').trim();
    if (!name) { wb.newGroup = false; App.update(); return; }
    if (p.groups.includes(name)) { App.toast(`分组「${name}」已存在`, { tone: 'danger' }); return; }
    p.groups.push(name); wb.newGroup = false; ui.group = name; App.save(); App.update(); App.toast(`已新建分组「${name}」`, { tone: 'ok' });
  }
  on('groupMore', (el) => {
    const p = App.proj(App.route.parts[1]); const g = el.getAttribute('data-k');
    App.menu(el, [
      { label: '重命名…', icon: 'edit', run: () => {
        const pp = App.pop(el, `<form class="pop-body"><div class="field"><label for="rg">重命名分组</label><input class="input" id="rg" value="${esc(g)}" maxlength="20"></div><div class="pop-actions"><button type="button" class="btn sm" data-close>取消</button><button class="btn sm primary">保存</button></div></form>`, { w: 280, focus: 'input' });
        pp.el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const v = pp.el.querySelector('input').value.trim(); if (v && v !== g) { p.groups = p.groups.map((x) => (x === g ? v : x)); p.icons.forEach((i) => { if (i.group === g) i.group = v; }); if (ui.group === g) ui.group = v; App.save(); } pp.close(); App.update(); });
      } },
      { label: '删除分组…', icon: 'trash', danger: true, run: () => App.confirmNear(el, { title: `删除分组「${g}」？`, text: `组内 ${p.icons.filter((i) => i.group === g).length} 枚图标将移到「未分组」，图标本身不会删除。`, ok: '删除分组', onOk: () => { p.groups = p.groups.filter((x) => x !== g); p.icons.forEach((i) => { if (i.group === g) i.group = null; }); if (ui.group === g) ui.group = 'all'; App.save(); App.update(); App.toast(`已删除分组「${g}」`); } }) },
    ], { w: 180 });
  });
  function deleteIcons(p, slugs) {
    const removed = p.icons.filter((i) => slugs.includes(i.slug));
    p.icons = p.icons.filter((i) => !slugs.includes(i.slug));
    removed.filter((i) => i.change !== 'new').forEach((i) => p.deleted.push({ slug: i.slug, name: i.name, glyph: i.glyph, by: S().profile.name, at: Date.now() }));
    p.updatedAt = Date.now();
    if (slugs.includes(ui.inspect)) { ui.inspect = null; wb.edit = null; }
    slugs.forEach((s) => ui.selected.delete(s));
    App.save(); App.update();
    App.toast(`已从草稿删除 ${removed.length} 枚`, { action: { label: '撤销', run: () => { p.icons.push(...removed); p.deleted = p.deleted.filter((d) => !slugs.includes(d.slug)); App.save(); App.update(); } } });
  }
  on('wbDelOne', (el) => { const p = App.proj(el.getAttribute('data-p')); const s = el.getAttribute('data-slug'); App.confirmNear(el, { title: `从草稿删除 ${s}？`, text: '只影响当前草稿，已发布版本保留。发布前可撤销。', ok: '删除', onOk: () => deleteIcons(p, [s]) }); });
  on('wbBatchDel', (el) => { const p = App.proj(el.getAttribute('data-p')); const sl = [...ui.selected]; App.confirmNear(el, { title: `删除所选 ${sl.length} 枚？`, text: '只影响当前草稿，已发布版本保留。删除已发布图标会在下一版产生失效引用。', ok: `删除 ${sl.length} 枚`, onOk: () => deleteIcons(p, sl) }); });
  on('wbBatchBasket', (el) => { const p = App.proj(el.getAttribute('data-p')); App.addToBasket(p.id, [...ui.selected], `${p.name} · 草稿`); ui.selected.clear(); ui.selecting = false; App.update(); });
  on('wbMove', (el) => {
    const p = App.proj(el.getAttribute('data-p'));
    App.menu(el, [{ header: true, label: `移动 ${ui.selected.size} 枚到` }, ...p.groups.map((g) => ({ label: g, value: g })), { label: '未分组', value: '__none' }], { place: 'top-start', w: 200, onPick: (g) => { p.icons.forEach((i) => { if (ui.selected.has(i.slug)) { i.group = g === '__none' ? null : g; } }); const n = ui.selected.size; ui.selected.clear(); ui.selecting = false; App.save(); App.update(); App.toast(`已移动 ${n} 枚到「${g === '__none' ? '未分组' : g}」`, { tone: 'ok' }); } });
  });
  on('wbReplace', (el) => App.toast('替换 SVG：选择文件后进入核对（演示中省略）'));
  on('wbMono', (el) => { const p = App.proj(App.route.parts[1]); const ic = iconOf(p, el.getAttribute('data-slug')); App.modal({ title: '转为单色', w: 520, body: `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div class="field"><span class="field-label">原图（多色）</span><div class="stage-box" style="color:#c53030">${App.iconSvg(ic).replace('<svg ', '<svg class="g" ')}</div></div><div class="field"><span class="field-label">单色预览</span><div class="stage-box">${App.iconSvg(ic).replace('<svg ', '<svg class="g" ')}</div></div></div><p class="muted" style="margin-top:12px">原始多色 SVG 会保留，独立 SVG 仍输出多色版本。</p>`, foot: `<span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" data-close data-act="wbMonoOk" data-slug="${ic.slug}">确认转换</button>` }); });
  on('wbMonoOk', (el) => { const p = App.proj(App.route.parts[1]); const ic = iconOf(p, el.getAttribute('data-slug')); ic.multicolor = false; ic.mode = 'font'; ic.unicode = ic.unicode || 'E0' + (40 + p.icons.length).toString(16).toUpperCase(); App.save(); if (wb.edit) wb.edit.d.mode = 'font'; App.update(); App.toast('已转为单色，可进入字体', { tone: 'ok' }); });

  /* ======================= 版本 ======================= */
  function versions(p) {
    if (!p.releases.length) return `<div class="page"><div class="empty" style="margin-top:32px"><div class="art">${I('history', 28)}</div><h3>还没有发布过版本</h3><p>发布会冻结当前草稿，生成字体、CSS、独立 SVG 与 ZIP，之后不可篡改。</p>${canWrite(p) && p.icons.length ? `<button class="btn primary" data-act="openPublish" data-p="${p.id}">发布首个版本</button>` : ''}</div></div>`;
    const v = wb.ver && wb.ver.pid === p.id ? wb.ver.v : p.releases[0].v;
    const r = p.releases.find((x) => x.v === v) || p.releases[0];
    const c = App.changeCounts(p);
    const snap = App.snapshot(p, r.v);
    const isLatest = r === p.releases[0];
    const changedIcons = isLatest ? snap.slice(-r.counts.added - r.counts.modified) : snap.slice(0, r.counts.added + r.counts.modified);
    return `<div class="versions">
      <nav class="timeline" aria-label="版本时间轴" role="listbox">
        ${canWrite(p) && c.total ? `<button class="tl-item" data-act="openPublish" data-p="${p.id}" style="opacity:.9"><span class="node" style="border-style:dashed"></span><span><b style="color:var(--ink-3)">${esc(nextVersion(p))}</b><p>草稿 · ${c.total} 项待发布 → 发布</p></span></button>` : ''}
        ${p.releases.map((x, i) => `<button class="tl-item" role="option" aria-selected="${x === r}" data-act="pickVer" data-v="${esc(x.v)}"><span class="node"></span><span><b>${esc(x.v)}</b> ${i === 0 ? '<span class="tag accent" style="height:18px">最新</span>' : ''}<p>${esc(x.by)} · ${App.fmtDate(x.at)}</p><p class="mono" style="font-size:11px">+${x.counts.added} ~${x.counts.modified} −${x.counts.deleted} · ${x.total} 枚</p></span></button>`).join('')}
      </nav>
      <div class="v-detail">
        <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap"><div style="flex:1;min-width:240px;display:grid;gap:6px"><p class="eyebrow">版本 ${isLatest ? '· 最新' : ''}</p><h2 class="mono" style="font-size:32px">${esc(r.v)}</h2><p class="muted">${esc(r.by)} 发布于 ${App.fmtDate(r.at, true)} · 共 <span class="mono">${r.total}</span> 枚 · 已冻结</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="guide" data-p="${p.id}" data-v="${esc(r.v)}">${I('book')}接入指南</button><button class="btn" data-act="useBatchExport">${I('download')}导出 SVG</button><button class="btn primary" data-act="dlZip" data-p="${p.id}">${I('download')}下载 ZIP</button></div></div>
        <div class="card card-pad" style="display:grid;gap:6px"><span class="field-label">更新说明</span><p>${esc(r.notes || '（未填写）')}</p></div>
        <section><div class="section-head"><h2 style="font-size:16px">变更明细</h2><span class="tag ok">新增 ${r.counts.added}</span><span class="tag amber">修改 ${r.counts.modified}</span><span class="tag danger">删除 ${r.counts.deleted}</span></div>
          <div class="diff-list">${changedIcons.slice(0, 6).map((ic, i) => `<div class="diff-row"><span class="mark ${i < r.counts.added ? 'new' : 'mod'}" style="justify-self:start">${i < r.counts.added ? '新增' : '修改'}</span><span class="gl">${App.iconSvg(ic)}</span><span><b>${esc(ic.name)}</b> <span class="mono faint">${esc(ic.slug)}</span></span><span class="who">${esc(ic.updatedBy)}</span></div>`).join('')}</div></section>
        <section><div class="section-head"><h2 style="font-size:16px">冻结快照</h2><span class="faint mono" style="font-size:12px">${snap.length} 枚</span></div>${App.comp.grid(snap, { cell: 96, label: r.v + ' 快照', openAct: 'verOpen' })}</section>
      </div>
    </div>`;
  }
  on('pickVer', (el) => { wb.ver = { pid: App.route.parts[1], v: el.getAttribute('data-v') }; App.update(); });
  on('verOpen', (el) => App.go(`#/use/${App.route.parts[1]}?icon=${el.getAttribute('data-slug')}`));

  /* ======================= 发布向导 ======================= */
  on('openPublish', (el) => {
    const p = App.proj(el.getAttribute('data-p') || App.route.parts[1]);
    if (!canWrite(p)) return;
    if (isDirty()) { App.toast('检视面板有未保存修改，请先保存或放弃', { tone: 'danger' }); return; }
    const c = App.changeCounts(p);
    const first = !p.releases.length;
    const breaking = [...p.deleted.map((d) => ({ kind: '删除', slug: d.slug, name: d.name, glyph: d.glyph })), ...p.icons.filter((i) => i.renamedFrom).map((i) => ({ kind: '改名', slug: i.renamedFrom, to: i.slug, name: i.name, glyph: i.glyph }))];
    const st = { step: 1, version: nextVersion(p), notes: '', confirm: false, err: '' };
    const changes = [...p.icons.filter((i) => i.change === 'new').map((i) => ({ k: 'new', ic: i })), ...p.icons.filter((i) => i.change === 'mod').map((i) => ({ k: 'mod', ic: i })), ...p.deleted.map((d) => ({ k: 'del', ic: { ...d, params: {}, updatedBy: d.by, updatedAt: d.at } }))];
    const hasChanges = first ? p.icons.length > 0 : c.total > 0;
    const stepper = () => `<ol class="stepper">${['核对变更', '版本信息', '发布'].map((t, i) => `<li ${st.step === i + 1 ? 'aria-current="step"' : ''} class="${st.step > i + 1 ? 'done' : ''}"><b>${st.step > i + 1 ? '✓' : i + 1}</b>${t}</li>`).join('')}</ol>`;
    const body = () => {
      if (st.step === 1) {
        if (!hasChanges) return stepper() + `<div class="empty" style="margin-top:16px;border:0"><div class="art">${I('check', 28)}</div><h3>草稿与 ${esc(p.releases[0].v)} 一致</h3><p>没有可发布的变更。修改草稿后再来发布。</p></div>`;
        const lab = { new: ['新增', 'new'], mod: ['修改', 'mod'], del: ['删除', 'mod'] };
        return stepper() + `<div style="display:grid;gap:16px;margin-top:16px">
          <div class="hint-row" style="font-size:13px"><span class="tag ok">新增 ${first ? p.icons.length : c.n}</span><span class="tag amber">修改 ${c.m}</span><span class="tag danger">删除 ${c.d}</span><span class="faint">${first ? '首次发布包含全部草稿图标' : `相对 ${esc(p.releases[0].v)}，含全体成员已保存的修改`}</span></div>
          <div class="diff-list" style="max-height:280px;overflow:auto">${(first ? p.icons.map((i) => ({ k: 'new', ic: i })) : changes).map(({ k, ic }) => `<div class="diff-row"><span class="mark ${k === 'del' ? '' : lab[k][1]}" style="justify-self:start;${k === 'del' ? 'background:var(--danger-soft);color:var(--danger)' : ''}">${lab[k][0]}</span><span class="gl" style="${k === 'del' ? 'opacity:.4' : ''}">${glyph(ic.glyph, ic.params)}</span><span><b>${esc(ic.name)}</b> <span class="mono faint">${esc(ic.slug)}</span></span><span class="who">${esc(ic.updatedBy || '')} · ${App.ago(ic.updatedAt || Date.now())}</span></div>`).join('')}</div>
          ${breaking.length ? `<div class="card" style="border-color:color-mix(in srgb,var(--danger) 40%,transparent)"><div class="card-pad" style="display:grid;gap:10px"><b style="color:var(--danger);display:flex;gap:8px;align-items:center">${I('warn')}${breaking.length} 个引用将在新版本失效</b><p class="muted" style="font-size:13px">业务系统中仍在使用下列类名时会显示为空白。旧版本 ZIP 不受影响。</p>${breaking.map((b) => `<div style="display:flex;gap:10px;align-items:center;font-size:13px"><span style="width:20px">${glyph(b.glyph, {}, 18)}</span><span class="mono">${esc(p.font.prefix + b.slug)}</span><span class="faint">${b.kind}${b.to ? ' → ' + esc(p.font.prefix + b.to) : ''}</span></div>`).join('')}<label class="check ${st.confirm ? 'on' : ''}"><input type="checkbox" id="pb-confirm" ${st.confirm ? 'checked' : ''}><span class="box">${I('check')}</span>我已核对失效引用，确认继续发布</label></div></div>` : ''}
        </div>`;
      }
      if (st.step === 2) return stepper() + `<div style="display:grid;gap:16px;margin-top:16px">
        <div class="form-grid"><div class="field"><label for="pb-v">版本号 <span class="req">*</span></label><input class="input mono" id="pb-v" value="${esc(st.version)}" ${st.err ? 'aria-invalid="true"' : ''}><span class="${st.err ? 'err' : 'hint'}">${st.err || `已按 ${first ? '首次发布' : esc(p.releases[0].v)} 自动递增，可修改`}</span></div><div class="field"><span class="field-label">发布人</span><input class="input" value="${esc(S().profile.name)}" readonly></div>
        <div class="field full"><label for="pb-notes">更新说明</label><textarea class="textarea" id="pb-notes" rows="4" maxlength="1000" placeholder="例如：补充会员中心图标，统一交易类线宽">${esc(st.notes)}</textarea><span class="hint"><span id="pb-count">${st.notes.length}</span> / 1000 · 变更明细由系统自动记录</span></div></div>
        <div class="card card-pad"><dl class="kv"><dt>图标</dt><dd class="mono">${p.icons.length} 枚（字体 ${p.icons.filter((i) => i.mode === 'font').length} · 仅 SVG ${p.icons.filter((i) => i.mode === 'svg').length}）</dd><dt>字体格式</dt><dd class="mono">${p.font.formats.join(' / ')}</dd><dt>文件名</dt><dd class="mono">${esc(p.font.fileName)}-${esc(st.version)}.zip</dd></dl></div></div>`;
      if (st.step === 3) return stepper() + `<div id="pb-run" style="display:grid;gap:12px;margin-top:20px">${['冻结草稿快照', '编译字体 ' + p.font.formats.join(' / '), '生成 CSS、独立 SVG 与 demo.html', '打包 ZIP 与许可清单'].map((t, i) => `<div class="pb-s" data-i="${i}" style="display:flex;gap:10px;align-items:center;color:var(--ink-3)"><span class="pb-ic" style="width:18px;height:18px;display:grid;place-items:center">${I('minus', 14)}</span>${t}</div>`).join('')}</div>`;
      return '';
    };
    const foot = () => {
      if (st.step === 1) return `<span class="faint" style="font-size:12px">发布后版本不可修改，旧版本仍可下载</span><span class="grow"></span><button class="btn" data-close>取消</button><button class="btn primary" data-pb="next" ${!hasChanges || (breaking.length && !st.confirm) ? 'disabled' : ''}>下一步</button>`;
      if (st.step === 2) return `<button class="btn" data-pb="back">上一步</button><span class="grow"></span><button class="btn primary" data-pb="go">${I('upload')}发布 ${esc(st.version)}</button>`;
      return `<span class="grow"></span><button class="btn" disabled><span class="spin"></span>发布中…</button>`;
    };
    const m = App.modal({ title: `发布新版本`, sub: p.name, w: 720, body: body(), foot: foot() });
    const redraw = () => { m.el.querySelector('.modal-body').innerHTML = body(); m.el.querySelector('.modal-foot').innerHTML = foot(); bind(); };
    function bind() {
      const cf = m.el.querySelector('#pb-confirm'); if (cf) cf.addEventListener('change', () => { st.confirm = cf.checked; redraw(); });
      const v = m.el.querySelector('#pb-v'); if (v) v.addEventListener('input', () => { st.version = v.value.trim(); });
      const n = m.el.querySelector('#pb-notes'); if (n) n.addEventListener('input', () => { st.notes = n.value; m.el.querySelector('#pb-count').textContent = n.value.length; });
    }
    bind();
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pb]'); if (!b) return;
      const k = b.getAttribute('data-pb');
      if (k === 'next') { st.step = 2; redraw(); m.el.querySelector('#pb-v').focus(); }
      if (k === 'back') { st.step = 1; redraw(); }
      if (k === 'go') {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(st.version)) { st.err = '版本号只能包含字母、数字、点、下划线和连字符。'; redraw(); m.el.querySelector('#pb-v').focus(); return; }
        if (p.releases.some((r) => r.v === st.version)) { st.err = `版本号 ${st.version} 已被使用，请换一个。`; redraw(); m.el.querySelector('#pb-v').focus(); return; }
        st.err = ''; st.step = 3; redraw();
        const steps = m.el.querySelectorAll('.pb-s');
        steps.forEach((s, i) => {
          setTimeout(() => { s.style.color = 'var(--ink)'; s.querySelector('.pb-ic').innerHTML = '<span class="spin" style="width:14px;height:14px;border-width:2px;border-color:var(--accent);border-right-color:transparent;display:block"></span>'; }, i * 520);
          setTimeout(() => { s.querySelector('.pb-ic').innerHTML = `<span style="color:var(--mint)">${I('check', 16)}</span>`; }, i * 520 + 480);
        });
        setTimeout(() => {
          const rel = { v: st.version, at: Date.now(), by: S().profile.name, notes: st.notes, counts: { added: first ? p.icons.length : c.n, modified: c.m, deleted: c.d }, total: p.icons.length };
          p.releases.unshift(rel); p.icons.forEach((i) => { i.change = null; delete i.renamedFrom; }); p.deleted = []; p.updatedAt = Date.now(); App.save();
          m.el.querySelector('.modal-body').innerHTML = `<div style="display:grid;gap:16px;justify-items:center;text-align:center;padding:24px 0"><span style="width:56px;height:56px;display:grid;place-items:center;background:var(--mint-soft);color:var(--mint)">${I('check', 28)}</span><h3 style="font-size:22px">已发布 <span class="mono">${esc(rel.v)}</span></h3><p class="muted">${rel.total} 枚图标已冻结。首页与已发布库已更新，MCP 可检索到新版本。</p><div class="card card-pad" style="width:100%;text-align:left">${App.comp.codeBlock('样式引用', `<link rel="stylesheet" href="./${p.font.fileName}.css">`, '样式引用')}</div></div>`;
          m.el.querySelector('.modal-foot').innerHTML = `<button class="btn" data-close data-act="goVersions" data-p="${p.id}">查看版本</button><span class="grow"></span><button class="btn" data-close data-act="goUse" data-p="${p.id}">打开已发布库</button><button class="btn primary" data-act="dlZip" data-p="${p.id}">${I('download')}下载 ZIP</button>`;
          App.update();
        }, steps.length * 520 + 300);
      }
    });
  });
  on('goVersions', (el) => App.go(`#/wb/${el.getAttribute('data-p')}/versions`));
  on('goUse', (el) => App.go(`#/use/${el.getAttribute('data-p')}`));

  /* ======================= 设置 ======================= */
  function settingsDirty(p) { const d = wb.settingsDraft; if (!d || d.pid !== p.id) return false; return JSON.stringify(d.v) !== JSON.stringify(snapshotSettings(p)); }
  function snapshotSettings(p) { return { name: p.name, desc: p.desc, font: { ...p.font, formats: p.font.formats.slice() } }; }
  function settings(p) {
    if (!wb.settingsDraft || wb.settingsDraft.pid !== p.id) wb.settingsDraft = { pid: p.id, v: snapshotSettings(p) };
    const d = wb.settingsDraft.v; const w = canWrite(p); const ro = w ? '' : 'disabled';
    const tab = wb.settingsTab;
    const items = [['basic', '基础信息', 'info'], ['font', '字体配置', 'tag'], ['backup', '备份与归档', 'archive'], ...(S().role === 'admin' ? [['danger', '危险操作', 'warn']] : [])];
    const dirty = settingsDirty(p);
    let content = '';
    if (tab === 'basic') content = `<section style="display:grid;gap:18px"><h2 style="font-size:20px">基础信息</h2><div class="form-grid"><div class="field"><label for="st-name">项目名称</label><input class="input" id="st-name" value="${esc(d.name)}" data-input="stField" data-k="name" ${ro}></div><div class="field"><span class="field-label">英文标识</span><input class="input mono" value="${esc(p.slug)}" readonly><span class="hint">创建后不可修改</span></div><div class="field full"><label for="st-desc">简介</label><textarea class="textarea" id="st-desc" rows="3" data-input="stField" data-k="desc" ${ro}>${esc(d.desc)}</textarea></div></div><dl class="kv" style="max-width:420px"><dt>创建者</dt><dd>${esc(p.creator)}</dd><dt>图标</dt><dd class="mono">${p.icons.length}</dd><dt>已分配 Unicode</dt><dd class="mono">E001–E0${(p.icons.length + 2).toString(16).toUpperCase().padStart(2, '0')}（永不释放）</dd></dl></section>`;
    if (tab === 'font') {
      const f = d.font;
      const css = `@font-face {\n  font-family: "${f.family}";\n  src: ${f.formats.map((x) => `url("${f.fontDir}${f.fileName}.${x}") format("${x === 'ttf' ? 'truetype' : x}")`).join(',\n       ')};\n}\n.${f.baseClass} {\n  font-family: "${f.family}" !important;\n  font-style: normal;\n  -webkit-font-smoothing: antialiased;\n}\n.${f.prefix}${p.icons[0] ? p.icons[0].slug : 'home'}::before { content: "\\${p.icons[0] && p.icons[0].unicode ? p.icons[0].unicode.toLowerCase() : 'e001'}"; }`;
      content = `<section style="display:grid;gap:18px"><h2 style="font-size:20px">字体配置</h2><p class="muted">修改后在下一次发布生效；已发布版本不受影响。</p><div class="form-grid">${[['family', 'Font Family'], ['baseClass', '基础类名'], ['prefix', '类名前缀'], ['fileName', '文件名'], ['fontDir', '字体目录']].map(([k, l]) => `<div class="field"><label for="ft-${k}">${l}</label><input class="input mono" id="ft-${k}" value="${esc(f[k])}" data-input="stFont" data-k="${k}" ${ro}></div>`).join('')}<div class="field"><span class="field-label">编译格式</span><div style="display:flex;gap:14px;height:36px;align-items:center">${['woff2', 'woff', 'ttf'].map((x) => `<label class="check ${f.formats.includes(x) ? 'on' : ''}"><input type="checkbox" data-change="stFmt" data-k="${x}" ${f.formats.includes(x) ? 'checked' : ''} ${ro}><span class="box">${I('check')}</span><span class="mono">${x}</span></label>`).join('')}</div></div></div>
        <div class="field"><span class="field-label">生成 CSS 预览</span><pre class="code" id="css-pre">${esc(css)}</pre></div></section>`;
    }
    if (tab === 'backup') content = `<section style="display:grid;gap:18px"><h2 style="font-size:20px">备份与归档</h2>
      <div class="card card-pad" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px"><b>导出项目备份</b><p class="muted" style="font-size:13px">包含草稿、全部历史版本、分组与 Unicode 分配记录，可在其他部署导入。</p></div><button class="btn" data-act="stExport" ${canArchive(p) ? '' : 'disabled data-tip="仅创建者或管理员可导出"'}>${I('download')}导出 .rinova-project.zip</button></div>
      <div class="card card-pad" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px"><b>${p.status === 'archived' ? '解除归档' : '归档项目'}</b><p class="muted" style="font-size:13px">${p.status === 'archived' ? '恢复后成员可以继续编辑与发布。' : '归档后项目只读，成员仍可浏览与下载历史版本。'}</p></div><button class="btn" data-act="stArchive" ${canArchive(p) ? '' : 'disabled data-tip="仅创建者或管理员可操作"'}>${I('archive')}${p.status === 'archived' ? '解除归档' : '归档项目'}</button></div></section>`;
    if (tab === 'danger') content = `<section style="display:grid;gap:18px"><h2 style="font-size:20px">危险操作</h2><div class="danger-zone"><div class="dz-row"><div class="grow"><b>永久删除项目</b><p class="muted" style="font-size:13px">删除草稿、全部历史版本与 ZIP，不可撤销。只能删除已归档的项目。</p></div><button class="btn danger" data-act="stDelete" ${p.status === 'archived' ? '' : 'disabled data-tip="请先归档项目"'}>${I('trash')}永久删除…</button></div></div></section>`;
    return `<div class="settings"><nav class="rail" aria-label="设置分类" style="position:sticky;top:0"><div class="rail-title">项目设置</div>${items.map(([k, l, ic]) => `<button class="rail-item" aria-selected="${tab === k}" data-act="stTab" data-k="${k}">${I(ic)}${l}</button>`).join('')}</nav>
      <div class="settings-body">${content}${(tab === 'basic' || tab === 'font') && w ? `<div class="save-bar" ${dirty ? '' : 'hidden'}><span class="grow">${I('warn', 14)} 有未保存修改</span><button class="btn" data-act="stRevert">还原</button><button class="btn primary" data-act="stSave">保存设置</button></div>` : ''}</div></div>`;
  }
  on('stTab', (el) => { wb.settingsTab = el.getAttribute('data-k'); App.update(); });
  on('stField', (el) => { wb.settingsDraft.v[el.getAttribute('data-k')] = el.value; refreshSaveBar(); });
  on('stFont', (el) => { wb.settingsDraft.v.font[el.getAttribute('data-k')] = el.value; clearTimeout(wb._ft); wb._ft = setTimeout(() => App.update(), 250); refreshSaveBar(); });
  on('stFmt', (el) => { const f = wb.settingsDraft.v.font; const k = el.getAttribute('data-k'); f.formats = el.checked ? [...new Set([...f.formats, k])] : f.formats.filter((x) => x !== k); if (!f.formats.length) { f.formats = [k]; App.toast('至少保留一种字体格式', { tone: 'danger' }); } App.update(); });
  function refreshSaveBar() { const p = App.proj(App.route.parts[1]); const bar = document.querySelector('.save-bar'); if (bar) bar.hidden = !settingsDirty(p); }
  on('stRevert', () => { wb.settingsDraft = null; App.update(); });
  on('stSave', () => { const p = App.proj(App.route.parts[1]); const d = wb.settingsDraft.v; p.name = d.name.trim() || p.name; p.desc = d.desc; p.font = { ...d.font }; p.updatedAt = Date.now(); wb.settingsDraft = null; App.save(); App.update(); App.toast('设置已保存，字体配置将在下一次发布生效', { tone: 'ok' }); });
  on('stExport', () => App.toast('已导出项目备份（演示）', { tone: 'ok' }));
  on('stArchive', (el) => { const p = App.proj(App.route.parts[1]); if (p.status === 'archived') { p.status = 'active'; App.save(); App.update(); App.toast('已解除归档', { tone: 'ok' }); return; } App.confirmNear(el, { title: `归档「${p.name}」？`, text: '归档后只读，可随时解除。', ok: '归档', danger: false, onOk: () => { p.status = 'archived'; App.save(); App.update(); App.toast(`已归档「${p.name}」`); } }); });
  on('stDelete', () => { const p = App.proj(App.route.parts[1]); App.deleteProject(p, () => App.go('#/projects')); });

  /* 演示：Shift+F 让下一次保存失败，用于查看保存失败态 */
  document.addEventListener('keydown', (e) => { if (e.key === 'F' && e.shiftKey && !e.target.closest('input,textarea')) { wb.failNext = true; App.toast('演示：下一次保存将模拟失败'); } });
})();
