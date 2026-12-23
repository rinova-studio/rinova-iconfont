/* AI 创作工作区：持久化创作记录 · 单一时间线连续对话 · 目标化修改 · 版本树 · 悬置稿 · 待加入托盘 · AI 调整。 */
(function () {
  const { I, esc, glyph, on } = App;
  const S = () => App.state;
  const GL = window.RI_GLYPHS;
  const ai = { cur: {}, streams: {}, compare: null, region: null, regionMode: false, dark: false, count: 1, drafts: {}, ref: {}, histQ: '', mTab: 'chat', histOpen: false, mHist: false, undo: {}, adding: false, trayEdit: {} };
  const VARIANTS = [
    { key: 'line', name: '线性', p: { sw: 1.8 } },
    { key: 'bold', name: '粗线圆角', p: { sw: 2.3 } },
    { key: 'fill', name: '实心', p: { sw: 1.6, fill: true } },
    { key: 'sharp', name: '直角', p: { sw: 1.8, join: 'miter' } },
  ];
  const EFFORT = [{ v: 'default', l: '推理 · 默认' }, { v: 'off', l: '推理 · 关闭' }, { v: 'low', l: '推理 · 低' }, { v: 'medium', l: '推理 · 中' }, { v: 'high', l: '推理 · 高' }];
  const EFFORT_L = { default: '默认', off: '关闭', low: '低', medium: '中', high: '高' };

  /* ---------- 数据工具 ---------- */
  function models() { return S().ai.providers.flatMap((p) => p.models.map((m) => ({ ...m, provider: p.name }))).filter((m) => m.enabled); }
  function modelName(id) { const m = models().find((x) => x.id === id); return m ? m.name : '默认模型'; }
  function sessionsOf(pid) { return S().sessions.filter((s) => s.projectId === pid).sort((a, b) => b.updatedAt - a.updatedAt); }
  function cur(pid) { return S().sessions.find((s) => s.id === ai.cur[pid]); }
  function ver(c, vid) { return c.versions.find((v) => v.id === (vid || c.current)); }
  function cands(se) { return Object.values(se.candidates); }
  function newSession(pid, kind = 'create', extra = {}) {
    const def = models().find((m) => m.isDefault) || models()[0];
    const se = { id: App.uid('s'), projectId: pid, kind, title: '新的创作', createdAt: Date.now(), updatedAt: Date.now(), model: def ? def.id : null, effort: 'default', focus: null, target: null, tray: [], candidates: {}, turns: [], ...extra };
    return se;
  }
  function touch(se) { se.updatedAt = Date.now(); App.save(); }
  const SYN = [[/徽章|盾|会员等级|安全/, 'shield'], [/购物袋|手提袋|袋/, 'bag'], [/货车|物流|配送|快递/, 'truck'], [/铃|提醒|通知/, 'bell'], [/购物车|推车/, 'cart'], [/星|收藏|评分/, 'star'], [/票|券/, 'ticket'], [/礼/, 'gift'], [/钱包|余额/, 'wallet'], [/消息|聊天|对话/, 'chat'], [/门店|店铺|商店/, 'store']];
  function matchGlyph(text) {
    for (const [re, slug] of SYN) if (re.test(text)) return GL.bySlug[slug];
    let best = null, score = 0;
    GL.list.forEach((g) => { let s = 0; if (text.includes(g.name)) s += 3 + g.name.length; g.kw.forEach((k) => { if (k && text.includes(k)) s += 2; }); if (text.toLowerCase().includes(g.slug)) s += 2; if (s > score) { score = s; best = g; } });
    if (best) return best;
    let h = 0; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const pool = ['star', 'bolt', 'leaf', 'shield', 'gift', 'box', 'layers', 'flag'];
    return GL.bySlug[pool[h % pool.length]];
  }
  function promptMods(text) {
    const m = {};
    if (/实心|填充|剪影/.test(text)) m.fill = true;
    if (/粗/.test(text)) m.swAdd = 0.5;
    if (/细/.test(text)) m.swAdd = -0.4;
    if (/直角|方角|锐利/.test(text)) m.join = 'miter';
    return m;
  }
  function reviseOps(text, p0) {
    const p = { ...p0 }; const notes = [];
    const swap = text.match(/(?:换成|改成|变成)([\u4e00-\u9fa5]{1,4})/);
    let glyphSwap = null;
    if (swap) { const g = GL.list.find((x) => swap[1].includes(x.name) || x.name.includes(swap[1])); if (g) { glyphSwap = g.slug; notes.push(`主体换成「${g.name}」轮廓`); } }
    if (/加粗|更粗|粗一点|线条粗/.test(text)) { p.sw = Math.min(3, +(p.sw || 1.8) + 0.4).toFixed(1) * 1; notes.push(`线宽加到 ${p.sw}`); }
    if (/变细|更细|细一点|纤细/.test(text)) { p.sw = Math.max(1.2, +(p.sw || 1.8) - 0.3).toFixed(1) * 1; notes.push(`线宽减到 ${p.sw}`); }
    if (/实心|填充|剪影/.test(text) && !/去掉实心|不要实心/.test(text)) { p.fill = true; notes.push('改为实心剪影'); }
    if (/线性|镂空|描边|去掉实心|不要实心/.test(text)) { p.fill = false; notes.push('改回线性描边'); }
    if (/直角|方角|锐利|硬朗/.test(text)) { p.join = 'miter'; notes.push('转角改为直角'); }
    if (/圆角|圆润|圆滑|柔和/.test(text)) { p.join = 'round'; notes.push('转角改为圆角'); }
    if (/缩小|留白|边距|小一点/.test(text)) { p.scale = +((p.scale || 1) * 0.92).toFixed(3); notes.push(`整体缩放至 ${Math.round(p.scale * 100)}%`); }
    if (/放大|撑满|大一点/.test(text)) { p.scale = +((p.scale || 1) * 1.08).toFixed(3); notes.push(`整体放大至 ${Math.round(p.scale * 100)}%`); }
    if (/旋转|倾斜|斜/.test(text)) { p.rot = (p.rot || 0) + (/左|逆/.test(text) ? -15 : 15); notes.push(`旋转 ${p.rot}°`); }
    if (/镜像|翻转|左右/.test(text)) { p.flip = !p.flip; notes.push('水平镜像'); }
    if (/去掉圆点|移除圆点|去掉角标|不要圆点/.test(text)) { p.badge = false; notes.push('移除右上角圆点'); }
    else if (/圆点|角标|红点|提醒|新消息|徽标/.test(text)) { p.badge = true; p.plus = false; notes.push('右上角加入实心圆点（直径 5 格）'); }
    if (/加号|新增|添加/.test(text)) { p.plus = true; p.badge = false; notes.push('右上角加入加号'); }
    if (/星光|闪光|智能|AI/.test(text)) { p.spark = true; notes.push('右上角加入星芒点缀'); }
    if (!notes.length && !glyphSwap) { p.sw = +((p.sw || 1.8) + 0.1).toFixed(1); p.scale = +((p.scale || 1) * 0.98).toFixed(3); notes.push('按描述微调比例与线宽，保持整体结构'); }
    return { p, notes, glyphSwap };
  }

  /* ---------- 生成（模拟流式） ---------- */
  function streamText(se, turn, full, done) {
    const key = turn.id;
    let i = 0;
    const tick = () => {
      if (turn.status !== 'streaming') return;
      i = Math.min(full.length, i + 3);
      turn.concept = full.slice(0, i);
      paintTurn(se, turn);
      if (i < full.length) ai.streams[key] = setTimeout(tick, 32); else done();
    };
    tick();
  }
  function startBatch(se, text, count) {
    const p = App.proj(se.projectId);
    const ref = ai.ref[se.id];
    const g = matchGlyph(text + (ref ? '' : ''));
    const mods = promptMods(text);
    if (!se.turns.length) se.title = text.replace(/\s+/g, ' ').slice(0, 16) + (text.length > 16 ? '…' : '');
    se.turns.push({ id: App.uid('t'), role: 'user', text, count, ref: ref || null, at: Date.now() });
    const turn = { id: App.uid('t'), role: 'ai', kind: 'batch', concept: '', results: [], status: 'streaming', at: Date.now(), model: modelName(se.model), effort: EFFORT_L[se.effort], expected: count };
    se.turns.push(turn);
    delete ai.ref[se.id];
    touch(se); refresh(se); scrollThread();
    const fail = S().simulateFail;
    const concept = `以「${g.name}」为核心轮廓${ref ? `，线宽与端点对齐参考图标「${(p.icons.find((i) => i.slug === ref) || {}).name || ref}」` : '，沿用项目 1.8px 线宽与圆头端点'}；主体落在 20×20 安全区内，保证 16px 下仍可辨识。${count > 1 ? `分别探索${VARIANTS.slice(0, count).map((v) => v.name).join('、')} ${count} 个方向。` : '先给出一个最稳妥的方向。'}`;
    streamText(se, turn, fail ? concept.slice(0, 28) : concept, () => {
      if (fail) { S().simulateFail = false; turn.status = 'error'; turn.error = '上游服务 30 秒无响应，本轮已中止。描述已保留，可直接重试。'; touch(se); refresh(se); App.shell.renderDemo(); return; }
      let k = 0;
      const next = () => {
        if (turn.status !== 'streaming') return;
        if (k >= count) { turn.status = 'done'; touch(se); refresh(se); return; }
        const v = VARIANTS[k];
        const label = String.fromCharCode(65 + cands(se).length);
        const cid = App.uid('c');
        const vp = { ...v.p, ...(mods.fill ? { fill: true } : {}), ...(mods.join ? { join: mods.join } : {}) };
        if (mods.swAdd) vp.sw = +(vp.sw + mods.swAdd).toFixed(1);
        se.candidates[cid] = { id: cid, label, name: `${g.name} · ${v.name}`, slug: `${g.slug}-${v.key}`, glyph: g.slug, status: 'none', current: cid + 'v1', versions: [{ id: cid + 'v1', n: 1, parent: null, p: vp, prompt: text, summary: `${v.name}方向：${v.key === 'fill' ? '实心剪影，适合选中态' : v.key === 'bold' ? '线宽 2.3，转角圆润' : v.key === 'sharp' ? '直角转折，更硬朗' : '标准线性，与项目现有图标一致'}。`, by: 'ai', at: Date.now() }] };
        turn.results.push(cid);
        if (!se.focus || k === 0) se.focus = cid;
        k++; touch(se); refresh(se);
        ai.streams[turn.id] = setTimeout(next, 650);
      };
      ai.streams[turn.id] = setTimeout(next, 450);
    });
  }
  function startRevise(se, text, target, region) {
    const c = se.candidates[target.cid];
    const base = ver(c, target.vid);
    se.turns.push({ id: App.uid('t'), role: 'user', text, target: { ...target }, region: region ? { ...region } : null, at: Date.now() });
    const turn = { id: App.uid('t'), role: 'ai', kind: 'revise', cid: c.id, from: base.id, vid: null, text: '', concept: '', status: 'streaming', at: Date.now(), model: modelName(se.model), effort: EFFORT_L[se.effort] };
    se.turns.push(turn);
    ai.region = null; ai.regionMode = false;
    touch(se); refresh(se); scrollThread();
    const fail = S().simulateFail;
    const { p, notes, glyphSwap } = reviseOps(text, base.p);
    const lead = `基于方案 ${c.label} · V${base.n}${region ? `，只改动选区 (${region.x},${region.y}) ${region.w}×${region.h} 内的路径` : ''}：`;
    streamText(se, turn, fail ? lead.slice(0, 14) : lead + notes.join('；') + '。', () => {
      if (fail) { S().simulateFail = false; turn.status = 'error'; turn.error = '生成的 SVG 未通过单色几何校验（出现了渐变填充）。原图已保留，可重试。'; touch(se); refresh(se); App.shell.renderDemo(); return; }
      ai.streams[turn.id] = setTimeout(() => {
        if (turn.status !== 'streaming') return;
        const n = Math.max(...c.versions.map((v) => v.n)) + 1;
        const vid = c.id + 'v' + n + App.uid('');
        if (glyphSwap) c.glyph = glyphSwap;
        c.versions.push({ id: vid, n, parent: base.id, p, prompt: text, summary: notes.join('；') + '。', by: 'ai', at: Date.now(), region: region || null, glyph: glyphSwap || base.glyph || c.glyph });
        c.current = vid; se.focus = c.id; se.target = { cid: c.id, vid };
        turn.vid = vid; turn.text = notes.join('；') + '。'; turn.status = 'done';
        touch(se); refresh(se); scrollThread();
      }, 700);
    });
  }
  function stop(se) {
    const t = [...se.turns].reverse().find((x) => x.role === 'ai' && x.status === 'streaming');
    if (!t) return;
    clearTimeout(ai.streams[t.id]);
    t.status = 'stopped';
    touch(se); refresh(se);
    App.toast(t.kind === 'batch' ? `已停止，保留 ${t.results.length} 枚可用方案` : '已停止修改，原版本保留', { tone: 'ai' });
  }
  function isStreaming(se) { return se && se.turns.some((t) => t.role === 'ai' && t.status === 'streaming'); }
  function glyphOf(c, v) { return (v && v.glyph) || c.glyph; }
  function cSvg(c, vid, size) { const v = ver(c, vid); return glyph(glyphOf(c, v), v.p, size); }

  /* ---------- 局部重绘：流式期间只更新对应回合 ---------- */
  function paintTurn(se, turn) {
    const el = document.querySelector(`[data-turn="${turn.id}"] .concept-text`);
    if (el) el.textContent = turn.concept; else if (onPage(se)) App.update();
  }
  function onPage(se) { return !!document.querySelector(`.aiws[data-sid="${se.id}"]`); }
  function refresh(se) { if (onPage(se)) App.update(); else if (document.querySelector('.aiws')) App.update(); }
  function scrollThread() { setTimeout(() => { const t = document.querySelector('.ai-thread'); if (t) t.scrollTop = t.scrollHeight; }, 30); }

  /* ======================= 渲染 ======================= */
  App.ai = {
    render(p, route) {
      const s = S();
      // 打开指定会话 / 新建 / AI 调整
      if (route.query.s && s.sessions.some((x) => x.id === route.query.s)) ai.cur[p.id] = route.query.s;
      if (route.query.adjust) {
        const ic = p.icons.find((i) => i.slug === route.query.adjust);
        if (ic) {
          let se = s.sessions.find((x) => x.kind === 'adjust' && x.projectId === p.id && x.adjust === ic.slug && !x.closed);
          if (!se) {
            se = newSession(p.id, 'adjust', { adjust: ic.slug, title: `调整 · ${ic.name}` });
            const cid = App.uid('c');
            se.candidates[cid] = { id: cid, label: '原', name: ic.name, slug: ic.slug, glyph: ic.glyph, status: 'none', current: cid + 'v1', versions: [{ id: cid + 'v1', n: 1, parent: null, p: { sw: 1.8, ...ic.params }, prompt: '', summary: '草稿中的当前图形', by: 'draft', at: Date.now() }] };
            se.focus = cid; se.target = { cid, vid: cid + 'v1' };
            se.turns.push({ id: App.uid('t'), role: 'event', text: `从草稿载入「${ic.name}」（${ic.slug}）。修改只在本会话中进行，保存后才写入草稿。`, at: Date.now() });
            s.sessions.push(se); App.save();
          }
          ai.cur[p.id] = se.id;
        }
      }
      if (route.query.new && !ai._newHandled) { ai._newHandled = true; const empty = sessionsOf(p.id).find((x) => !x.turns.length); if (!empty) { const se = newSession(p.id); s.sessions.push(se); ai.cur[p.id] = se.id; } else ai.cur[p.id] = empty.id; }
      if (!cur(p.id)) { const list = sessionsOf(p.id); if (list.length) ai.cur[p.id] = list[0].id; else { const se = newSession(p.id); s.sessions.push(se); ai.cur[p.id] = se.id; } }
      const se = cur(p.id);
      if (se.focus && !se.candidates[se.focus]) se.focus = null;
      const mtab = ai.mTab;
      return `<div class="aiws ${ai.histOpen ? 'hist-open' : ''} ${ai.mHist ? 'm-hist' : ''} m-${mtab}" data-sid="${se.id}">
        ${historyPanel(p, se)}
        <div class="ai-mobile-tabs" role="tablist" aria-label="创作视图">
          <button role="tab" aria-selected="${mtab === 'chat'}" data-act="aiM" data-k="chat">${I('list', 15)}对话</button>
          <button role="tab" aria-selected="${mtab === 'canvas'}" data-act="aiM" data-k="canvas">${I('grid', 15)}画布${se.focus ? '' : ''}</button>
          <button role="tab" aria-selected="${mtab === 'tray'}" data-act="aiM" data-k="tray">${se.kind === 'adjust' ? '保存' : `待加入 <span class="mono">${se.tray.length}</span>`}</button>
          <button data-act="aiMHist" aria-label="创作记录" style="flex:0 0 52px">${I('history', 18)}</button>
        </div>
        ${chat(p, se)}
        ${canvas(p, se)}
      </div>`;
    },
    mount(p) {
      const ta = document.getElementById('ai-input');
      if (ta) {
        ta.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault();
          if (e.isComposing || e.keyCode === 229) return;
          if (!e.repeat) App.actions.aiSend();
        });
        autosize(ta);
      }
      const th = document.querySelector('.ai-thread');
      if (th && ai._scrollBottom !== false) { th.scrollTop = th.scrollHeight; }
      ai._scrollBottom = false;
      bindBoard(p);
    },
  };
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; }

  /* ----- 创作记录 ----- */
  function historyPanel(p, se) {
    const q = ai.histQ.trim();
    const list = sessionsOf(p.id).filter((x) => x.turns.length || x.id === se.id).filter((x) => !q || x.title.includes(q) || x.turns.some((t) => (t.text || '').includes(q)));
    const day = 864e5; const now = Date.now();
    const groups = [['今天', (x) => now - x.updatedAt < day], ['近 7 天', (x) => now - x.updatedAt >= day && now - x.updatedAt < 7 * day], ['更早', (x) => now - x.updatedAt >= 7 * day]];
    const item = (x) => {
      const cs = cands(x);
      const hold = cs.filter((c) => c.status === 'shelved').length, added = cs.filter((c) => c.status === 'added').length;
      return `<button class="sess" aria-current="${x.id === se.id}" data-act="aiOpen" data-s="${x.id}">${isStreaming(x) ? '<span class="live" aria-label="生成中"></span>' : ''}<span class="t">${x.kind === 'adjust' ? '<span class="tag ai" style="height:16px;font-size:10px;margin-right:4px">调整</span>' : ''}${esc(x.title)}</span>${cs.length ? `<span class="th">${cs.slice(0, 6).map((c) => `<span>${cSvg(c)}</span>`).join('')}</span>` : ''}<span class="m"><span>${x.turns.filter((t) => t.role === 'user').length} 轮</span>${added ? `<span class="done">已加入 ${added}</span>` : ''}${hold ? `<span class="hold">悬置 ${hold}</span>` : ''}<span>${App.ago(x.updatedAt)}</span></span></button>`;
    };
    return `<aside class="ai-hist" aria-label="创作记录">
      <div class="ai-hist-head"><button class="btn ghost icon sm" data-act="aiHistToggle" aria-label="${ai.histOpen ? '收起创作记录' : '展开创作记录'}" data-tip="创作记录">${I('sidebar')}</button><b>创作记录</b><button class="btn sm ai-line" data-act="aiNew" aria-label="新建创作" data-tip="新建创作">${I('plus', 14)}<span class="new-label">新建</span></button>${ai.mHist ? `<button class="btn ghost icon sm" data-act="aiMHist" aria-label="关闭">${I('close')}</button>` : ''}</div>
      <div class="ai-hist-search"><div class="input-wrap">${I('search')}<input class="input sm" id="ai-hq" placeholder="搜索记录与描述" value="${esc(ai.histQ)}" data-input="aiHQ" aria-label="搜索创作记录"></div></div>
      <div class="ai-hist-list">${groups.map(([l, f]) => { const g = list.filter(f); return g.length ? `<div class="ai-hist-group">${l}</div>${g.map(item).join('')}` : ''; }).join('') || `<p class="faint" style="padding:16px;font-size:12px">没有匹配的记录。</p>`}
        <p class="faint" style="padding:16px 14px;font-size:11px;line-height:1.6">记录仅你可见，按项目保存；离开或刷新后可继续。删除记录不影响已加入草稿的图标。</p></div>
    </aside>`;
  }

  /* ----- 对话 ----- */
  function chat(p, se) {
    const s = S();
    const busy = isStreaming(se);
    const target = se.target && se.candidates[se.target.cid] ? se.target : null;
    const tc = target && se.candidates[target.cid];
    const tv = tc && ver(tc, target.vid);
    const turns = se.turns.map((t) => turnHtml(p, se, t)).join('');
    const welcome = !se.turns.length ? `<div class="ai-welcome"><span class="tag ai" style="justify-self:start">${I('sparkle', 12)}AI 创作 · ${esc(p.name)}</span><h2>想要一枚什么样的图标？</h2><p class="muted">描述用途、轮廓和想保留的细节。生成后可以对任意方案连续修改、悬置备选、回看每一步，满意再加入草稿。</p>
      <div class="starters">${[['交易入口的购物袋', '线性风格，和现有购物车同样的线宽'], ['会员等级徽章', '盾形轮廓，内部一颗星，适合 16px'], ['物流配送状态', '货车侧视，简化车轮，3 个方向对比'], ['消息提醒铃铛', '右上角带圆点，实心与线性各一']].map(([t, d]) => `<button class="starter" data-act="aiStarter" data-t="${esc(t + '，' + d)}"><b>${t}</b><span>${d}</span></button>`).join('')}</div></div>` : '';
    const disabled = !s.ai.enabled || !models().length;
    const ph = target ? (ai.region ? '描述选区内要修改的内容，例如「把这里改成圆点」' : `告诉 AI 怎么改方案 ${tc.label} · V${tv.n}，例如「线条加粗，右上角加圆点」`) : '描述用途、轮廓和希望保留的细节';
    const sugg = target ? ['线条加粗', '改成实心', '缩小留白', '右上角加圆点', '转角改直角', '镜像翻转'] : ['线性图标', '实心剪影', '圆角线条', '与购物车线宽一致'];
    const draft = ai.drafts[se.id] || '';
    const ref = ai.ref[se.id];
    const refIc = ref && p.icons.find((i) => i.slug === ref);
    const modeRow = target
      ? `<span class="mode-chip"><span class="mini">${cSvg(tc, target.vid)}</span><span class="lbl">修改 · 方案 ${esc(tc.label)} · V${tv.n}</span>${se.kind === 'adjust' ? '' : `<button class="x" data-act="aiClearTarget" aria-label="取消修改目标，改为生成新方向" data-tip="改为生成新方向">${I('close')}</button>`}</span>${ai.region ? `<span class="mode-chip"><span class="lbl">${I('crop', 13)} 选区 ${ai.region.x},${ai.region.y} · ${ai.region.w}×${ai.region.h}</span><button class="x" data-act="aiClearRegion" aria-label="清除选区">${I('close')}</button></span>` : `<button class="chip" style="height:30px" data-act="aiRegion" aria-pressed="${ai.regionMode}">${I('crop', 14)}${ai.regionMode ? '在画布上拖动框选…' : '框选局部'}</button>`}`
      : `<span class="mode-chip new"><span class="lbl">${I('sparkle', 13)} 新方向</span></span><div class="seg sm ai" role="radiogroup" aria-label="生成数量">${[1, 2, 3, 4].map((n) => `<button role="radio" aria-checked="${ai.count === n}" data-act="aiCount" data-n="${n}">${n} 枚</button>`).join('')}</div>${refIc ? `<span class="ref-chip"><span class="mini">${App.iconSvg(refIc)}</span>参考 ${esc(refIc.name)}<button class="btn ghost xs icon" data-act="aiRefClear" aria-label="移除参考">${I('close', 12)}</button></span>` : `<button class="chip" style="height:30px" data-act="aiRef">${I('image', 14)}参考图标</button>`}`;
    return `<section class="ai-chat" aria-label="创作对话">
      <div class="ai-topic"><span class="ai-mark">${I('sparkle')}</span><div class="t"><b>${esc(se.title)}${busy ? '<span class="tag ai" style="height:18px">生成中</span>' : ''}</b><span>${se.kind === 'adjust' ? `调整草稿图标 · 保存后才写入` : `${cands(se).length} 个方案 · ${se.turns.filter((t) => t.role === 'user').length} 轮对话 · 自动保存`}</span></div>
        <button class="btn ghost sm" data-act="aiRename" aria-label="重命名记录" data-tip="重命名">${I('edit', 14)}</button><button class="btn ghost sm" data-act="aiSessMore" aria-label="更多" aria-haspopup="menu">${I('more')}</button></div>
      <div class="ai-thread" data-keep-scroll="ai-thread" aria-live="polite">${welcome}${turns}</div>
      <div class="composer">
        ${disabled ? `<div class="banner info" style="border:1px solid var(--violet-line);border-left:4px solid var(--violet);background:var(--violet-soft)">${I('sparkle')}<span class="grow">AI 服务暂未启用。记录仍可回看，生成与修改需要管理员启用模型。</span>${s.role === 'admin' ? '<a class="link" href="#/admin/ai">前往 AI 配置</a>' : ''}</div>` : `
        <div class="composer-target">${modeRow}</div>
        <div class="suggests" aria-label="快捷描述">${sugg.map((x) => `<button class="chip" data-act="aiSugg" data-t="${esc(x)}">＋ ${esc(x)}</button>`).join('')}</div>
        <div class="composer-box"><label class="sr-only" for="ai-input">创作描述</label><textarea id="ai-input" rows="1" maxlength="400" placeholder="${esc(ph)}" data-input="aiType">${esc(draft)}</textarea>
          <div class="composer-row">${App.select({ id: 'ai-model', value: se.model, options: models().map((m) => ({ v: m.id, l: m.name, meta: m.provider })), act: 'aiModel', cls: 'sm', label: '模型' })}${App.select({ id: 'ai-effort', value: se.effort, options: EFFORT, act: 'aiEffort', cls: 'sm', label: '推理强度' })}<span class="grow"></span><span class="counter" id="ai-count">${draft.length}/400</span>
            ${busy ? `<button class="send-btn stop" data-act="aiStop" aria-label="停止生成">${I('stop', 14)}停止</button>` : `<button class="send-btn" data-act="aiSend" aria-label="${target ? '发送修改' : '生成图标'}" data-tip="${target ? '发送修改' : '生成'} (Enter)" ${draft.trim().length >= 2 ? '' : 'disabled'}>${I('send')}</button>`}</div></div>
        <div class="hint-row"><span>Enter 发送 · Shift+Enter 换行</span><span>${target ? '不会覆盖旧版本，每次修改都生成新版本' : `只发送本轮描述${refIc ? '与参考图标' : ''}`}</span></div>`}
      </div>
    </section>`;
  }
  function turnHtml(p, se, t) {
    const time = new Date(t.at).toTimeString().slice(0, 5);
    if (t.role === 'event') return `<div class="turn-note" data-turn="${t.id}">${I('info', 13)}${esc(t.text)} · ${App.ago(t.at)}</div>`;
    if (t.role === 'user') {
      const tc = t.target && se.candidates[t.target.cid]; const tv = tc && ver(tc, t.target.vid);
      const refIc = t.ref && p.icons.find((i) => i.slug === t.ref);
      return `<div class="turn" data-turn="${t.id}"><div class="turn-head"><span class="who"><span class="avatar">${esc(S().profile.name.slice(0, 1))}</span>${esc(S().profile.name)}</span><span>${time}</span><span class="grow"></span><button class="btn ghost xs" data-act="aiReuse" data-t="${esc(t.text)}" data-tip="把这段描述放回输入框">${I('undo', 12)}复用</button></div>
        ${tc ? `<span class="target-ref"><span class="mini">${cSvg(tc, tv.id)}</span>修改 方案 ${esc(tc.label)} · V${tv.n}${t.region ? ` · 选区 ${t.region.w}×${t.region.h}` : ''}</span>` : `<span class="target-ref" style="padding-left:8px">${I('sparkle', 12)} 新方向 · ${t.count || 1} 枚${refIc ? ` · 参考 ${esc(refIc.name)}` : ''}</span>`}
        <div class="user-msg">${esc(t.text)}</div></div>`;
    }
    const head = `<div class="turn-head"><span class="who ai"><span class="ai-dot">${I('sparkle')}</span>AI</span><span>${esc(t.model || '')}${t.effort ? ' · 推理' + esc(t.effort) : ''} · ${time}</span></div>`;
    if (t.status === 'error') return `<div class="turn" data-turn="${t.id}">${head}${t.concept ? `<p class="concept"><span class="concept-text">${esc(t.concept)}</span>…</p>` : ''}<div class="turn-error" role="alert">${I('warn')}<span class="grow">${esc(t.error)}</span><button class="btn sm" data-act="aiRetry" data-t="${t.id}">${I('refresh', 14)}重试</button></div></div>`;
    if (t.kind === 'batch') {
      const res = t.results.map((cid) => se.candidates[cid]).filter(Boolean);
      const pend = t.status === 'streaming' ? Math.max(0, (t.expected || 1) - res.length) : 0;
      return `<div class="turn" data-turn="${t.id}">${head}
        <p class="concept"><span class="concept-text">${esc(t.concept)}</span>${t.status === 'streaming' && !res.length ? '<span class="cursor"></span>' : ''}</p>
        ${t.status === 'streaming' ? `<div class="progress-line"><span class="bar"></span>${res.length ? `已生成 ${res.length} / ${t.expected}，逐枚校验中` : '正在构思'}</div>` : ''}
        ${res.length || pend ? `<div class="batch">${res.map((c) => candCard(se, c, c.versions[0].id)).join('')}${Array.from({ length: pend }).map(() => `<div class="cand"><div class="pv"><span class="pending">等待生成</span></div><div class="info"><b class="faint">…</b></div></div>`).join('')}</div>` : ''}
        ${t.status === 'stopped' ? `<p class="turn-note">${I('stop', 12)}已停止，保留了 ${res.length} 枚通过校验的方案</p>` : ''}
        ${t.status === 'done' && res.length ? `<p class="turn-note">点选方案在右侧预览；「继续修改」把它设为对话目标，「悬置」留作备选。</p>` : ''}
      </div>`;
    }
    if (t.kind === 'revise') {
      const c = se.candidates[t.cid];
      if (!c) return '';
      const from = ver(c, t.from); const to = t.vid && ver(c, t.vid);
      return `<div class="turn" data-turn="${t.id}">${head}
        <p class="concept"><span class="concept-text">${esc(t.concept || t.text)}</span>${t.status === 'streaming' ? '<span class="cursor"></span>' : ''}</p>
        ${t.status === 'streaming' ? `<div class="progress-line"><span class="bar"></span>正在重绘并校验</div>` : ''}
        ${to ? `<div class="rev-card"><span class="pv"><span>V${from.n}</span>${glyph(glyphOf(c, from), from.p)}</span><span class="arrow">${I('chevronR')}</span><span class="pv after"><span>V${to.n}</span>${glyph(glyphOf(c, to), to.p)}</span>
          <div class="r-info"><b style="font-size:13px">方案 ${esc(c.label)} · V${to.n}${c.current === to.id ? ' <span class="tag ai" style="height:18px">当前</span>' : ''}</b><div class="row"><button class="btn xs" data-act="aiFocusVer" data-c="${c.id}" data-v="${to.id}">预览</button><button class="btn xs" data-act="aiCompare" data-c="${c.id}" data-a="${from.id}" data-b="${to.id}">对比</button>${c.current === to.id ? `<button class="btn xs" data-act="aiRevert" data-c="${c.id}" data-v="${from.id}" data-tip="不会删除 V${to.n}">回到 V${from.n}</button>` : ''}<button class="btn xs ai-line" data-act="aiTarget" data-c="${c.id}" data-v="${to.id}">继续修改</button></div></div></div>` : ''}
        ${t.status === 'stopped' ? `<p class="turn-note">${I('stop', 12)}已停止，V${from.n} 保持不变</p>` : ''}
      </div>`;
    }
    return '';
  }
  function candCard(se, c, shownVid) {
    const focus = se.focus === c.id;
    const picked = se.tray.includes(c.id);
    const latest = ver(c);
    const shown = ver(c, shownVid);
    const st = c.status === 'added' ? `<span class="tag ok" style="height:18px;font-size:11px">已加入${c.addedVersion !== c.current ? ' · 有新版' : ''}</span>` : c.status === 'shelved' ? '<span class="tag amber" style="height:18px;font-size:11px">悬置</span>' : '';
    return `<div class="cand ${focus ? 'focus' : ''} ${picked ? 'picked' : ''} ${ai.dark ? 'dark' : ''}">
      <button class="pv" data-act="aiFocus" data-c="${c.id}" aria-label="预览方案 ${esc(c.label)}" aria-pressed="${focus}">${cSvg(c, latest.id)}<span class="vbadge">${esc(c.label)} · V${latest.n}</span><span class="state">${st}</span></button>
      <div class="info"><b title="${esc(c.name)}">${esc(c.name)}</b>${se.kind === 'adjust' ? '' : `<button class="pick-box" data-act="aiPick" data-c="${c.id}" role="checkbox" aria-checked="${picked}" aria-label="${picked ? '移出待加入' : '选中，待加入草稿'}" data-tip="${picked ? '移出待加入' : '选中待加入'}">${I('check')}</button>`}</div>
      <div class="acts"><button class="btn xs ai-line" data-act="aiTarget" data-c="${c.id}" data-v="${latest.id}">继续修改</button>${se.kind === 'adjust' ? '' : `<button class="btn xs" data-act="aiShelve" data-c="${c.id}" aria-pressed="${c.status === 'shelved'}">${c.status === 'shelved' ? '取消悬置' : '悬置'}</button>`}</div>
      ${shown.n !== latest.n ? `<span class="sr-only">已迭代至 V${latest.n}</span>` : ''}
    </div>`;
  }

  /* ----- 画布 ----- */
  function canvas(p, se) {
    const c = se.focus && se.candidates[se.focus];
    if (!c) return `<section class="ai-canvas empty-c" aria-label="画布"><div class="ac-head"><div class="t"><b>画布</b><span>24 × 24 · SVG</span></div></div><div style="display:grid;place-items:center;padding:24px;text-align:center;color:var(--ink-3)"><div style="display:grid;gap:12px;justify-items:center;max-width:260px"><div class="stage-box" style="width:160px"><span class="keyline"></span></div><p style="font-size:13px">生成后，点选任意方案在这里预览、框选局部和查看版本树。</p></div></div>${tray(p, se)}</section>`;
    const v = ver(c);
    const cmp = ai.compare && ai.compare.cid === c.id ? ai.compare : null;
    const board = cmp
      ? `<div class="ac-board compare">${[cmp.a, cmp.b].map((vid, i) => { const x = ver(c, vid); return x ? `<div><div class="cmp-label">${i ? '对照 · ' : '基准 · '}V${x.n}</div><div class="stage-box ${ai.dark ? 'dark' : ''}"><span class="keyline"></span>${glyph(glyphOf(c, x), x.p).replace('<svg ', '<svg class="g" ')}</div></div>` : ''; }).join('')}</div>`
      : `<div class="ac-board" id="ac-board"><div class="stage-box ${ai.dark ? 'dark' : ''}" id="ac-stage" style="cursor:${ai.regionMode ? 'crosshair' : 'default'}"><span class="keyline"></span><span class="keyline sq"></span>${cSvg(c).replace('<svg ', '<svg class="g" ')}${ai.region ? `<span class="region" style="left:${ai.region.x / 24 * 100}%;top:${ai.region.y / 24 * 100}%;width:${ai.region.w / 24 * 100}%;height:${ai.region.h / 24 * 100}%"><span>${ai.region.w}×${ai.region.h}</span></span>` : ''}</div></div>`;
    const u = ai.undo[c.id] || { u: [], r: [] };
    const tools = cmp ? `<div class="ac-tools"><button class="btn" data-act="aiCompareOff" style="width:auto;padding:0 12px">${I('close', 14)}关闭对比</button><button class="btn" data-act="aiFocusVer" data-c="${c.id}" data-v="${cmp.a}" style="width:auto;padding:0 12px">采用 V${ver(c, cmp.a).n}</button></div>`
      : `<div class="ac-tools" role="toolbar" aria-label="画布工具"><button class="btn" data-act="aiRegion" aria-pressed="${ai.regionMode}" aria-label="框选局部" data-tip="框选局部，交给 AI 精修">${I('crop')}</button><button class="btn" data-act="aiTweak" data-k="rot" aria-label="旋转 90°" data-tip="旋转 90°">${I('rotate')}</button><button class="btn" data-act="aiTweak" data-k="flip" aria-label="水平翻转" data-tip="水平翻转">${I('flip')}</button><button class="btn" data-act="aiTweak" data-k="out" aria-label="缩小" data-tip="缩小 4%">${I('zoomOut')}</button><button class="btn" data-act="aiTweak" data-k="in" aria-label="放大" data-tip="放大 4%">${I('zoomIn')}</button><button class="btn" data-act="aiUndo" aria-label="撤销手调" data-tip="撤销" ${u.u.length ? '' : 'disabled'}>${I('undo')}</button><button class="btn" data-act="aiRedo" aria-label="重做" data-tip="重做" ${u.r.length ? '' : 'disabled'}>${I('redo')}</button></div>`;
    const statusTag = c.status === 'added' ? `<span class="tag ok">已加入 ${esc(c.addedAs)}${c.addedVersion === c.current ? '' : ' · 当前非草稿版'}</span>` : c.status === 'shelved' ? '<span class="tag amber">悬置</span>' : se.tray.includes(c.id) ? '<span class="tag accent">待加入</span>' : '';
    return `<section class="ai-canvas" aria-label="画布与版本">
      <div class="ac-head"><div class="t"><b>方案 ${esc(c.label)} · ${esc(c.name)}</b><span>V${v.n} · ${v.by === 'manual' ? '手调' : v.by === 'draft' ? '草稿原图' : 'AI'} · 24 × 24</span></div>${statusTag}
        <button class="btn ghost icon sm" data-act="aiDark" aria-pressed="${ai.dark}" aria-label="切换深浅底" data-tip="深浅底">${I('contrast')}</button><button class="btn ghost icon sm" data-act="aiCandMore" data-c="${c.id}" aria-label="方案操作" aria-haspopup="menu">${I('more')}</button></div>
      <div class="ac-stage ${ai.dark ? 'dark' : ''}">${board}${tools}</div>
      <div class="ac-sizes ${ai.dark ? 'dark' : ''}">${[16, 20, 24, 32].map((s) => `<div><span style="width:${s}px;height:${s}px;display:block">${cSvg(c, null, s)}</span><span>${s}</span></div>`).join('')}</div>
      <div class="lineage" data-keep-scroll="ai-lineage">${tree(se, c)}</div>
      ${tray(p, se)}
    </section>`;
  }
  function tree(se, c) {
    const kids = {}; c.versions.forEach((v) => { (kids[v.parent || 'root'] = kids[v.parent || 'root'] || []).push(v); });
    const rows = [];
    const walk = (pid, depth) => (kids[pid] || []).forEach((v) => { rows.push([v, depth]); walk(v.id, depth + 1); });
    walk('root', 0);
    const cmp = ai.compare && ai.compare.cid === c.id ? ai.compare : null;
    return `<h4>${I('branch', 14)}版本树 <span class="mono faint">${c.versions.length}</span><span class="grow"></span><span class="faint" style="font-weight:400">修改不会覆盖旧版本</span></h4>
      <div class="vtree" role="list">${rows.map(([v, d]) => `<div class="vnode ${v.id === c.current ? 'cur' : ''} ${cmp && (cmp.a === v.id || cmp.b === v.id) ? 'cmp' : ''}" role="listitem" style="--depth:${Math.min(d, 4)}">
        <span class="rail-l"></span><button class="th" data-act="aiFocusVer" data-c="${c.id}" data-v="${v.id}" aria-label="预览 V${v.n}">${glyph(glyphOf(c, v), v.p)}</button>
        <span class="vi"><b>V${v.n}<span class="faint" style="font-weight:400">${v.by === 'manual' ? '手调' : v.by === 'draft' ? '草稿原图' : 'AI'}</span>${v.id === c.current ? '<span class="tag ai" style="height:16px;font-size:10px">当前</span>' : ''}${c.status === 'added' && c.addedVersion === v.id ? '<span class="tag ok" style="height:16px;font-size:10px">草稿</span>' : ''}</b><span title="${esc(v.prompt || v.summary)}">${esc(v.prompt || v.summary)}</span></span>
        <span class="va">${v.id !== c.current ? `<button class="btn xs" data-act="aiCompare" data-c="${c.id}" data-a="${v.id}" data-b="${c.current}" aria-label="与当前版本对比">对比</button>` : ''}<button class="btn xs ai-line" data-act="aiTarget" data-c="${c.id}" data-v="${v.id}" aria-label="从 V${v.n} 继续修改">从此继续</button></span></div>`).join('')}</div>`;
  }
  function tray(p, se) {
    if (se.kind === 'adjust') {
      const c = cands(se)[0]; const v = c && ver(c);
      const ic = p.icons.find((i) => i.slug === se.adjust);
      if (!c || !ic) return '';
      const changed = v.n > 1;
      return `<div class="tray"><div class="tray-head"><b>写入草稿</b><span class="faint" style="font-size:12px">当前 V${v.n}</span></div>
        <p class="faint" style="font-size:12px">${changed ? `保存后「${esc(ic.name)}」将使用 V${v.n}，原图形可在检视面板「恢复默认」。` : '修改后再保存；未保存前草稿不受影响。'}</p>
        <div class="tray-foot"><button class="btn sm" data-act="aiSaveAs" ${changed ? '' : 'disabled'}>另存为新图标</button><span class="grow"></span><button class="btn sm primary" data-act="aiSaveAdjust" ${changed ? '' : 'disabled'}>保存到「${esc(ic.slug)}」</button></div></div>`;
    }
    const items = se.tray.map((cid) => se.candidates[cid]).filter(Boolean);
    const shelved = cands(se).filter((c) => c.status === 'shelved');
    const edit = (c) => ai.trayEdit[c.id] || (ai.trayEdit[c.id] = { name: c.name, slug: c.slug });
    const problems = items.map((c) => { const e = edit(c); const ex = p.icons.find((i) => i.slug === e.slug.trim()); if (!/^[a-z0-9][a-z0-9-]*$/.test(e.slug.trim())) return '标识只能用小写字母、数字和连字符'; if (ex && !(c.status === 'added' && c.addedAs === e.slug.trim())) return `标识 ${e.slug} 已存在于草稿`; return null; });
    const ok = items.length && problems.every((x) => !x);
    return `<div class="tray" aria-label="待加入">
      <div class="tray-head"><b>待加入 <span class="mono">${items.length}</span></b>${shelved.length ? `<button class="text-btn" data-act="aiShowShelf">${I('hold', 13)}悬置 ${shelved.length}</button>` : ''}</div>
      ${items.length ? `<div class="tray-items">${items.map((c, i) => { const e = edit(c); const upd = c.status === 'added' && c.addedAs === e.slug.trim(); return `<div class="tray-item"><span class="gl">${cSvg(c)}</span><input class="input" id="tn-${c.id}" value="${esc(e.name)}" data-input="aiTrayName" data-c="${c.id}" aria-label="显示名称"><input class="input mono slug-in" id="ts-${c.id}" value="${esc(e.slug)}" data-input="aiTraySlug" data-c="${c.id}" aria-label="英文标识" ${problems[i] ? 'aria-invalid="true"' : ''}><button class="btn ghost xs icon" data-act="aiPick" data-c="${c.id}" aria-label="移出待加入">${I('close', 12)}</button><span class="status" style="color:${problems[i] ? 'var(--danger)' : 'var(--ink-3)'}">${problems[i] ? esc(problems[i]) : upd ? `将把草稿中的 ${esc(c.addedAs)} 更新为 V${ver(c).n}` : `V${ver(c).n} · 新图标`}</span></div>`; }).join('')}</div>
        <div class="tray-foot">${App.select({ id: 'ai-group', value: ai.group || '', options: [{ v: '', l: '未分组' }, ...p.groups.map((g) => ({ v: g, l: g }))], act: 'aiGroup', cls: 'sm', label: '加入分组' })}<span class="grow"></span><button class="btn sm primary" data-act="aiCommit" ${ok && !ai.adding ? '' : 'disabled'}>${ai.adding ? '<span class="spin"></span>加入中…' : `加入「${esc(p.name)}」草稿`}</button></div>`
        : `<p class="faint" style="font-size:12px">勾选方案卡右上角的方框即可加入这里，可在加入前改名。</p>`}
    </div>`;
  }

  /* ----- 画布框选 ----- */
  function bindBoard(p) {
    const st = document.getElementById('ac-stage');
    if (!st || !ai.regionMode) return;
    let start = null;
    const toCell = (e) => { const r = st.getBoundingClientRect(); return [Math.max(0, Math.min(24, Math.round((e.clientX - r.left) / r.width * 24))), Math.max(0, Math.min(24, Math.round((e.clientY - r.top) / r.height * 24)))]; };
    st.addEventListener('pointerdown', (e) => { start = toCell(e); st.setPointerCapture(e.pointerId); });
    st.addEventListener('pointermove', (e) => {
      if (!start) return; const [x, y] = toCell(e);
      const reg = { x: Math.min(start[0], x), y: Math.min(start[1], y), w: Math.max(1, Math.abs(x - start[0])), h: Math.max(1, Math.abs(y - start[1])) };
      let el = st.querySelector('.region'); if (!el) { el = document.createElement('span'); el.className = 'region'; el.innerHTML = '<span></span>'; st.appendChild(el); }
      Object.assign(el.style, { left: reg.x / 24 * 100 + '%', top: reg.y / 24 * 100 + '%', width: reg.w / 24 * 100 + '%', height: reg.h / 24 * 100 + '%' }); el.firstChild.textContent = `${reg.w}×${reg.h}`;
      ai._reg = reg;
    });
    st.addEventListener('pointerup', () => { if (!start) return; start = null; if (ai._reg) { ai.region = ai._reg; ai._reg = null; ai.regionMode = false; App.update(); setTimeout(() => { const ta = document.getElementById('ai-input'); ta && ta.focus(); if (App.isMobile()) { ai.mTab = 'chat'; App.update(); } }, 0); } });
  }

  /* ======================= 交互 ======================= */
  const sess = () => cur(App.route.parts[1]);
  const proj = () => App.proj(App.route.parts[1]);
  on('aiType', (el) => { const se = sess(); ai.drafts[se.id] = el.value; autosize(el); const c = document.getElementById('ai-count'); if (c) c.textContent = el.value.length + '/400'; const b = document.querySelector('.send-btn:not(.stop)'); if (b) b.disabled = el.value.trim().length < 2; });
  on('aiSend', () => {
    const se = sess(); const p = proj();
    const text = (ai.drafts[se.id] || '').trim();
    if (text.length < 2 || isStreaming(se)) return;
    if (!S().ai.enabled) return;
    ai.drafts[se.id] = '';
    ai._scrollBottom = true;
    if (!S().sessions.includes(se)) S().sessions.push(se);
    const target = se.target && se.candidates[se.target.cid] ? se.target : null;
    if (target) startRevise(se, text, target, ai.region); else startBatch(se, text, ai.count);
    if (App.isMobile()) { ai.mTab = 'chat'; }
  });
  on('aiStop', () => stop(sess()));
  on('aiRetry', (el) => {
    const se = sess(); const i = se.turns.findIndex((t) => t.id === el.getAttribute('data-t'));
    const u = se.turns[i - 1];
    se.turns.splice(i - 1, 2);
    if (u.target) startRevise(se, u.text, u.target, u.region); else { if (u.ref) ai.ref[se.id] = u.ref; startBatch(se, u.text, u.count || 1); }
  });
  on('aiStarter', (el) => { const se = sess(); ai.drafts[se.id] = el.getAttribute('data-t'); ai.count = 3; App.update(); document.getElementById('ai-input').focus(); });
  on('aiSugg', (el) => { const se = sess(); const t = el.getAttribute('data-t'); const cur0 = ai.drafts[se.id] || ''; ai.drafts[se.id] = cur0 ? cur0.replace(/[，。]?$/, '，') + t : t; App.update(); const ta = document.getElementById('ai-input'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
  on('aiReuse', (el) => { const se = sess(); ai.drafts[se.id] = el.getAttribute('data-t'); App.update(); const ta = document.getElementById('ai-input'); ta && ta.focus(); });
  on('aiCount', (el) => { ai.count = +el.getAttribute('data-n'); App.update(); });
  on('aiModel', (el, v) => { const se = sess(); se.model = v; touch(se); App.update(); });
  on('aiEffort', (el, v) => { const se = sess(); se.effort = v; touch(se); App.update(); App.toast('推理强度仅作为请求参数，部分服务商可能忽略'); });
  on('aiGroup', (el, v) => { ai.group = v; App.update(); });
  on('aiRef', (el) => {
    const p = proj(); const se = sess();
    const pp = App.pop(el, `<div class="pop-body"><div class="pop-title">选择参考图标</div><div class="input-wrap">${I('search')}<input class="input sm" id="ref-q" placeholder="在「${esc(p.name)}」中搜索"></div><div class="specimen compact" id="ref-grid" style="--cell:64px;max-height:240px;overflow:auto"></div><p class="pop-text" style="font-size:12px">AI 会对齐参考图标的线宽、端点和视觉重心。</p></div>`, { w: 340, place: 'top-start', focus: 'input' });
    const draw = (q) => { pp.el.querySelector('#ref-grid').innerHTML = p.icons.filter((i) => !q || i.name.includes(q) || i.slug.includes(q)).slice(0, 40).map((i) => `<button class="cell" data-ref="${i.slug}" style="aspect-ratio:1;padding:4px" aria-label="${esc(i.name)}" data-tip="${esc(i.name)}"><span class="glyph" style="--gs:20px">${App.iconSvg(i)}</span></button>`).join(''); };
    draw('');
    pp.el.querySelector('#ref-q').addEventListener('input', (e) => draw(e.target.value.trim()));
    pp.el.addEventListener('click', (e) => { const b = e.target.closest('[data-ref]'); if (b) { ai.ref[se.id] = b.getAttribute('data-ref'); pp.close(); App.update(); } });
  });
  on('aiRefClear', () => { delete ai.ref[sess().id]; App.update(); });
  on('aiFocus', (el) => { const se = sess(); se.focus = el.getAttribute('data-c'); ai.compare = null; touch(se); if (App.isMobile()) ai.mTab = 'canvas'; App.update(); });
  on('aiFocusVer', (el) => { const se = sess(); const c = se.candidates[el.getAttribute('data-c')]; c.current = el.getAttribute('data-v'); se.focus = c.id; ai.compare = null; if (se.target && se.target.cid === c.id) se.target.vid = c.current; touch(se); if (App.isMobile()) ai.mTab = 'canvas'; App.update(); });
  on('aiTarget', (el) => { const se = sess(); const c = se.candidates[el.getAttribute('data-c')]; const vid = el.getAttribute('data-v'); se.target = { cid: c.id, vid }; c.current = vid; se.focus = c.id; ai.compare = null; ai.region = null; touch(se); ai.mTab = 'chat'; App.update(); const ta = document.getElementById('ai-input'); ta && ta.focus(); });
  on('aiClearTarget', () => { const se = sess(); se.target = null; ai.region = null; ai.regionMode = false; touch(se); App.update(); document.getElementById('ai-input').focus(); });
  on('aiRegion', () => { const se = sess(); if (!se.target && se.focus) { const c = se.candidates[se.focus]; se.target = { cid: c.id, vid: c.current }; } ai.regionMode = !ai.regionMode; if (ai.regionMode && App.isMobile()) ai.mTab = 'canvas'; App.update(); if (ai.regionMode) App.toast('在画布上拖动框选需要修改的区域', { tone: 'ai', timeout: 2600 }); });
  on('aiClearRegion', () => { ai.region = null; App.update(); });
  on('aiCompare', (el) => { const se = sess(); ai.compare = { cid: el.getAttribute('data-c'), a: el.getAttribute('data-a'), b: el.getAttribute('data-b') }; se.focus = ai.compare.cid; if (App.isMobile()) ai.mTab = 'canvas'; App.update(); });
  on('aiCompareOff', () => { ai.compare = null; App.update(); });
  on('aiRevert', (el) => { const se = sess(); const c = se.candidates[el.getAttribute('data-c')]; c.current = el.getAttribute('data-v'); se.target = { cid: c.id, vid: c.current }; touch(se); App.update(); App.toast(`已回到 V${ver(c).n}，新版本仍保留在版本树`, { tone: 'ai' }); });
  on('aiDark', () => { ai.dark = !ai.dark; App.update(); });
  on('aiPick', (el) => { const se = sess(); const cid = el.getAttribute('data-c'); const i = se.tray.indexOf(cid); if (i >= 0) se.tray.splice(i, 1); else { se.tray.push(cid); if (se.candidates[cid].status === 'shelved') se.candidates[cid].status = 'none'; } touch(se); App.update(); });
  on('aiShelve', (el) => {
    const se = sess(); const c = se.candidates[el.getAttribute('data-c')];
    if (c.status === 'shelved') { c.status = 'none'; se.turns.push({ id: App.uid('t'), role: 'event', text: `方案 ${c.label} 已取消悬置`, at: Date.now() }); }
    else { if (c.status === 'added') { App.toast('已加入草稿的方案无需悬置'); return; } c.status = 'shelved'; se.tray = se.tray.filter((x) => x !== c.id); se.turns.push({ id: App.uid('t'), role: 'event', text: `方案 ${c.label} 已悬置，可随时回到记录继续修改`, at: Date.now() }); }
    touch(se); App.update();
  });
  on('aiShowShelf', (el) => {
    const se = sess(); const sh = cands(se).filter((c) => c.status === 'shelved');
    const pp = App.pop(el, `<div class="pop-body"><div class="pop-title">悬置稿 ${sh.length}</div><p class="pop-text">留作备选，不会进入草稿。可以随时继续修改或加入。</p>${sh.map((c) => `<div style="display:flex;align-items:center;gap:8px"><span style="width:36px;height:36px;display:grid;place-items:center;background:var(--bg-subtle)">${cSvg(c, null, 20)}</span><span style="flex:1;font-size:13px">方案 ${esc(c.label)} · V${ver(c).n}</span><button class="btn xs ai-line" data-act="aiTarget" data-c="${c.id}" data-v="${c.current}" data-close>继续修改</button><button class="btn xs" data-act="aiPick" data-c="${c.id}" data-close>加入</button></div>`).join('')}</div>`, { w: 340, place: 'top-start' });
  });
  on('aiTrayName', (el) => { (ai.trayEdit[el.getAttribute('data-c')] || {}).name = el.value; });
  on('aiTraySlug', (el) => { const e = ai.trayEdit[el.getAttribute('data-c')]; e.slug = el.value; clearTimeout(ai._ts); ai._ts = setTimeout(() => App.update(), 400); });
  on('aiTweak', (el) => {
    const se = sess(); const c = se.candidates[se.focus]; const v = ver(c); const k = el.getAttribute('data-k');
    const u = ai.undo[c.id] = ai.undo[c.id] || { u: [], r: [] };
    let target = v;
    if (v.by !== 'manual') {
      const n = Math.max(...c.versions.map((x) => x.n)) + 1;
      target = { id: c.id + 'v' + n + App.uid(''), n, parent: v.id, p: { ...v.p }, prompt: '', summary: '画布手调', by: 'manual', at: Date.now(), glyph: v.glyph };
      c.versions.push(target); c.current = target.id;
      se.turns.push({ id: App.uid('t'), role: 'event', text: `方案 ${c.label} 基于 V${v.n} 手调为 V${n}`, at: Date.now() });
    }
    u.u.push(JSON.stringify(target.p)); u.r = [];
    const p = target.p;
    if (k === 'rot') p.rot = ((p.rot || 0) + 90) % 360;
    if (k === 'flip') p.flip = !p.flip;
    if (k === 'in') p.scale = +((p.scale || 1) * 1.04).toFixed(3);
    if (k === 'out') p.scale = +((p.scale || 1) * 0.96).toFixed(3);
    target.summary = `画布手调：${[p.rot ? `旋转 ${p.rot}°` : '', p.flip ? '翻转' : '', p.scale && p.scale !== 1 ? `缩放 ${Math.round(p.scale * 100)}%` : ''].filter(Boolean).join('、') || '复位'}`;
    if (se.target && se.target.cid === c.id) se.target.vid = target.id;
    touch(se); App.update();
  });
  on('aiUndo', () => { const se = sess(); const c = se.candidates[se.focus]; const v = ver(c); const u = ai.undo[c.id]; if (!u || !u.u.length || v.by !== 'manual') return; u.r.push(JSON.stringify(v.p)); v.p = JSON.parse(u.u.pop()); touch(se); App.update(); });
  on('aiRedo', () => { const se = sess(); const c = se.candidates[se.focus]; const v = ver(c); const u = ai.undo[c.id]; if (!u || !u.r.length) return; u.u.push(JSON.stringify(v.p)); v.p = JSON.parse(u.r.pop()); touch(se); App.update(); });
  on('aiCandMore', (el) => {
    const se = sess(); const c = se.candidates[el.getAttribute('data-c')];
    App.menu(el, [
      { label: '下载当前版本 SVG', icon: 'download', run: () => App.toast(`已下载 ${c.slug}-v${ver(c).n}.svg（演示）`, { tone: 'ok' }) },
      { label: '复制 SVG 代码', icon: 'copy', run: () => App.copy(cSvg(c), 'SVG 代码') },
      ...(se.kind === 'adjust' ? [] : [{ label: se.tray.includes(c.id) ? '移出待加入' : '加入待加入', icon: 'check', run: () => App.actions.aiPick({ getAttribute: () => c.id }) }, { label: c.status === 'shelved' ? '取消悬置' : '悬置备选', icon: 'hold', run: () => App.actions.aiShelve({ getAttribute: () => c.id }) }]),
      ...(c.status === 'added' ? [{ label: `在草稿中查看 ${c.addedAs}`, icon: 'eye', run: () => App.go(`#/wb/${se.projectId}/drafts?icon=${c.addedAs}`) }] : []),
    ], { place: 'bottom-end', w: 220 });
  });
  on('aiCommit', () => {
    const se = sess(); const p = proj();
    const items = se.tray.map((cid) => se.candidates[cid]).filter(Boolean);
    ai.adding = true; App.update();
    setTimeout(() => {
      ai.adding = false;
      let created = 0, updated = 0;
      items.forEach((c) => {
        const e = ai.trayEdit[c.id] || { name: c.name, slug: c.slug };
        const v = ver(c); const slug = e.slug.trim();
        const ex = p.icons.find((i) => i.slug === slug);
        if (ex) { ex.glyph = glyphOf(c, v); ex.params = { scale: 1, dx: 0, dy: 0, rot: 0, ...v.p }; ex.name = e.name; ex.change = ex.change || 'mod'; ex.updatedAt = Date.now(); ex.updatedBy = S().profile.name; updated++; }
        else { p.icons.push({ id: p.id + ':' + slug, slug, name: e.name.trim() || c.name, glyph: glyphOf(c, v), group: ai.group || null, keywords: [e.name], mode: 'font', unicode: 'E0' + (0x80 + p.icons.length).toString(16).toUpperCase(), change: 'new', source: 'AI 创作 · ' + modelName(se.model), license: '团队自有', updatedBy: S().profile.name, updatedAt: Date.now(), params: { scale: 1, dx: 0, dy: 0, rot: 0, ...v.p } }); created++; }
        c.status = 'added'; c.addedAs = slug; c.addedVersion = v.id;
        se.turns.push({ id: App.uid('t'), role: 'event', text: `方案 ${c.label} · V${v.n} 已${ex ? '更新' : '加入'}「${p.name}」草稿，标识 ${slug}`, at: Date.now() });
      });
      se.tray = []; p.updatedAt = Date.now(); touch(se); App.update();
      App.toast(`${created ? `已加入 ${created} 枚` : ''}${created && updated ? '，' : ''}${updated ? `已更新 ${updated} 枚` : ''}到「${p.name}」草稿。会话已保留，可以继续修改。`, { tone: 'ok', action: { label: '查看草稿', run: () => App.go(`#/wb/${p.id}/drafts?filter=changed`) } });
    }, 800);
  });
  on('aiSaveAdjust', () => {
    const se = sess(); const p = proj(); const c = cands(se)[0]; const v = ver(c);
    const ic = p.icons.find((i) => i.slug === se.adjust);
    ic.glyph = glyphOf(c, v); ic.params = { scale: 1, dx: 0, dy: 0, rot: 0, ...v.p }; ic.change = ic.change || 'mod'; ic.updatedAt = Date.now(); ic.updatedBy = S().profile.name; p.updatedAt = Date.now();
    se.turns.push({ id: App.uid('t'), role: 'event', text: `V${v.n} 已保存到草稿「${ic.slug}」`, at: Date.now() });
    touch(se); App.update();
    App.toast(`已保存到「${ic.name}」，草稿待发布`, { tone: 'ok', action: { label: '返回草稿', run: () => App.go(`#/wb/${p.id}/drafts?icon=${ic.slug}`) } });
  });
  on('aiSaveAs', () => {
    const se = sess(); const p = proj(); const c = cands(se)[0]; const v = ver(c);
    const ic = p.icons.find((i) => i.slug === se.adjust);
    let slug = ic.slug + '-v' + v.n; while (p.icons.some((i) => i.slug === slug)) slug += '-2';
    p.icons.push({ ...App.clone(ic), id: p.id + ':' + slug, slug, name: ic.name + ' 副本', glyph: glyphOf(c, v), params: { scale: 1, dx: 0, dy: 0, rot: 0, ...v.p }, change: 'new', unicode: 'E0' + (0x90 + p.icons.length).toString(16).toUpperCase(), source: 'AI 调整 · 基于 ' + ic.slug, updatedAt: Date.now(), updatedBy: S().profile.name });
    se.turns.push({ id: App.uid('t'), role: 'event', text: `V${v.n} 已另存为新图标 ${slug}`, at: Date.now() });
    touch(se); App.update(); App.toast(`已另存为「${slug}」`, { tone: 'ok' });
  });
  on('aiOpen', (el) => { const p = proj(); ai.cur[p.id] = el.getAttribute('data-s'); ai.compare = null; ai.region = null; ai.regionMode = false; ai.mHist = false; ai._scrollBottom = true; history.replaceState(null, '', `#/wb/${p.id}/studio?src=ai&s=${ai.cur[p.id]}`); App.update(); });
  on('aiNew', () => {
    const p = proj();
    const empty = sessionsOf(p.id).find((x) => !x.turns.length);
    const se = empty || newSession(p.id);
    if (!empty) S().sessions.push(se);
    ai.cur[p.id] = se.id; ai.mHist = false; ai.mTab = 'chat'; ai.compare = null; ai.region = null; App.save();
    history.replaceState(null, '', `#/wb/${p.id}/studio?src=ai&s=${se.id}`);
    App.update(); setTimeout(() => { const ta = document.getElementById('ai-input'); ta && ta.focus(); }, 0);
  });
  on('aiHQ', (el) => { ai.histQ = el.value; App.update(); });
  on('aiHistToggle', () => { ai.histOpen = !ai.histOpen; App.update(); });
  on('aiM', (el) => { ai.mTab = el.getAttribute('data-k'); App.update(); });
  on('aiMHist', () => { ai.mHist = !ai.mHist; App.update(); });
  on('aiRename', (el) => {
    const se = sess();
    const pp = App.pop(el, `<form class="pop-body"><div class="field"><label for="rn">记录名称</label><input class="input" id="rn" value="${esc(se.title)}" maxlength="30"></div><div class="pop-actions"><button type="button" class="btn sm" data-close>取消</button><button class="btn sm primary">保存</button></div></form>`, { w: 300, focus: 'input', place: 'bottom-end' });
    pp.el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); se.title = pp.el.querySelector('input').value.trim() || se.title; touch(se); pp.close(); App.update(); });
  });
  on('aiSessMore', (el) => {
    const se = sess(); const p = proj();
    App.menu(el, [
      { label: '新建创作', icon: 'plus', run: () => App.actions.aiNew() },
      { label: '复制记录链接', icon: 'link', run: () => App.copy(location.href, '记录链接') },
      '-',
      { label: '删除这条记录…', icon: 'trash', danger: true, run: () => App.confirmNear(el, { title: '删除这条创作记录？', text: '对话、版本树和悬置稿将被删除；已加入草稿的图标不受影响。', ok: '删除记录', onOk: () => { S().sessions = S().sessions.filter((x) => x !== se); delete ai.cur[p.id]; App.save(); App.update(); App.toast('已删除创作记录'); } }) },
    ], { place: 'bottom-end', w: 200 });
  });
  window.addEventListener('hashchange', () => { ai._newHandled = false; ai._scrollBottom = true; });
})();
