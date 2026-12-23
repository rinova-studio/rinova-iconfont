/* 共享组件：标本网格、只读检视区块、批量悬浮条、品牌动效舞台。 */
(function () {
  const { I, esc, glyph } = App;
  App.comp = {};

  /* 标本网格 */
  App.comp.grid = function (icons, o = {}) {
    const sel = App.ui.selected;
    const cells = icons.map((ic) => {
      const marks = [];
      if (o.showChanges && ic.change === 'new') marks.push('<span class="mark new" title="本次新增">新</span>');
      if (o.showChanges && ic.change === 'mod') marks.push('<span class="mark mod" title="有未发布修改">改</span>');
      if (ic.mode === 'svg') marks.push('<span class="mark svg" title="仅独立 SVG">SVG</span>');
      if (ic.source && ic.source.startsWith('AI')) marks.push('<span class="mark ai" title="AI 创作">AI</span>');
      const isSel = sel.has(ic.slug);
      const cur = App.ui.inspect === ic.slug;
      return `<div class="cell wave ${isSel ? 'selected' : ''}" ${cur ? 'aria-current="true"' : ''} role="gridcell">
        <button class="sel" data-act="${o.selAct || 'gridSel'}" data-slug="${ic.slug}" role="checkbox" aria-checked="${isSel}" aria-label="选择 ${esc(ic.name)}" tabindex="${o.selecting ? 0 : -1}">${I('check')}</button>
        <button class="sr-only-btn" data-act="${o.openAct || 'gridOpen'}" data-slug="${ic.slug}" aria-label="${esc(ic.name)}，${esc(ic.slug)}" style="position:absolute;inset:0;z-index:0" data-focus-key="cell-${ic.slug}"></button>
        <span class="glyph" style="pointer-events:none">${App.iconSvg(ic)}</span>
        <span class="name" style="pointer-events:none">${esc(ic.name)}<span class="slug">${esc(ic.slug)}</span></span>
        ${marks.length ? `<span class="marks" style="pointer-events:none">${marks.join('')}</span>` : ''}
        ${o.quick ? `<span class="quick">${o.quick(ic)}</span>` : ''}
      </div>`;
    }).join('');
    return `<div class="specimen ${o.dark ? 'dark' : ''} ${o.selecting ? 'selecting' : ''} ${o.showSlug ? 'show-slug' : ''}" role="grid" aria-label="${esc(o.label || '图标')}" style="${o.cell ? `--cell:${o.cell}px;` : ''}${o.gs ? `--gs:${o.gs}px` : ''}">${cells}${o.tail || ''}</div>`;
  };

  /* 尺寸样张 */
  App.comp.sizes = (svgFn, dark) => `<div class="sizes ${dark ? 'dark' : ''}">${[16, 20, 24, 32].map((s) => `<div><span style="width:${s}px;height:${s}px;display:block">${svgFn(s)}</span><span>${s}px</span></div>`).join('')}</div>`;

  /* 引用代码 */
  App.comp.codeBlock = (label, code, copyLabel) => `<div class="field"><div class="field-label">${label}<span class="grow" style="flex:1"></span><button class="text-btn accent" data-act="copyCode" data-code="${esc(code)}" data-label="${esc(copyLabel || label)}">${I('copy', 14)}复制</button></div><div class="code">${esc(code)}</div></div>`;
  App.on('copyCode', (el) => App.copy(el.getAttribute('data-code'), el.getAttribute('data-label')));

  /* 批量悬浮条 */
  App.comp.batchbar = ({ count, total, primary = '', secondary = '', onAllAct = 'gridAll', clearAct = 'gridClear' }) => {
    if (!count) return '';
    const all = count === total;
    return `<div class="batchbar" role="region" aria-label="批量操作">
      <button class="check ${all ? 'on' : 'mixed'}" data-act="${onAllAct}" role="checkbox" aria-checked="${all ? 'true' : 'mixed'}"><span class="box">${I('check')}</span><span class="count">已选 ${count}</span><span class="faint lbl-md">/ ${total}</span></button>
      <span class="sep"></span>${primary}<span class="grow"></span>${secondary}
      <button class="btn ghost sm icon" data-act="${clearAct}" aria-label="取消选择" data-tip="取消选择 (Esc)">${I('close')}</button>
    </div>`;
  };

  /* 品牌动效舞台：扫描 → 字模装配 → 展开全名 → 归位（可暂停，尊重减少动态） */
  const STAGE_ICONS = ['grid', 'layers', 'plus', 'star', 'heart', 'play', 'bookmark', 'folder', 'bolt', 'cloud', 'user', 'flag', 'moon', 'gift', 'arrow-right', 'refresh', 'search', 'download', 'shield', 'leaf'];
  const R_BLOCKS = [
    [[5, 5], [10.5, 5], [10.5, 27], [5, 27]],
    [[12.33, 5], [20.58, 5], [20.58, 10.5], [12.33, 10.5]],
    [[22.42, 5], [27, 5], [27, 20.58], [22.42, 20.58]],
    [[12.33, 15.08], [20.58, 15.08], [20.58, 20.58], [12.33, 20.58]],
    [[12.33, 22.42], [20.58, 22.42], [27, 27], [17.83, 27]],
  ];
  const WORD = 'inova Iconfont'.split('');
  let stageRaf = 0, stagePaused = false, stageT0 = 0, stageOffset = 0;
  App.comp.stage = () => {
    const cells = [];
    let k = 0;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
      if (r === 1 && c === 3) continue;
      const x = 60 + c * 60, y = 60 + r * 60;
      cells.push(`<g class="st-ic" data-x="${x}" data-y="${y}" transform="translate(${x - 12} ${y - 12})" opacity=".42" color="var(--ink)">${glyph(STAGE_ICONS[k++ % STAGE_ICONS.length]).replace('<svg ', '<svg width="24" height="24" ')}</g>`);
    }
    return `<div class="stage" aria-label="品牌动效：放大镜扫描图标标本，字模装配成 R 并展开全名" role="img">
      <svg class="stage-svg" viewBox="0 0 480 240" preserveAspectRatio="xMidYMid slice">
        <defs><pattern id="st-grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="var(--line)" stroke-width="1"/></pattern></defs>
        <rect width="480" height="240" fill="url(#st-grid)"/>
        ${[[30, 30], [450, 30], [30, 210], [450, 210]].map(([x, y]) => `<path d="M${x - 5} ${y}h10M${x} ${y - 5}v10" stroke="var(--line-strong)"/>`).join('')}
        <g id="st-icons">${cells.join('')}</g>
        <g id="st-loupe" opacity="0"><circle r="40" fill="var(--bg)" fill-opacity=".6" stroke="var(--ink)" stroke-width="1.5"/><circle r="45" fill="none" stroke="var(--accent)" stroke-dasharray="2 5" id="st-ring"/><path d="M28 28l18 18" stroke="var(--ink)" stroke-width="3" stroke-linecap="square"/>${[[-40, -40, 1, 1], [40, -40, -1, 1], [-40, 40, 1, -1], [40, 40, -1, -1]].map(([x, y, a, b]) => `<path d="M${x} ${y + 8 * b}V${y}H${x + 8 * a}" fill="none" stroke="var(--accent)" stroke-width="1.5"/>`).join('')}</g>
        <g id="st-r">${R_BLOCKS.map((_, i) => `<path class="st-b" fill="${i === 2 ? 'var(--accent)' : 'var(--ink)'}" opacity="0"/>`).join('')}</g>
        <g id="st-word" font-family="var(--sans)" font-size="34" fill="var(--ink)">${WORD.map((ch, i) => `<text class="st-l" x="0" y="134" opacity="0" font-weight="${i < 5 ? 600 : 400}">${ch === ' ' ? '' : esc(ch)}</text>`).join('')}</g>
        <path id="st-base" d="M150 134H470" stroke="var(--accent)" stroke-dasharray="3 4" opacity="0"/>
      </svg>
      <div class="stage-ctl"><button class="btn sm icon" data-act="stageToggle" aria-label="${stagePaused ? '播放品牌动效' : '暂停品牌动效'}" data-tip="${stagePaused ? '播放' : '暂停'}">${I(stagePaused ? 'play' : 'pause')}</button></div>
    </div>`;
  };
  const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3));
  const easeIO = (t) => (t < 0 ? 0 : t > 1 ? 1 : t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const seg = (t, a, b) => (t - a) / (b - a);
  const LOOP = 11;
  function frame(t) {
    const root = document.querySelector('.stage-svg');
    if (!root) { cancelAnimationFrame(stageRaf); stageRaf = 0; return; }
    const icons = root.querySelectorAll('.st-ic');
    const loupe = root.querySelector('#st-loupe');
    const blocks = root.querySelectorAll('.st-b');
    const letters = root.querySelectorAll('.st-l');
    const base = root.querySelector('#st-base');
    // 1 扫描 0–2.6
    const sp = easeIO(seg(t, 0.2, 2.4));
    const lx = 40 + sp * 380, ly = 120 + Math.sin(sp * Math.PI * 2) * 22;
    const loupeOn = t < 2.9 ? Math.min(1, t / 0.3) * (1 - ease(seg(t, 2.5, 2.9))) : 0;
    loupe.setAttribute('opacity', loupeOn.toFixed(3));
    loupe.setAttribute('transform', `translate(${lx} ${ly})`);
    root.querySelector('#st-ring').setAttribute('transform', `rotate(${t * 90})`);
    // 背景淡化
    const dim = t < 3 ? 0.42 : t < 4.6 ? 0.42 - 0.3 * ease(seg(t, 3, 4.6)) : t < 8.2 ? 0.12 : 0.12 + 0.3 * ease(seg(t, 8.2, 9.6));
    icons.forEach((g) => {
      const x = +g.dataset.x, y = +g.dataset.y;
      const d = Math.hypot(x - lx, y - ly);
      const near = loupeOn > 0.1 && d < 44 ? 1 - d / 44 : 0;
      const s = 1 + near * 0.9;
      g.setAttribute('transform', `translate(${x} ${y}) scale(${s.toFixed(3)}) translate(-12 -12)`);
      g.setAttribute('opacity', (dim + near * 0.58).toFixed(3));
      g.setAttribute('color', near > 0.3 ? 'var(--accent)' : 'var(--ink)');
    });
    // 2 装配 2.6–4.6；3 左移 4.6–5.4；4 散回 8.2–9.8
    const S = 3.1;
    const shift = t < 4.6 ? 0 : t < 8.2 ? ease(seg(t, 4.6, 5.4)) : 1 - easeIO(seg(t, 8.2, 9.4));
    const cx = 240 - shift * 118, cy = 120;
    blocks.forEach((b, i) => {
      const a = ease(seg(t, 2.6 + i * 0.14, 3.6 + i * 0.14));
      const back = t > 8.4 ? easeIO(seg(t, 8.4 + i * 0.08, 9.6 + i * 0.08)) : 0;
      const from = [[60, 60], [180, 60], [420, 60], [300, 180], [420, 180]][i];
      const pts = R_BLOCKS[i].map(([px, py]) => {
        const tx = cx + (px - 16) * S, ty = cy + (py - 16) * S;
        const fx = from[0] + (px - 16) * 0.8, fy = from[1] + (py - 16) * 0.8;
        const k = a * (1 - back);
        return `${(fx + (tx - fx) * k).toFixed(2)},${(fy + (ty - fy) * k).toFixed(2)}`;
      });
      b.setAttribute('d', 'M' + pts.join('L') + 'Z');
      b.setAttribute('opacity', (Math.min(1, seg(t, 2.6 + i * 0.14, 3.0 + i * 0.14)) * (1 - back)).toFixed(3));
    });
    // 文字
    let x = cx + 12 * S + 6;
    letters.forEach((l, i) => {
      const ch = WORD[i];
      const w = ch === ' ' ? 10 : i < 5 ? (ch === 'i' ? 9 : 19) : (ch === 'I' ? 10 : ch === 'f' || ch === 't' ? 11 : 18);
      const inA = ease(seg(t, 5.1 + i * 0.05, 5.7 + i * 0.05));
      const outA = easeIO(seg(t, 7.8 + i * 0.03, 8.4 + i * 0.03));
      l.setAttribute('x', (x - 10 * (1 - inA) + outA * 30).toFixed(1));
      l.setAttribute('opacity', (inA * (1 - outA) * (i > 5 ? 0.84 : 1)).toFixed(3));
      x += w;
    });
    base.setAttribute('opacity', (t > 5.2 && t < 6.6 ? Math.sin(seg(t, 5.2, 6.6) * Math.PI) * 0.8 : 0).toFixed(3));
  }
  function loop(now) {
    if (!stageT0) stageT0 = now;
    const t = ((now - stageT0) / 1000 + stageOffset) % LOOP;
    frame(t);
    if (!stagePaused && !document.hidden) stageRaf = requestAnimationFrame(loop); else { stageOffset = t; stageT0 = 0; stageRaf = 0; }
  }
  App.comp.mountStage = () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || stagePaused) { frame(reduce ? 6.4 : stageOffset); return; }
    if (!stageRaf) stageRaf = requestAnimationFrame(loop);
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && document.querySelector('.stage-svg') && !stagePaused) App.comp.mountStage(); });
  App.on('stageToggle', (el) => {
    stagePaused = !stagePaused;
    el.innerHTML = I(stagePaused ? 'play' : 'pause');
    el.setAttribute('aria-label', stagePaused ? '播放品牌动效' : '暂停品牌动效');
    el.setAttribute('data-tip', stagePaused ? '播放' : '暂停');
    if (!stagePaused) App.comp.mountStage();
  });
})();
