/* ==========================================================================
   Rinova Iconfont · 第八期 AI 创作流程重建 · 共享会话数据与交互引擎（v3）
   完整整合：
   1. 第八期核心能力：单会话自由创作（无「新创作」入口）、历史对话折叠展开与刷新恢复、
      跨批次多选入稿且与对比互不影响、@ 逐张找回、多方案延伸、手调独立撤销重做
   2. 现行产品与第七期定稿还原：模型选择（实时联动总容量）、推理强度（默认/关闭/低/中/高，
      实时联动输出预留与预计剩余）、第七期定稿内联精密标尺上下文窗口（5 项信息 + 双向高亮 +
      单行压缩提示 + 超限客观阻断）、思考/工具独立折叠 <dl> 规范、快捷建议气泡、
      旋转 90° / 水平翻转 / 下载 SVG、显示名称 + 英文标识入稿及历史标识复用确认、找回输入
   ========================================================================== */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'rinova_m8_demo_session_v4';

  /* ---------- 0. 现行产品模型目录与推理强度档位 ---------- */
  const MODEL_OPTIONS = [
    { key: 'gpt-5.2', displayName: 'GPT-5.2', provider: 'OpenAI', capacity: 128000, isDefault: true },
    { key: 'claude-sonnet-4.6', displayName: 'Claude Sonnet 4.6', provider: 'Anthropic', capacity: 200000, isDefault: false },
    { key: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', provider: 'Google', capacity: 1000000, isDefault: false },
    { key: 'qwen3-64k', displayName: 'Qwen3-Design 64K', provider: '通义千问', capacity: 64000, isDefault: false },
  ];

  const EFFORT_OPTIONS = [
    { value: '', label: '默认', reserve: 16000 },
    { value: 'off', label: '关闭', reserve: 4000 },
    { value: 'low', label: '低', reserve: 8000 },
    { value: 'medium', label: '中', reserve: 16000 },
    { value: 'high', label: '高', reserve: 32000 },
  ];

  const PROJECT_SAMPLE_ICONS = [
    { id: 'P1', slug: 'ic-home', name: '工作台首页', glyph: 'grid-nav', colorMode: 'mono', tune: { stroke: 1.75, radius: 0, scale: 1, rotate: 0, flipX: false } },
    { id: 'P2', slug: 'ic-shield', name: '安全防护', glyph: 'shield-pulse', colorMode: 'mono', tune: { stroke: 1.75, radius: 0, scale: 1, rotate: 0, flipX: false } },
    { id: 'P3', slug: 'ic-cloud', name: '云端存储', glyph: 'cloud-lock', colorMode: 'mono', tune: { stroke: 1.75, radius: 0, scale: 1, rotate: 0, flipX: false } },
    { id: 'P4', slug: 'ic-layers', name: '多维层级', glyph: 'layers', colorMode: 'mono', tune: { stroke: 1.75, radius: 0, scale: 1, rotate: 0, flipX: false } },
    { id: 'P5', slug: 'ic-bell', name: '消息通知', glyph: 'bell-classic', colorMode: 'mono', tune: { stroke: 1.75, radius: 0.4, scale: 1, rotate: 0, flipX: false } },
    { id: 'P6', slug: 'ic-orbit', name: '数据星环', glyph: 'orbit-data', colorMode: 'multi', tune: { stroke: 1.75, radius: 0.2, scale: 1, rotate: 0, flipX: false } },
  ];

  const HISTORICAL_SLUGS = new Set(['ic-shield', 'ic-cloud-lock', 'ic-bell']);

  const CHEVRON_SVG = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m3.5 6 4.5 4.5L12.5 6"/></svg>`;

  function tokenLabel(n) {
    if (n == null || Number.isNaN(n)) return '未知';
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1000000) return sign + (abs / 1000000).toFixed(abs % 1000000 === 0 ? 0 : 1) + 'M';
    if (abs >= 1000) return sign + (abs / 1000).toFixed(abs >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return sign + String(Math.round(abs));
  }

  function exactTokens(n) {
    if (n == null || Number.isNaN(n)) return '未知';
    return Math.round(n).toLocaleString('zh-CN') + ' tokens';
  }

  function percentLabel(ratio) {
    if (ratio == null || Number.isNaN(ratio)) return '未知';
    if (ratio > 0 && ratio < 0.01) return '<1%';
    return Math.round(ratio * 100) + '%';
  }

  function computeContextMetrics(state) {
    const model = MODEL_OPTIONS.find((m) => m.key === state.modelKey) || MODEL_OPTIONS[0];
    const eff = EFFORT_OPTIONS.find((e) => e.value === state.effort) || EFFORT_OPTIONS[0];
    const instructions = state.contextInstTokens || 12800;
    const conversation = state.contextConvTokens || 55600;
    const used = instructions + conversation;
    const reserve = eff.reserve;
    const total = model.capacity;
    const need = used + reserve;
    const remaining = total - need;
    const ratio = used / total;
    const load = need / total;

    let tone = 'normal';
    if (need > total || used > total) tone = 'overflow';
    else if (ratio >= 0.9 || load >= 0.92) tone = 'warning';

    const over = tone === 'overflow';
    const scaleCap = over ? need : total;
    const wInst = Math.max(1.2, (instructions / scaleCap) * 100);
    const wConv = Math.max(0.8, (conversation / scaleCap) * 100);
    const wRes = (reserve / scaleCap) * 100;

    return {
      model,
      effortLabel: eff.label,
      instructions,
      conversation,
      used,
      reserve,
      total,
      need,
      remaining,
      ratio,
      load,
      tone,
      over,
      alert: tone === 'warning' || over,
      blocked: need > total,
      widths: {
        instructions: wInst,
        conversation: wConv,
        reserve: wRes,
      },
    };
  }

  /* ---------- 1. 矢量图标绘制库（支持粗细 / 圆角 / 缩放 / 旋转 90° / 水平翻转） ---------- */
  const SVG_LIBRARY = {
    'shield-pulse': (o) => `
      <path d="M12 2.8L4.5 5.8v5.5c0 4.6 3.1 8.4 7.5 9.9 4.4-1.5 7.5-5.3 7.5-9.9V5.8L12 2.8z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="${o.join}" stroke-linecap="round"/>
      <path d="M7.5 11.8h2.2l1.4-2.8 1.9 5 1.3-2.2h2.2"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round" stroke-linejoin="round"/>
      ${o.badge ? `<circle cx="17.8" cy="6.2" r="2.6" fill="var(--accent)" stroke="var(--bg)" stroke-width="1.2"/>` : ''}
    `,
    'shield-star': (o) => `
      <rect x="4.8" y="3.5" width="14.4" height="16.8" rx="${Math.min(7, 2.2 + o.r)}"
        fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <path d="M12 7.5l1.2 2.8 3 .3-2.3 2 .7 3-2.6-1.6-2.6 1.6.7-3-2.3-2 3-.3L12 7.5z"
        fill="none" stroke="currentColor" stroke-width="${Math.max(1.3, o.sw - 0.2)}" stroke-linejoin="round"/>
    `,
    'shield-double': (o) => `
      <path d="M12 2.6L4.2 5.7v5.4c0 4.9 3.3 8.8 7.8 10.3 4.5-1.5 7.8-5.4 7.8-10.3V5.7L12 2.6z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <path d="M12 5.4L6.8 7.5v3.6c0 3.3 2.1 5.9 5.2 7 3.1-1.1 5.2-3.7 5.2-7V7.5L12 5.4z"
        fill="none" stroke="currentColor" stroke-width="${Math.max(1.1, o.sw - 0.45)}" opacity="0.72" stroke-linejoin="round"/>
      <path d="M8.6 11.8h1.8l1.1-2.2 1.3 4.1 1-1.9h1.6"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    'shield-solid': (o) => `
      <path d="M12 2.5L4.3 5.6v5.6c0 4.8 3.2 8.7 7.7 10.2 4.5-1.5 7.7-5.4 7.7-10.2V5.6L12 2.5z"
        fill="currentColor"/>
      <path d="M7.6 11.8h2.1l1.4-2.9 1.8 5.2 1.3-2.3h2.2"
        fill="none" stroke="var(--bg)" stroke-width="${Math.max(1.8, o.sw)}" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    'shield-peak': (o) => `
      <path d="M12 2.8L4.6 5.8v5.4c0 4.7 3.1 8.5 7.4 9.9 4.3-1.4 7.4-5.2 7.4-9.9V5.8L12 2.8z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <path d="M7.2 12.2h2l1.6-4.2 2.1 6.4 1.5-2.2h2.4"
        fill="none" stroke="currentColor" stroke-width="${o.sw + 0.15}" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="12" cy="5.8" r="1.1" fill="currentColor"/>
    `,
    'cloud-lock': (o) => `
      <path d="M6.8 17.5h10.8a3.9 3.9 0 0 0 .5-7.7A5.4 5.4 0 0 0 7.6 8.3a4.3 4.3 0 0 0-.8 9.2z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="round" stroke-linecap="round"/>
      <rect x="9.6" y="12.2" width="4.8" height="3.8" rx="${0.6 + o.r * 0.4}" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <path d="M10.7 12.2v-1.2a1.3 1.3 0 0 1 2.6 0v1.2" fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
    `,
    'cloud-lock-angular': (o) => `
      <path d="M5.5 17.5L3.2 14.4l1.6-3.7 3.2-1 2.2-3.4h4.2l2.1 3.2 3.1.9 1.2 3.6-2 3.5H5.5z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="miter"/>
      <polygon points="12,10.2 14.6,12.8 12,15.4 9.4,12.8" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
    `,
    'cloud-lock-pill': (o) => `
      <rect x="3.2" y="9.2" width="17.6" height="8.8" rx="4.4" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <path d="M8.5 9.2a3.6 3.6 0 0 1 7 0" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <circle cx="12" cy="13.6" r="1.9" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
    `,
    'cloud-lock-broken': (o) => `
      <path d="M8.2 17.4H6.4a3.9 3.9 0 0 1-.5-7.7A5.3 5.3 0 0 1 16 7.8"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
      <path d="M17.8 9.9a3.8 3.8 0 0 1-.2 7.5h-1.8"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
      <rect x="9.6" y="13.2" width="4.8" height="4.4" rx="0.8" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <path d="M10.6 13.2v-1.7a1.4 1.4 0 0 1 2.8 0v1.7" fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
    `,
    'cloud-lock-solid': (o) => `
      <path d="M6.8 17.8h10.8a4 4 0 0 0 .5-7.9A5.5 5.5 0 0 0 7.4 8.3a4.4 4.4 0 0 0-.6 9.5z" fill="currentColor"/>
      <rect x="9.6" y="12.2" width="4.8" height="4" rx="0.8" fill="var(--bg)"/>
      <path d="M10.8 12.2v-1.3a1.2 1.2 0 0 1 2.4 0v1.3" fill="none" stroke="var(--bg)" stroke-width="1.5" stroke-linecap="round"/>
    `,
    'bell-classic': (o) => `
      <path d="M6.4 15.2c1.1-1.2 1.5-2.6 1.5-4.7a4.1 4.1 0 0 1 8.2 0c0 2.1.4 3.5 1.5 4.7H6.4z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <path d="M9.8 17.8a2.2 2.2 0 0 0 4.4 0" fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
      <path d="M12 4.1v2.2" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
    `,
    'bell-geo': (o) => `
      <path d="M5.2 16L7.5 6.8h9L18.8 16H5.2z" fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="${o.join}"/>
      <rect x="10.4" y="17.8" width="3.2" height="1.8" fill="currentColor"/>
      <circle cx="17.6" cy="6.2" r="2.2" fill="var(--accent)"/>
    `,
    'orbit-data': (o) => `
      <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-26 12 12)"
        fill="none" stroke="var(--mc-primary)" stroke-width="${o.sw}"/>
      <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(26 12 12)"
        fill="none" stroke="var(--mc-secondary)" stroke-width="${o.sw}" opacity="0.85"/>
      <polygon points="12,8.4 15.6,12 12,15.6 8.4,12" fill="var(--mc-tertiary)"/>
    `,
    'cloud-sync-mc': (o) => `
      <path d="M6.5 16.5h11a3.7 3.7 0 0 0 .5-7.3A5.2 5.2 0 0 0 7.7 7.8a4.1 4.1 0 0 0-1.2 8.7z"
        fill="none" stroke="var(--mc-primary)" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <path d="M9.5 13.5l2.5-2.5 2.5 2.5M12 11v6.2"
        fill="none" stroke="var(--mc-secondary)" stroke-width="${o.sw}" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="16.8" cy="7.2" r="1.8" fill="var(--mc-tertiary)"/>
    `,
    'prism-mc': (o) => `
      <polygon points="12,3 20.5,18.5 3.5,18.5" fill="none" stroke="var(--mc-primary)" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <polygon points="12,7.5 16.8,16.5 7.2,16.5" fill="var(--mc-secondary)" opacity="0.28"/>
      <path d="M12 7.5L16.8 16.5H7.2L12 7.5z" fill="none" stroke="var(--mc-secondary)" stroke-width="${Math.max(1.3, o.sw - 0.2)}"/>
      <circle cx="12" cy="13.8" r="1.9" fill="var(--mc-tertiary)"/>
    `,
    'compass': (o) => `
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <polygon points="15.6,8.4 13.4,13.4 8.4,15.6 10.6,10.6"
        fill="${o.multi ? 'var(--mc-tertiary)' : 'none'}" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${o.sw}" stroke-linejoin="round"/>
    `,
    'layers': (o) => `
      <polygon points="12,4 20,8.5 12,13 4,8.5" fill="${o.multi ? 'var(--mc-primary)' : 'none'}" opacity="${o.multi ? '0.25' : '1'}" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <path d="M4 12.8L12 17.3l8-4.5" fill="none" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${o.sw}" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M4 16.6L12 21l8-4.4" fill="none" stroke="${o.multi ? 'var(--mc-tertiary)' : 'currentColor'}" stroke-width="${o.sw}" stroke-linecap="round" stroke-linejoin="round"/>
    `,
    'grid-nav': (o) => `
      <rect x="4" y="4" width="6.5" height="6.5" rx="${o.r}" fill="none" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="${o.r}" fill="none" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="${o.r}" fill="none" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="${o.r}" fill="${o.multi ? 'var(--mc-tertiary)' : 'none'}" stroke="${o.multi ? 'var(--mc-tertiary)' : 'currentColor'}" stroke-width="${o.sw}"/>
    `,
    'search-lens': (o) => `
      <circle cx="10.6" cy="10.6" r="6.2" fill="none" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <path d="M15.4 15.4L20 20" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${o.sw + 0.3}" stroke-linecap="round"/>
      ${o.badge ? `<path d="M8.5 10.6h4.2M10.6 8.5v4.2" stroke="${o.multi ? 'var(--mc-tertiary)' : 'currentColor'}" stroke-width="${Math.max(1.3, o.sw - 0.3)}" stroke-linecap="round"/>` : ''}
    `,
    'spark-node': (o) => `
      <path d="M12 3.2L14.2 9.8 20.8 12l-6.6 2.2L12 20.8l-2.2-6.6L3.2 12l6.6-2.2L12 3.2z"
        fill="${o.multi ? 'var(--mc-primary)' : 'none'}" fill-opacity="${o.multi ? '0.18' : '0'}" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <circle cx="12" cy="12" r="2" fill="${o.multi ? 'var(--mc-tertiary)' : 'currentColor'}"/>
    `,
    'bolt-cube': (o) => `
      <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="${1 + o.r * 1.4}" fill="none" stroke="${o.multi ? 'var(--mc-primary)' : 'currentColor'}" stroke-width="${o.sw}"/>
      <path d="M13 6.8L8.4 13h3.4l-.8 4.4 4.6-6.2h-3.4l.8-4.4z" fill="${o.multi ? 'var(--mc-tertiary)' : 'none'}" stroke="${o.multi ? 'var(--mc-secondary)' : 'currentColor'}" stroke-width="${Math.max(1.3, o.sw - 0.2)}" stroke-linejoin="round"/>
    `,
    'bell-rounded': (o) => `
      <path d="M6.4 15.5c1-1.2 1.4-2.8 1.4-5a4.2 4.2 0 0 1 8.4 0c0 2.2.4 3.8 1.4 5a1.6 1.6 0 0 1-1.2 2.6H7.6a1.6 1.6 0 0 1-1.2-2.6z"
        fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linejoin="round"/>
      <circle cx="12" cy="19.6" r="1.4" fill="currentColor"/>
    `,
    'bell-pill': (o) => `
      <rect x="7" y="5.2" width="10" height="11.2" rx="5" fill="none" stroke="currentColor" stroke-width="${o.sw}"/>
      <path d="M5.4 16.4h13.2" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
      <path d="M10.2 18.8a1.8 1.8 0 0 0 3.6 0" fill="none" stroke="currentColor" stroke-width="${o.sw}" stroke-linecap="round"/>
      ${o.badge ? `<circle cx="17.4" cy="6.4" r="2" fill="var(--accent)"/>` : ''}
    `,
  };

  function renderIconSvg(icon, size) {
    const px = size || 28;
    const tune = icon.tune || { stroke: 1.75, radius: 0, scale: 1, rotate: 0, flipX: false };
    const opts = {
      sw: tune.stroke,
      r: tune.radius,
      join: tune.radius >= 1.5 ? 'round' : 'miter',
      badge: !!icon.hasBadge,
      multi: icon.colorMode === 'multi',
    };
    const fn = SVG_LIBRARY[icon.glyph] || SVG_LIBRARY['spark-node'];
    const inner = fn(opts);
    const scale = tune.scale || 1;
    const rotate = tune.rotate || 0;
    const sx = tune.flipX ? -scale : scale;
    const parts = [];
    if (rotate || scale !== 1 || tune.flipX) {
      parts.push('translate(12 12)');
      if (rotate) parts.push(`rotate(${rotate})`);
      if (scale !== 1 || tune.flipX) parts.push(`scale(${sx.toFixed(2)} ${scale.toFixed(2)})`);
      parts.push('translate(-12 -12)');
    }
    const transform = parts.length ? ` transform="${parts.join(' ')}"` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24" aria-hidden="true"><g${transform}>${inner}</g></svg>`;
  }

  /* ---------- 2. 初始多条历史会话（当前项目下的真实对话记录列表） ---------- */
  function createSecondarySessions() {
    const baseTune = (sw, r, sc) => ({ stroke: sw, radius: r, scale: sc, rotate: 0, flipX: false });
    return [
      {
        id: 'sess-nav',
        title: '导航栏基础图标',
        updatedAt: '昨天 16:40',
        batchCounter: 2,
        earlyCollapsed: false,
        focusedId: 'V1',
        compareIds: [],
        compareOpen: false,
        draftPickIds: [],
        contextConvTokens: 18400,
        compressed: false,
        icons: [
          {
            id: 'V1', name: '方向指南', variant: '极简线性版', glyph: 'compass',
            batch: 1, topic: '导航栏', kind: 'origin', parentId: null,
            colorMode: 'mono', inContext: true, committed: false,
            note: '圆形指南针外框 + 菱形指针', createdAt: '昨天 16:32',
            tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
          },
          {
            id: 'V2', name: '模块网格', variant: '直角四宫格', glyph: 'grid-nav',
            batch: 1, topic: '导航栏', kind: 'origin', parentId: null,
            colorMode: 'mono', inContext: true, committed: false,
            note: '标准四格工作台入口图标', createdAt: '昨天 16:32',
            tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
          },
          {
            id: 'V3', name: '层级视图', variant: '三层叠加版', glyph: 'layers',
            batch: 1, topic: '导航栏', kind: 'origin', parentId: null,
            colorMode: 'mono', inContext: true, committed: false,
            note: '清晰的三层透视叠片', createdAt: '昨天 16:32',
            tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
          },
          {
            id: 'V2-1', name: '模块网格', variant: '圆润柔角版', glyph: 'grid-nav',
            batch: 2, topic: '导航栏', kind: 'derived', parentId: 'V2',
            colorMode: 'mono', inContext: true, committed: false,
            note: '按 #V2 调圆四个方格边角', createdAt: '昨天 16:38',
            tune: baseTune(1.75, 1.4, 1), undoStack: [], redoStack: [],
          },
        ],
        messages: [
          {
            id: 'sn-1', role: 'user', batch: 1, time: '昨天 16:32', inContext: true,
            text: '帮我画 3 个侧边栏常用的单色导航图标：指南、模块网格、层级视图。',
            refs: [],
          },
          {
            id: 'sn-2', role: 'assistant', batch: 1, time: '昨天 16:32', inContext: true,
            text: '已经画好了 3 个单色导航图标（#V1、#V2、#V3），统一 1.75px 线条，16px 下也很清晰。',
            iconIds: ['V1', 'V2', 'V3'],
            processes: [],
          },
          {
            id: 'sn-3', role: 'user', batch: 2, time: '昨天 16:38', inContext: true,
            text: '把 @模块网格#V2 的四个小方格改圆润一点，出 1 个。',
            refs: [{ id: 'V2', label: '模块网格', variant: '直角四宫格', archived: false }],
          },
          {
            id: 'sn-4', role: 'assistant', batch: 2, time: '昨天 16:38', inContext: true,
            text: '已按 #V2 调整为圆润柔角版 #V2-1，原直角版保留不变。',
            iconIds: ['V2-1'],
            processes: [],
          },
        ],
      },
      {
        id: 'sess-color',
        title: '多色数据模块尝试',
        updatedAt: '12-24 11:20',
        batchCounter: 1,
        earlyCollapsed: false,
        focusedId: 'K1',
        compareIds: [],
        compareOpen: false,
        draftPickIds: [],
        contextConvTokens: 11200,
        compressed: false,
        icons: [
          {
            id: 'K1', name: '核心星标', variant: '多色柔光版', glyph: 'spark-node',
            batch: 1, topic: '多色尝试', kind: 'origin', parentId: null,
            colorMode: 'multi', inContext: true, committed: false,
            note: '双色星芒加中心亮点', createdAt: '12-24 11:18',
            tune: baseTune(1.75, 0.2, 1), undoStack: [], redoStack: [],
          },
          {
            id: 'K2', name: '快捷动力', variant: '多色方框闪电', glyph: 'bolt-cube',
            batch: 1, topic: '多色尝试', kind: 'origin', parentId: null,
            colorMode: 'multi', inContext: true, committed: false,
            note: '方框配双色闪电，适合自动化入口', createdAt: '12-24 11:18',
            tune: baseTune(1.75, 0.4, 1), undoStack: [], redoStack: [],
          },
          {
            id: 'K3', name: '智能搜索', variant: '多色放大镜', glyph: 'search-lens',
            batch: 1, topic: '多色尝试', kind: 'origin', parentId: null,
            colorMode: 'multi', inContext: true, committed: false,
            hasBadge: true,
            note: '镜圈与手柄双色区分，中间带星标十字', createdAt: '12-24 11:18',
            tune: baseTune(1.75, 0.2, 1), undoStack: [], redoStack: [],
          },
        ],
        messages: [
          {
            id: 'sc-1', role: 'user', batch: 1, time: '12-24 11:18', inContext: true,
            text: '试画 3 个多色风格的功能入口图标：星标、快捷动力、智能搜索。',
            refs: [],
          },
          {
            id: 'sc-2', role: 'assistant', batch: 1, time: '12-24 11:18', inContext: true,
            text: '已经做好 3 个多色图标（#K1、#K2、#K3），配色跟随当前项目主题。',
            iconIds: ['K1', 'K2', 'K3'],
            processes: [],
          },
        ],
      },
    ];
  }

  function createInitialState() {
    const baseTune = (sw, r, sc) => ({ stroke: sw, radius: r, scale: sc, rotate: 0, flipX: false });
    const icons = [
      {
        id: 'A1', name: '安全盾牌', variant: '尖底脉冲版', glyph: 'shield-pulse',
        batch: 1, topic: '安全与登录', kind: 'origin', parentId: null,
        colorMode: 'mono', inContext: false, committed: false,
        note: '尖底盾牌外框，中间带脉冲折线', createdAt: '10:02',
        tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'B1', name: '极简云锁', variant: '常规线框版', glyph: 'cloud-lock',
        batch: 1, topic: '安全与登录', kind: 'origin', parentId: null,
        colorMode: 'mono', inContext: false, committed: false,
        note: '标准云朵轮廓，中间放方形小锁', createdAt: '10:02',
        tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'A2', name: '安全盾牌', variant: '圆角星芒版（同名）', glyph: 'shield-star',
        batch: 1, topic: '安全与登录', kind: 'origin', parentId: null,
        colorMode: 'mono', inContext: false, committed: false,
        note: '同名不同样：圆角方盾配中间星芒', createdAt: '10:04',
        tune: baseTune(1.75, 0.4, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'N1', name: '通知铃铛', variant: '圆顶经典版', glyph: 'bell-classic',
        batch: 2, topic: '消息提醒', kind: 'origin', parentId: null,
        colorMode: 'mono', inContext: false, committed: false,
        note: '常见的圆顶铃铛造型', createdAt: '10:08',
        tune: baseTune(1.75, 0.4, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'N2', name: '通知铃铛', variant: '斜边几何版（同名）', glyph: 'bell-geo',
        batch: 2, topic: '消息提醒', kind: 'origin', parentId: null,
        colorMode: 'mono', inContext: false, committed: false,
        note: '同名不同样：硬朗梯形配右上角提示圆点', createdAt: '10:08',
        tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'N1-T1', name: '通知铃铛', variant: '手调加粗版', glyph: 'bell-classic',
        batch: 2, topic: '消息提醒', kind: 'tuned', parentId: 'N1',
        colorMode: 'mono', inContext: false, committed: false,
        note: '手动把线条调粗到 2.2px，小尺寸更醒目', createdAt: '10:11',
        tune: baseTune(2.2, 0.6, 1.04),
        undoStack: [baseTune(1.75, 0.4, 1)], redoStack: [],
      },
      {
        id: 'B1-1', name: '极简云锁', variant: '切角硬朗风', glyph: 'cloud-lock-angular',
        batch: 3, topic: '安全与登录', kind: 'derived', parentId: 'B1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '八边切角云壳，中间换成菱形锁芯', createdAt: '10:15',
        tune: baseTune(1.75, 0, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'B1-2', name: '极简云锁', variant: '圆润胶囊风', glyph: 'cloud-lock-pill',
        batch: 3, topic: '安全与登录', kind: 'derived', parentId: 'B1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '圆润胶囊外形配圆形锁孔，整体更柔和', createdAt: '10:15',
        tune: baseTune(1.75, 1.6, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'B1-3', name: '极简云锁', variant: '轻盈断线风', glyph: 'cloud-lock-broken',
        batch: 3, topic: '安全与登录', kind: 'derived', parentId: 'B1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '云朵外框做开口留白，小锁独立居中', createdAt: '10:15',
        tune: baseTune(1.65, 0.8, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'B1-4', name: '极简云锁', variant: '实心反白风', glyph: 'cloud-lock-solid',
        batch: 3, topic: '安全与登录', kind: 'derived', parentId: 'B1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '实心填充云朵，小锁做成镂空反白', createdAt: '10:15',
        tune: baseTune(1.75, 0.4, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'C1', name: '数据星环', variant: '多色全新主题', glyph: 'orbit-data',
        batch: 4, topic: '数据大屏', kind: 'origin', parentId: null,
        colorMode: 'multi', inContext: true, committed: false,
        note: '全新画的多色轨道星环，没套用之前的云锁', createdAt: '10:21',
        tune: baseTune(1.75, 0.2, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'A1-1', name: '安全盾牌', variant: '双层柔角版', glyph: 'shield-double',
        batch: 5, topic: '安全与登录', kind: 'derived', parentId: 'A1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '按 #A1 改的：改成双层盾框，保留脉冲线', createdAt: '10:25',
        tune: baseTune(1.75, 1.2, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'A1-2', name: '安全盾牌', variant: '实心徽章版', glyph: 'shield-solid',
        batch: 5, topic: '安全与登录', kind: 'derived', parentId: 'A1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '按 #A1 改的：做成厚实填色盾牌配反白脉冲', createdAt: '10:25',
        tune: baseTune(1.85, 0.5, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'A1-1-R1', name: '安全盾牌', variant: '局部加高脉冲版', glyph: 'shield-peak',
        batch: 5, topic: '安全与登录', kind: 'refined', parentId: 'A1-1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '在 #A1-1 基础上只调高了中间折线并加顶圆点', createdAt: '10:28',
        tune: baseTune(1.8, 0.8, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'A1-1-T1', name: '安全盾牌', variant: '手调放大版', glyph: 'shield-peak',
        batch: 5, topic: '安全与登录', kind: 'tuned', parentId: 'A1-1-R1',
        colorMode: 'mono', inContext: true, committed: false,
        note: '手动微调线条 2.1px、放大 6% 方便导航栏使用', createdAt: '10:30',
        tune: baseTune(2.1, 1.0, 1.06),
        undoStack: [baseTune(1.8, 0.8, 1)], redoStack: [],
      },
      {
        id: 'M1', name: '云端同步', variant: '多色标准版', glyph: 'cloud-sync-mc',
        batch: 6, topic: '多色图标', kind: 'origin', parentId: null,
        colorMode: 'multi', inContext: true, committed: false,
        note: '多色配色：云朵外框 + 绿色上传箭头 + 提示点', createdAt: '10:34',
        tune: baseTune(1.8, 0.4, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'M2', name: '智能光谱', variant: '多色棱镜版', glyph: 'prism-mc',
        batch: 6, topic: '多色图标', kind: 'origin', parentId: null,
        colorMode: 'multi', inContext: true, committed: false,
        note: '多层叠色三角棱镜造型', createdAt: '10:34',
        tune: baseTune(1.75, 0.3, 1), undoStack: [], redoStack: [],
      },
      {
        id: 'B1-T1', name: '极简云锁', variant: '手调加粗版', glyph: 'cloud-lock-broken',
        batch: 6, topic: '安全与登录', kind: 'tuned', parentId: 'B1-3',
        colorMode: 'mono', inContext: true, committed: false,
        note: '在 #B1-3 基础上手动调粗了线条', createdAt: '10:36',
        tune: baseTune(2.0, 1.0, 1.04),
        undoStack: [baseTune(1.65, 0.8, 1)], redoStack: [],
      },
    ];

    const messages = [
      {
        id: 'm1', role: 'user', batch: 1, time: '10:02', inContext: false,
        text: '先画两个安全相关的单色图标：一个「安全盾牌」、一个「极简云锁」，另外再给「安全盾牌」出一版星芒样式做备选。',
        refs: [],
      },
      {
        id: 'm2', role: 'assistant', batch: 1, time: '10:02', inContext: false,
        text: '画好了 3 个单色图标。#A1 和 #A2 同名但造型不同，后续可按缩略图区分。',
        iconIds: ['A1', 'B1', 'A2'],
        processes: [
          {
            id: 'p1', type: 'tool', title: '生成并校验候选图标', status: '已完成 · 3/3 通过', state: 'ok', open: false,
            codeName: 'svg_generate_and_validate',
            params: { count: 3, colorMode: 'mono', viewBox: '0 0 24 24' },
            result: '3 枚单色图标全部通过安全与 24×24 几何校验。',
          },
        ],
      },
      {
        id: 'm3', role: 'user', batch: 2, time: '10:08', inContext: false,
        text: '换个话题，画两个「通知铃铛」：一个圆顶常见样式，一个带红点的硬朗几何样式。',
        refs: [],
      },
      {
        id: 'm4', role: 'assistant', batch: 2, time: '10:08', inContext: false,
        text: '画好了 2 个通知铃铛（#N1、#N2），你随后把 #N1 调粗保存成了 #N1-T1。',
        iconIds: ['N1', 'N2', 'N1-T1'],
        processes: [],
      },
      {
        id: 'm-divider', role: 'divider',
        text: '更早对话',
      },
      {
        id: 'm5', role: 'user', batch: 3, time: '10:15', inContext: true,
        text: '拿 @极简云锁#B1 多试 4 种不同风格，区别大一点。',
        refs: [{ id: 'B1', label: '极简云锁', variant: '常规线框版', archived: true }],
      },
      {
        id: 'm6', role: 'assistant', batch: 3, time: '10:15', inContext: true,
        text: '按 #B1 做了 4 个方向：切角硬朗、圆润胶囊、轻盈断线、实心反白。',
        iconIds: ['B1-1', 'B1-2', 'B1-3', 'B1-4'],
        processes: [
          {
            id: 'p2', type: 'thinking', title: '规划 4 个差异化造型方向', status: '已完成 · 1.4s', state: 'ok', open: false,
            summary: '从外轮廓（切角、胶囊、断口、实心）与锁芯正负形两个维度拉大区分度，避免雷同。',
          },
          {
            id: 'p3', type: 'tool', title: '基于原图生成差异方案', status: '已完成 · 4/4 通过', state: 'ok', open: false,
            codeName: 'derive_variants',
            params: { sourceId: 'B1', count: 4, colorMode: 'mono' },
            result: '4 枚衍生图标均通过去重与安全校验，来源为 #B1。',
          },
        ],
      },
      {
        id: 'm7', role: 'user', batch: 4, time: '10:21', inContext: true,
        text: '深色背景里 16px 图标线条多粗比较稳？另外画一个多色的「数据星环」。',
        refs: [],
      },
      {
        id: 'm8', role: 'assistant', batch: 4, time: '10:21', inContext: true,
        text: '深色底 16px 建议线条控制在 1.6–1.8px，减少密集细线。多色「数据星环」#C1 已画好。',
        iconIds: ['C1'],
        processes: [],
      },
      {
        id: 'm9', role: 'user', batch: 5, time: '10:25', inContext: true,
        text: '回到最早的 @安全盾牌#A1 ，优化出 2 个更稳重的版本，再强化其中一个的脉冲折线。',
        refs: [{ id: 'A1', label: '安全盾牌', variant: '尖底脉冲版', archived: true }],
      },
      {
        id: 'm10', role: 'assistant', batch: 5, time: '10:25', inContext: true,
        text: '按 #A1 出了 2 版（#A1-1 双层柔角、#A1-2 实心徽章），并调出 #A1-1-R1 和 #A1-1-T1。',
        iconIds: ['A1-1', 'A1-2', 'A1-1-R1', 'A1-1-T1'],
        processes: [],
      },
      {
        id: 'm11', role: 'user', batch: 6, time: '10:34', inContext: true,
        text: '再补两个多色图标：云端同步、智能光谱。',
        refs: [],
      },
      {
        id: 'm12', role: 'assistant', batch: 6, time: '10:34', inContext: true,
        text: '画好了 #M1 云端同步和 #M2 智能光谱，手调版 #B1-T1 也留在这一轮。',
        iconIds: ['M1', 'M2', 'B1-T1'],
        processes: [],
      },
    ];

    const primarySession = {
      id: 'sess-main',
      title: '安全盾牌与云锁套件',
      updatedAt: '今天 10:36',
      batchCounter: 6,
      earlyCollapsed: true,
      focusedId: 'B1-3',
      compareIds: ['A1-2', 'B1-3'],
      compareOpen: false,
      draftPickIds: [],
      contextConvTokens: 55600,
      compressed: true,
      icons,
      messages,
    };

    return {
      projectName: 'Rinova Cloud 控制台图标库',
      publishedVersion: 'v2.4.0',
      activeSessionId: primarySession.id,
      sessions: [primarySession, ...createSecondarySessions()],
      batchCounter: primarySession.batchCounter,
      icons: primarySession.icons,
      messages: primarySession.messages,
      focusedId: primarySession.focusedId,
      compareIds: primarySession.compareIds,
      compareOpen: primarySession.compareOpen,
      compareBg: 'light',
      compareSize: 32,
      draftPickIds: primarySession.draftPickIds,
      earlyCollapsed: primarySession.earlyCollapsed,
      restoredNotice: null,
      colorMode: 'mono',
      modelKey: 'gpt-5.2',
      effort: '',
      contextInstTokens: 12800,
      contextConvTokens: primarySession.contextConvTokens,
      compressed: primarySession.compressed,
      rulerOpen: false,
      composerRefs: [],
      composerText: '',
      draftStyle: '',
      draftRefId: '',
      lastStoppedPrompt: '',
      debugRecording: true,
      selectedDebugSeq: 0,
      debugLogs: [
        {
          sequence: 6,
          id: 'req_01J9M8X6K2',
          time: '10:34',
          source: '对话',
          outcome: 'success',
          outcomeLabel: '成功',
          model: 'GPT-5.2',
          effort: '默认',
          http: 200,
          elapsedMs: 1280,
          prompt: '再补两个多色图标：云端同步、智能光谱。',
          accepted: 2,
          requested: 2,
          rejected: 0,
          inputTokens: 64200,
          outputTokens: 1640,
          reasoningTokens: 420,
          steps: [
            { at: 0, phase: '请求模型', detail: 'generate_icons · 预算 16K' },
            { at: 190, phase: '收到响应头', detail: 'HTTP 200 · stream' },
            { at: 510, phase: '首段文本', detail: '返回多色构图说明' },
            { at: 1040, phase: '图形校验', detail: '2/2 通过安全与 24×24 校验' },
            { at: 1280, phase: '本轮结束', detail: 'stop · 入 64.2K / 出 1.6K' },
          ],
          payloadPreview: { action: 'create', colorMode: 'multi', count: 2, icons: ['M1', 'M2'] },
        },
        {
          sequence: 5,
          id: 'req_01J9M8V9P4',
          time: '10:25',
          source: '对话',
          outcome: 'success',
          outcomeLabel: '成功',
          model: 'GPT-5.2',
          effort: '默认',
          http: 200,
          elapsedMs: 1490,
          prompt: '回到最早的 @安全盾牌#A1 ，优化出 2 个更稳重的版本…',
          accepted: 2,
          requested: 2,
          rejected: 0,
          inputTokens: 59800,
          outputTokens: 1890,
          reasoningTokens: 510,
          steps: [
            { at: 0, phase: '整理旧对话', detail: '已压缩至第 2 轮 · 引用 #A1 资产加载' },
            { at: 140, phase: '请求模型', detail: 'derive_from_ref(#A1) · 预算 16K' },
            { at: 480, phase: '收到响应头', detail: 'HTTP 200 · stream' },
            { at: 1260, phase: '图形校验', detail: '2/2 通过，来源记录 #A1' },
            { at: 1490, phase: '本轮结束', detail: 'stop · 入 59.8K / 出 1.9K' },
          ],
          payloadPreview: { action: 'derive', sourceId: 'A1', archived: true, count: 2, icons: ['A1-1', 'A1-2'] },
        },
      ],
      streaming: null,
      activeAc: null,
      draftCommittedCount: 0,
      modalCommitIds: [],
      modalCommitId: null,
    };
  }

  /* ---------- 3. 会话持久化读写 ---------- */
  function getStorage() {
    try {
      if (global.localStorage) return global.localStorage;
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (_) {}
    return null;
  }

  function loadPersistedState() {
    try {
      const stg = getStorage();
      const raw = stg && stg.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.icons) || !Array.isArray(parsed.messages)) return null;
      parsed.streaming = null;
      parsed.modalCommitIds = [];
      parsed.modalCommitId = null;
      if (!Array.isArray(parsed.sessions) || !parsed.sessions.length) return null;
      const active = parsed.sessions.find((s) => s.id === parsed.activeSessionId) || parsed.sessions[0];
      parsed.activeSessionId = active.id;
      parsed.icons = active.icons;
      parsed.messages = active.messages;
      parsed.batchCounter = active.batchCounter;
      parsed.focusedId = active.focusedId;
      parsed.compareIds = active.compareIds || [];
      parsed.compareOpen = !!active.compareOpen;
      parsed.draftPickIds = active.draftPickIds || [];
      parsed.earlyCollapsed = !!active.earlyCollapsed;
      parsed.contextConvTokens = active.contextConvTokens || 0;
      parsed.compressed = !!active.compressed;
      if (!parsed.modelKey) parsed.modelKey = 'gpt-5.2';
      if (typeof parsed.effort !== 'string') parsed.effort = '';
      if (!parsed.contextInstTokens) parsed.contextInstTokens = 12800;
      if (!Array.isArray(parsed.debugLogs)) parsed.debugLogs = [];
      if (typeof parsed.debugRecording !== 'boolean') parsed.debugRecording = true;
      if (typeof parsed.selectedDebugSeq !== 'number') parsed.selectedDebugSeq = 0;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function savePersistedState(state) {
    try {
      const stg = getStorage();
      if (!stg) return;
      const snap = { ...state, streaming: null, modalCommitIds: [], modalCommitId: null };
      stg.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch (_) {}
  }

  function clearPersistedState() {
    try {
      const stg = getStorage();
      if (stg) stg.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  /* ---------- 4. 会话引擎 ---------- */
  function createSessionEngine(onChange, engineOpts) {
    const usePersist = !(engineOpts && engineOpts.persist === false);
    const restored = usePersist ? loadPersistedState() : null;
    let state = restored || createInitialState();
    if (restored) {
      state.restoredNotice = '已恢复上次对话进度';
    }

    let timerIds = [];
    let seq = 300;
    function uid(prefix) { seq += 1; return `${prefix}-${seq}`; }

    function syncActiveSessionBack() {
      const cur = state.sessions && state.sessions.find((s) => s.id === state.activeSessionId);
      if (!cur) return;
      cur.batchCounter = state.batchCounter;
      cur.icons = state.icons;
      cur.messages = state.messages;
      cur.focusedId = state.focusedId;
      cur.compareIds = state.compareIds;
      cur.compareOpen = state.compareOpen;
      cur.draftPickIds = state.draftPickIds;
      cur.earlyCollapsed = state.earlyCollapsed;
      cur.contextConvTokens = state.contextConvTokens;
      cur.compressed = state.compressed;
      if (cur.title === '新对话') {
        const firstUser = state.messages.find((m) => m.role === 'user');
        if (firstUser && firstUser.text) {
          cur.title = firstUser.text.slice(0, 14) + (firstUser.text.length > 14 ? '…' : '');
        }
      }
      state.draftCommittedCount = state.sessions.reduce(
        (sum, s) => sum + s.icons.filter((i) => i.committed).length,
        0
      );
    }

    function notify(event) {
      syncActiveSessionBack();
      if (usePersist) savePersistedState(state);
      if (typeof onChange === 'function') onChange(state, event || { type: 'update' });
    }

    function switchSession(sessionId) {
      if (sessionId === state.activeSessionId) return;
      syncActiveSessionBack();
      const target = state.sessions.find((s) => s.id === sessionId);
      if (!target) return;
      clearTimers();
      state.streaming = null;
      state.activeSessionId = target.id;
      state.batchCounter = target.batchCounter;
      state.icons = target.icons;
      state.messages = target.messages;
      state.focusedId = target.focusedId || (target.icons[0] ? target.icons[0].id : null);
      state.compareIds = target.compareIds || [];
      state.compareOpen = !!target.compareOpen;
      state.draftPickIds = target.draftPickIds || [];
      state.earlyCollapsed = !!target.earlyCollapsed;
      state.contextConvTokens = target.contextConvTokens || 0;
      state.compressed = !!target.compressed;
      state.composerText = '';
      state.draftStyle = '';
      state.draftRefId = '';
      state.lastStoppedPrompt = '';
      state.activeAc = null;
      state.restoredNotice = null;
      notify({ type: 'session-switch', sessionId: target.id });
    }

    function createBlankSession() {
      syncActiveSessionBack();
      clearTimers();
      state.streaming = null;
      const newSess = {
        id: uid('sess'),
        title: '新对话',
        updatedAt: '刚刚',
        batchCounter: 0,
        earlyCollapsed: false,
        focusedId: null,
        compareIds: [],
        compareOpen: false,
        draftPickIds: [],
        contextConvTokens: 0,
        compressed: false,
        icons: [],
        messages: [],
      };
      state.sessions.unshift(newSess);
      switchSession(newSess.id);
    }

    function clearTimers() {
      timerIds.forEach((t) => clearTimeout(t));
      timerIds = [];
    }

    function getIcon(id) {
      return state.icons.find((i) => i.id === id) || null;
    }

    function getLineageChain(id) {
      const chain = [];
      let cur = getIcon(id);
      let guard = 0;
      while (cur && guard < 10) {
        chain.unshift(cur);
        cur = cur.parentId ? getIcon(cur.parentId) : null;
        guard += 1;
      }
      return chain;
    }

    function getChildren(id) {
      return state.icons.filter((i) => i.parentId === id);
    }

    function getCommittedIcons() {
      return state.sessions.flatMap((s) => s.icons.filter((i) => i.committed));
    }

    function nowTime() {
      const d = new Date();
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }

    function nextId(prefix) {
      const same = state.icons.filter((i) => i.id.startsWith(prefix));
      return `${prefix}${same.length + 1}`;
    }

    /* ---------- 模型、推理强度与上下文控制 ---------- */
    function setModel(modelKey) {
      const m = MODEL_OPTIONS.find((x) => x.key === modelKey);
      if (!m) return;
      state.modelKey = m.key;
      const metrics = computeContextMetrics(state);
      if (metrics.blocked) {
        state.rulerOpen = true;
        notify({ type: 'toast', tone: 'warn', text: `当前用量超出 ${m.displayName} 容量（${tokenLabel(m.capacity)}）` });
      }
      notify({ type: 'context' });
    }

    function setEffort(effortVal) {
      const e = EFFORT_OPTIONS.find((x) => x.value === effortVal);
      if (!e) return;
      state.effort = e.value;
      const metrics = computeContextMetrics(state);
      if (metrics.blocked) {
        state.rulerOpen = true;
        notify({ type: 'toast', tone: 'warn', text: `调高推理强度后超出模型容量，发送前将拦截` });
      }
      notify({ type: 'context' });
    }

    function toggleRuler() {
      state.rulerOpen = !state.rulerOpen;
      notify({ type: 'ruler' });
    }

    function setDraftStyle(val) {
      state.draftStyle = val || '';
      notify({ type: 'draft-pref' });
    }

    function toggleDraftRef(refId) {
      state.draftRefId = state.draftRefId === refId ? '' : refId;
      notify({ type: 'draft-pref' });
    }

    function toggleDebugRecording() {
      state.debugRecording = !state.debugRecording;
      if (!state.debugRecording) {
        state.debugLogs = [];
        state.selectedDebugSeq = 0;
      }
      notify({ type: 'debug' });
    }

    function clearDebugLogs() {
      state.debugLogs = [];
      state.selectedDebugSeq = 0;
      notify({ type: 'debug' });
    }

    function selectDebugLog(seqNum) {
      state.selectedDebugSeq = Number(seqNum) || 0;
      notify({ type: 'debug' });
    }

    function recordDebugEntry(entry) {
      if (!state.debugRecording) return;
      const m = computeContextMetrics(state);
      const nextSeq = (state.debugLogs[0] ? state.debugLogs[0].sequence : 0) + 1;
      const row = {
        sequence: nextSeq,
        id: 'req_' + Math.random().toString(36).slice(2, 10).toUpperCase(),
        time: nowTime(),
        source: entry.source || '对话',
        outcome: entry.outcome || 'success',
        outcomeLabel: entry.outcomeLabel || '成功',
        model: m.model.displayName,
        effort: m.effortLabel,
        http: entry.http || 200,
        elapsedMs: entry.elapsedMs || (620 + Math.round(Math.random() * 680)),
        prompt: entry.prompt || '',
        accepted: entry.accepted ?? 0,
        requested: entry.requested ?? 0,
        rejected: entry.rejected ?? 0,
        issue: entry.issue || '',
        inputTokens: m.used,
        outputTokens: entry.outputTokens || (420 + (entry.accepted || 0) * 580),
        reasoningTokens: m.effortLabel === '关闭' ? 0 : (entry.reasoningTokens || 320),
        steps: entry.steps || [
          { at: 0, phase: '请求模型', detail: `${entry.task || 'chat'} · 预算 ${tokenLabel(m.reserve)}` },
          { at: 180, phase: '收到响应头', detail: `HTTP ${entry.http || 200} · stream` },
          { at: 520, phase: '图形校验', detail: `${entry.accepted ?? 0}/${entry.requested ?? 0} 通过` },
          { at: entry.elapsedMs || 960, phase: '本轮结束', detail: `stop · 入 ${tokenLabel(m.used)}` },
        ],
        payloadPreview: entry.payloadPreview || {},
      };
      state.debugLogs.unshift(row);
      if (state.debugLogs.length > 30) state.debugLogs.length = 30;
    }

    /* ---------- 历史对话恢复 ---------- */
    function setEarlyCollapsed(collapsed) {
      state.earlyCollapsed = !!collapsed;
      notify({ type: 'history' });
    }

    function expandEarlyHistory() {
      if (!state.earlyCollapsed) return;
      state.earlyCollapsed = false;
      notify({ type: 'history' });
    }

    function dismissRestoredNotice() {
      state.restoredNotice = null;
      notify({ type: 'history' });
    }

    function simulateReloadRestore() {
      clearTimers();
      savePersistedState(state);
      const reloaded = loadPersistedState();
      if (reloaded) {
        state = reloaded;
        state.earlyCollapsed = false;
        state.restoredNotice = '已恢复上次对话进度';
        notify({ type: 'restore' });
      }
    }

    /* ---------- 关注、对比、多选待入稿（安静切换，不弹多余 Toast） ---------- */
    function setFocused(id) {
      const ic = getIcon(id);
      if (!ic) return;
      state.focusedId = id;
      if (!ic.inContext && state.earlyCollapsed) state.earlyCollapsed = false;
      notify({ type: 'focus', id });
    }

    function toggleCompare(id) {
      const idx = state.compareIds.indexOf(id);
      if (idx >= 0) {
        state.compareIds.splice(idx, 1);
      } else {
        if (state.compareIds.length >= 4) {
          notify({ type: 'toast', tone: 'warn', text: '最多同时对比 4 个图标' });
          return;
        }
        state.compareIds.push(id);
      }
      notify({ type: 'compare' });
    }

    function setCompareOpen(open) {
      state.compareOpen = !!open;
      notify({ type: 'compare' });
    }

    function setCompareBg(bg) {
      state.compareBg = bg === 'dark' ? 'dark' : 'light';
      notify({ type: 'compare' });
    }

    function setCompareSize(sz) {
      state.compareSize = Number(sz) || 32;
      notify({ type: 'compare' });
    }

    function toggleDraftPick(id) {
      const ic = getIcon(id);
      if (!ic || ic.committed) return;
      const idx = state.draftPickIds.indexOf(id);
      if (idx >= 0) state.draftPickIds.splice(idx, 1);
      else state.draftPickIds.push(id);
      notify({ type: 'draft-pick' });
    }

    function clearDraftPicks() {
      state.draftPickIds = [];
      notify({ type: 'draft-pick' });
    }

    function addComposerRef(id) {
      const icon = getIcon(id);
      if (!icon) return;
      const token = `@${icon.name}#${icon.id} `;
      const cur = state.composerText || '';
      if (!cur.includes(`#${icon.id}`)) {
        state.composerText = (cur && !/\s$/.test(cur) ? cur + ' ' : cur) + token;
      }
      notify({ type: 'refs' });
    }

    function removeComposerRef(id) {
      state.composerRefs = state.composerRefs.filter((r) => r.id !== id);
      notify({ type: 'refs' });
    }

    function setColorMode(mode) {
      state.colorMode = mode === 'multi' ? 'multi' : 'mono';
      notify({ type: 'mode' });
    }

    function toggleProcess(msgId, procId) {
      const msg = state.messages.find((m) => m.id === msgId);
      if (!msg || !msg.processes) return;
      const p = msg.processes.find((x) => x.id === procId);
      if (p) {
        p.open = !p.open;
        notify({ type: 'process' });
      }
    }

    /* ---------- 手动微调（含旋转 90° / 水平翻转 / 缩放 / 粗细 / 圆角 + 独立撤销重做） ---------- */
    function createTunedCopy(sourceId) {
      const src = getIcon(sourceId);
      if (!src) return null;
      if (src.kind === 'tuned') return src;
      state.batchCounter += 1;
      const newId = `${src.id}-T${state.icons.filter((x) => x.parentId === src.id && x.kind === 'tuned').length + 1}`;
      const copy = {
        id: newId,
        name: src.name,
        variant: `手调版本（按 #${src.id} 调整）`,
        glyph: src.glyph,
        batch: state.batchCounter,
        topic: src.topic,
        kind: 'tuned',
        parentId: src.id,
        colorMode: src.colorMode,
        inContext: true,
        committed: false,
        hasBadge: src.hasBadge,
        note: `手动微调的新版本，原图 #${src.id} 保持不动`,
        createdAt: nowTime(),
        tune: { rotate: 0, flipX: false, ...src.tune },
        undoStack: [],
        redoStack: [],
      };
      state.icons.push(copy);
      state.focusedId = copy.id;
      notify({ type: 'icons' });
      return copy;
    }

    function applyTune(id, patch) {
      let target = getIcon(id);
      if (!target) return;
      if (target.kind !== 'tuned') target = createTunedCopy(target.id);
      target.undoStack.push({ ...target.tune });
      target.redoStack = [];
      target.tune = { rotate: 0, flipX: false, ...target.tune, ...patch };
      target.note = `手动微调：线条 ${target.tune.stroke.toFixed(1)}px · 大小 ${Math.round(target.tune.scale * 100)}%${target.tune.rotate ? ` · 旋转 ${target.tune.rotate}°` : ''}${target.tune.flipX ? ' · 水平翻转' : ''}`;
      notify({ type: 'tune', id: target.id });
    }

    function rotateIcon(id) {
      const ic = getIcon(id);
      if (!ic) return;
      const nextRot = ((ic.tune.rotate || 0) + 90) % 360;
      applyTune(id, { rotate: nextRot });
    }

    function flipIcon(id) {
      const ic = getIcon(id);
      if (!ic) return;
      applyTune(id, { flipX: !ic.tune.flipX });
    }

    function undoTune(id) {
      const target = getIcon(id);
      if (!target || !target.undoStack.length) return;
      target.redoStack.push({ ...target.tune });
      target.tune = target.undoStack.pop();
      notify({ type: 'tune', id: target.id });
    }

    function redoTune(id) {
      const target = getIcon(id);
      if (!target || !target.redoStack.length) return;
      target.undoStack.push({ ...target.tune });
      target.tune = target.redoStack.pop();
      notify({ type: 'tune', id: target.id });
    }

    function downloadIconSvg(id) {
      const ic = getIcon(id);
      if (!ic) return;
      const rawSvg = renderIconSvg(ic, 24)
        .replace(/var\(--accent\)/g, '#33599a')
        .replace(/var\(--mc-primary\)/g, '#33599a')
        .replace(/var\(--mc-secondary\)/g, '#238869')
        .replace(/var\(--mc-tertiary\)/g, '#d48823')
        .replace(/var\(--bg\)/g, '#ffffff');
      try {
        const blob = new Blob([rawSvg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ic-${ic.id.toLowerCase()}.svg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify({ type: 'toast', tone: 'mint', text: `已导出 #${ic.id}「${ic.name}」的 SVG 文件` });
      } catch (_) {
        notify({ type: 'toast', tone: 'info', text: `已准备好 #${ic.id} 的 24×24 SVG 源文件` });
      }
    }

    function triggerLocalRefine(sourceId, regionLabel) {
      const src = getIcon(sourceId);
      if (!src) return;
      state.batchCounter += 1;
      const newId = `${src.id}-R${state.icons.filter((x) => x.parentId === src.id && x.kind === 'refined').length + 1}`;
      const refined = {
        id: newId,
        name: src.name,
        variant: `局部精修（${regionLabel || '细节加强'}）`,
        glyph: src.glyph === 'shield-double' ? 'shield-peak' : src.glyph,
        batch: state.batchCounter,
        topic: src.topic,
        kind: 'refined',
        parentId: src.id,
        colorMode: src.colorMode,
        inContext: true,
        committed: false,
        hasBadge: true,
        note: `按 #${src.id} 做的局部精修，原图保持不动`,
        createdAt: nowTime(),
        tune: { rotate: 0, flipX: false, ...src.tune, stroke: Math.min(2.3, +(src.tune.stroke + 0.15).toFixed(2)) },
        undoStack: [],
        redoStack: [],
      };
      state.icons.push(refined);
      state.messages.push({
        id: uid('m-u'),
        role: 'user',
        batch: state.batchCounter,
        time: nowTime(),
        inContext: true,
        text: `帮我把 @#${src.id} 局部精修一下：${regionLabel || '把关键细节做得更醒目'}。`,
        refs: [{ id: src.id, label: src.name, variant: src.variant, archived: !src.inContext }],
      });
      state.messages.push({
        id: uid('m-a'),
        role: 'assistant',
        batch: state.batchCounter,
        time: nowTime(),
        inContext: true,
        text: `已经做好局部精修 #${refined.id}（基于 #${src.id}），原来的图标和其他版本都没被改掉。`,
        iconIds: [refined.id],
        processes: [
          {
            id: uid('p'), type: 'tool', title: '局部精修并校验画质', status: '已完成 · 1/1 通过', state: 'ok', open: false,
            codeName: 'local_refine',
            params: { sourceId: src.id, region: regionLabel || '细节加强' },
            result: `已生成局部精修版本 #${refined.id}，原图 #${src.id} 保持完好。`,
          },
        ],
      });
      state.focusedId = refined.id;
      state.contextConvTokens += 3200;
      notify({ type: 'toast', tone: 'mint', text: `已生成局部精修版 #${refined.id}` });
      recordDebugEntry({
        source: '局部精修',
        outcome: 'success',
        outcomeLabel: '成功',
        prompt: `局部精修 @#${src.id}：${regionLabel || '把关键细节做得更醒目'}`,
        task: `local_refine(#${src.id})`,
        requested: 1,
        accepted: 1,
        rejected: 0,
        payloadPreview: { action: 'local_refine', sourceId: src.id, region: regionLabel || '细节加强', icon: refined.id },
      });
      notify({ type: 'message' });
    }

    /* ---------- 单张 & 跨批次多选明确入稿二次确认（含显示名称 + 英文标识 + 历史标识复用确认） ---------- */
    function openCommitModal(idOrIds) {
      const ids = Array.isArray(idOrIds)
        ? idOrIds.filter((x) => getIcon(x) && !getIcon(x).committed)
        : [idOrIds].filter((x) => getIcon(x));
      if (!ids.length) {
        notify({ type: 'toast', tone: 'warn', text: '还没有勾选未入稿的图标，先在对话里勾选想加入草稿的图标吧' });
        return;
      }
      state.modalCommitIds = [...new Set(ids)];
      state.modalCommitId = state.modalCommitIds[0] || null;
      notify({ type: 'modal' });
    }

    function removeFromCommitModal(id) {
      state.modalCommitIds = state.modalCommitIds.filter((x) => x !== id);
      state.modalCommitId = state.modalCommitIds[0] || null;
      notify({ type: 'modal' });
    }

    function closeCommitModal() {
      state.modalCommitIds = [];
      state.modalCommitId = null;
      notify({ type: 'modal' });
    }

    function confirmBatchCommit(entries) {
      const added = [];
      entries.forEach(({ id, displayName, slug }) => {
        const ic = getIcon(id);
        if (!ic || ic.committed) return;
        if (displayName) ic.name = displayName;
        ic.committed = true;
        ic.draftSlug = slug || `ic-${ic.id.toLowerCase()}`;
        added.push(ic);
        state.draftPickIds = state.draftPickIds.filter((x) => x !== id);
      });
      state.draftCommittedCount = getCommittedIcons().length;
      state.modalCommitIds = [];
      state.modalCommitId = null;

      if (!added.length) {
        notify({ type: 'toast', tone: 'warn', text: '这些图标都已经在项目草稿里了，没有重复写入' });
        notify({ type: 'modal' });
        return;
      }

      state.messages.push({
        id: uid('m-commit'),
        role: 'system',
        time: nowTime(),
        text: `已加入草稿：${added.map((a) => `#${a.id} ${a.name}`).join('、')}`,
      });
      notify({ type: 'toast', tone: 'mint', text: `已加入草稿（${added.length} 个）` });
      notify({ type: 'commit' });
    }

    function confirmCommit(id, customSlug, customName) {
      confirmBatchCommit([{ id, slug: customSlug, displayName: customName }]);
    }

    /* ---------- 对话理解与发送前预算校验 ---------- */
    function buildGeneratedIcons({ topic, name, count, parentId, colorMode, kind, glyphs, notePrefix, hasBadge }) {
      state.batchCounter += 1;
      const batch = state.batchCounter;
      const created = [];
      const defaultGlyphs = ['compass', 'layers', 'grid-nav', 'search-lens', 'spark-node', 'bolt-cube'];
      const variants = ['简洁线条风', '均衡几何风', '柔和圆角风', '醒目实心风'];

      for (let i = 0; i < count; i++) {
        const g = (glyphs && glyphs[i]) || defaultGlyphs[(state.icons.length + i) % defaultGlyphs.length];
        const id = parentId
          ? `${parentId}-V${state.icons.filter((x) => x.parentId === parentId).length + i + 1}`
          : nextId('D');
        const radius = i === 2 ? 1.8 : i === 1 ? 0.6 : 0;
        created.push({
          id,
          name: name || '新图标',
          variant: variants[i % variants.length],
          glyph: g,
          batch,
          topic: topic || (parentId && getIcon(parentId) ? getIcon(parentId).topic : '新想法'),
          kind: kind || (parentId ? 'derived' : 'origin'),
          parentId: parentId || null,
          colorMode: colorMode || state.colorMode,
          inContext: true,
          committed: false,
          hasBadge: !!hasBadge,
          note: `${notePrefix || (parentId ? `按 #${parentId} 延伸` : '全新创作')} · ${variants[i % variants.length]}`,
          createdAt: nowTime(),
          tune: { stroke: 1.75, radius, scale: 1, rotate: 0, flipX: false },
          undoStack: [],
          redoStack: [],
        });
      }
      return { batch, created };
    }

    function parseInlineRefs(text) {
      const found = [];
      const seen = new Set();
      const re = /@[^\s@#]*#([A-Za-z0-9-]+)/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        const id = m[1];
        if (seen.has(id)) continue;
        seen.add(id);
        const ic = getIcon(id);
        if (ic) {
          found.push({ id: ic.id, label: ic.name, variant: ic.variant, archived: !ic.inContext });
        }
      }
      return found;
    }

    function sendUserMessage(rawText, options) {
      const opts = options || {};
      const text = (rawText || '').trim();
      if (!text) return;

      // 第七期定稿硬规则：发送前上下文容量预检，超限时自动展开上下文面板并拦截，不静默降档或删减需求
      if (!opts.bypassBudget) {
        const metrics = computeContextMetrics(state);
        if (metrics.blocked) {
          state.rulerOpen = true;
          notify({ type: 'toast', tone: 'danger', text: `预计需要 ${tokenLabel(metrics.need)}，超出当前模型容量 ${tokenLabel(metrics.total)}，发送前已拦截` });
          notify({ type: 'context' });
          return;
        }
      }

      const inlineRefs = parseInlineRefs(text);
      const refs = opts.refs && opts.refs.length ? [...opts.refs] : inlineRefs;

      if (!opts.skipPendingCheck) {
        const pendingMsg = [...state.messages].reverse().find((m) => m.decision && !m.decision.resolved);
        if (pendingMsg) {
          const d = pendingMsg.decision;
          const numMapShort = { '1': 1, '2': 2, '3': 3, '4': 4, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4 };
          if ((d.kind === 'quantity' || d.kind === 'overlimit') && /^\s*([1-4一二两三四])\s*(?:个|张|枚|版)?\s*$/.test(text)) {
            const mNum = text.match(/([1-4一二两三四])/);
            if (mNum) {
              const cnt = numMapShort[mNum[1]];
              d.resolved = true;
              d.chosenLabel = `已选 ${cnt} 个`;
              state.composerRefs = [];
              state.composerText = '';
              sendUserMessage(`${text}（继续画：${d.promptText || d.promptBase}）`, {
                forceCount: cnt,
                refs: d.refs || refs,
                skipPendingCheck: true,
              });
              return;
            }
          }
          if (d.kind === 'clarify' && refs.length > 0) {
            const chosen = getIcon(refs[0].id);
            if (chosen) {
              d.resolved = true;
              d.chosenLabel = `已指定 #${chosen.id}（${chosen.variant}）`;
              state.composerRefs = [];
              state.composerText = '';
              sendUserMessage(`${text}（按「${d.requirement}」出 ${d.count} 个）`, {
                forceCount: d.count,
                refs,
                skipPendingCheck: true,
              });
              return;
            }
          }
        }
      }

      const usedStyle = state.messages.length === 0 ? (state.draftStyle || '').trim() : '';
      const usedRef = state.messages.length === 0 && state.draftRefId
        ? PROJECT_SAMPLE_ICONS.find((p) => p.id === state.draftRefId)
        : null;
      const msgBatch = state.batchCounter + 1;
      state.messages.push({
        id: uid('m-u'),
        role: 'user',
        batch: msgBatch,
        time: nowTime(),
        inContext: true,
        text,
        refs: refs.map((r) => ({ ...r })),
      });
      state.composerRefs = [];
      state.composerText = '';
      state.draftStyle = '';
      state.draftRefId = '';
      state.lastStoppedPrompt = '';
      const curSess = state.sessions.find((s) => s.id === state.activeSessionId);
      if (curSess) curSess.updatedAt = '今天 ' + nowTime();
      state.contextConvTokens += 1800;

      if (/喜欢这两个|挺好看|这两个不错|都不错/.test(text) && !/确认加入/.test(text)) {
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: '好的，定好后点「加入草稿」确认即可，目前草稿未改动。',
          iconIds: [],
          processes: [],
        });
        recordDebugEntry({
          source: '对话',
          outcome: 'success',
          outcomeLabel: '纯对话回复',
          prompt: text,
          task: 'chat_reply',
          requested: 0,
          accepted: 0,
          rejected: 0,
          payloadPreview: { action: 'chat_reply', draftTouched: false },
        });
        notify({ type: 'message' });
        return;
      }

      if (/适合小尺寸|怎么样|聊聊|为什么|建议|好看吗|\?$|？$/.test(text) && !/画|生成|再出|改圆|优化|补缺|补齐|两版|两个|三|四|五/.test(text)) {
        const cur = getIcon(state.focusedId);
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: cur
            ? `#${cur.id} 在 16px 下轮廓较清楚，线条保持 1.75px 左右最稳。需要调整随时说。`
            : '16px 下保持轮廓简洁、线条 1.75px 左右会更清晰。',
          iconIds: [],
          processes: [],
        });
        recordDebugEntry({
          source: '对话',
          outcome: 'success',
          outcomeLabel: '设计讨论',
          prompt: text,
          task: 'design_advice',
          requested: 0,
          accepted: 0,
          rejected: 0,
          payloadPreview: { action: 'design_advice', focusedId: cur ? cur.id : null, generated: 0 },
        });
        notify({ type: 'message' });
        return;
      }

      if (/[5五六七八九十]\s*[个张枚版]/.test(text)) {
        recordDebugEntry({
          source: '对话', outcome: 'invalid', outcomeLabel: '数量越界',
          prompt: text, requested: 5, accepted: 0, issue: 'count_range · 单轮数量超限，已追问',
          payloadPreview: { action: 'ask_quantity', reason: 'over_limit_4' },
        });
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: '单轮最多画 4 个，请调整数量后继续：',
          decision: {
            kind: 'overlimit',
            requestedText: text,
            promptBase: text.replace(/[5五六七八九十]\s*[个张枚版]/, '').trim() || '设置图标',
          },
          processes: [],
        });
        notify({ type: 'message' });
        return;
      }

      if (/那张|那个/.test(text) && refs.length === 0) {
        const dupes = state.icons.filter((x) => x.name === '通知铃铛' && x.kind === 'origin');
        recordDebugEntry({
          source: '对话', outcome: 'pending', outcomeLabel: '待澄清目标',
          prompt: text, issue: 'ambiguous_reference · 同名图标指向不唯一',
          payloadPreview: { action: 'clarify_target', candidates: dupes.map((d) => d.id) },
        });
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: '有两张同名「通知铃铛」，要改哪一张？',
          decision: {
            kind: 'clarify',
            requirement: '改圆一点',
            count: 2,
            candidates: dupes.map((d) => d.id),
          },
          processes: [],
        });
        notify({ type: 'message' });
        return;
      }

      if (/失效|损坏|已删除|#X99/.test(text)) {
        recordDebugEntry({
          source: '引用续改', outcome: 'invalid', outcomeLabel: '引用不可读',
          prompt: text, issue: 'broken_reference · #X99 不可读，未静默替代',
          payloadPreview: { action: 'reject_broken_ref', ref: '#X99' },
        });
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: '#X99 暂时无法读取，未用其他图标替代。请重新 @ 选择，或直接描述新需求。',
          decision: { kind: 'broken-ref' },
          processes: [],
        });
        notify({ type: 'message' });
        return;
      }

      const countMatch = text.match(/([1-4一二两三四])\s*(?:个|张|枚|版)/);
      const numMap = { '1': 1, '2': 2, '3': 3, '4': 4, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4 };
      const parsedCount = countMatch ? numMap[countMatch[1]] : null;

      if (!parsedCount && !opts.forceCount) {
        recordDebugEntry({
          source: '对话', outcome: 'pending', outcomeLabel: '待选数量',
          prompt: text, issue: 'count_evidence · 未明确枚数，已追问',
          payloadPreview: { action: 'ask_quantity', options: [1, 2, 3, 4] },
        });
        state.messages.push({
          id: uid('m-a'),
          role: 'assistant',
          time: nowTime(),
          inContext: true,
          text: '这一轮画几个？',
          decision: { kind: 'quantity', promptText: text, refs },
          processes: [],
        });
        notify({ type: 'message' });
        return;
      }

      const count = opts.forceCount || parsedCount || 2;
      const isIndependent = /独立|另画|新主题|全新|无关/.test(text) && refs.length === 0;
      const parentId = isIndependent
        ? null
        : refs.length > 0
          ? refs[0].id
          : (/基于这张|衍生|优化|改圆|微调|按这张|再出/.test(text) ? state.focusedId : null);

      const multiMode = /多色|彩色|上色/.test(text + ' ' + usedStyle) || (usedRef && usedRef.colorMode === 'multi') ? 'multi' : 'mono';
      const hasBadge = /星标|徽章|加点|角标|右上/.test(text);
      const isRounded = /改圆|圆润/.test(text);

      let topic = '新想法';
      let iconName = '新图标';
      let glyphs = null;
      if (/导航/.test(text)) {
        topic = '页面导航'; iconName = '导航图标';
        glyphs = ['compass', 'grid-nav', 'layers', 'spark-node'];
      } else if (/搜索/.test(text)) {
        topic = '搜索栏'; iconName = '搜索图标';
        glyphs = ['search-lens', 'search-lens', 'spark-node', 'compass'];
      } else if (/设置/.test(text)) {
        topic = '系统设置'; iconName = '设置图标';
        glyphs = ['bolt-cube', 'grid-nav', 'layers', 'compass'];
      } else if (parentId && getIcon(parentId)) {
        const p = getIcon(parentId);
        topic = p.topic; iconName = p.name;
        if (isRounded && p.glyph.startsWith('bell')) glyphs = ['bell-rounded', 'bell-pill'];
        else if (p.glyph === 'cloud-lock') glyphs = ['cloud-lock-angular', 'cloud-lock-pill', 'cloud-lock-broken', 'cloud-lock-solid'];
        else glyphs = [p.glyph, p.glyph === 'shield-pulse' ? 'shield-double' : p.glyph, 'shield-peak', 'shield-solid'];
      }

      const { batch, created } = buildGeneratedIcons({
        topic, name: iconName, count, parentId, colorMode: multiMode,
        kind: parentId ? 'derived' : 'origin', glyphs, hasBadge,
        notePrefix: isRounded
          ? `按 #${parentId} 改得更圆润`
          : hasBadge && parentId
            ? `按早期原图 #${parentId} 修改（保留原外形，右上角加圆点）`
            : parentId ? `按 #${parentId} 继续调整` : '全新绘制，不套用旧图',
      });

      created.forEach((ic) => state.icons.push(ic));
      state.focusedId = created[0].id;
      state.contextConvTokens += 2400 * count;

      const prefSummary = [
        usedRef ? `对齐项目参考「${usedRef.name}」` : '',
        usedStyle ? `风格：${usedStyle}` : '',
      ].filter(Boolean).join('，');

      state.messages.push({
        id: uid('m-a'),
        role: 'assistant',
        batch,
        time: nowTime(),
        inContext: true,
        text: parentId
          ? `已按 #${parentId} 生成 ${count} 个${multiMode === 'multi' ? '多色' : ''}版本。`
          : `已生成 ${count} 个${multiMode === 'multi' ? '多色' : ''}「${iconName}」${prefSummary ? `（${prefSummary}）` : ''}。`,
        iconIds: created.map((c) => c.id),
        processes: [
          {
            id: uid('p'), type: 'tool',
            title: parentId ? `基于 #${parentId} 生成并校验` : `生成「${iconName}」并校验`,
            status: `已完成 · ${count}/${count} 通过`, state: 'ok', open: false,
            codeName: parentId ? 'derive_from_ref' : 'generate_icons',
            params: parentId ? { sourceId: parentId, count, colorMode: multiMode } : { topic, count, colorMode: multiMode },
            result: `${count} 枚图标均通过安全与 24×24 几何校验。`,
          },
        ],
      });

      recordDebugEntry({
        source: parentId ? '引用续改' : '对话',
        outcome: 'success',
        outcomeLabel: '成功',
        prompt: text,
        task: parentId ? `derive_from_ref(#${parentId})` : 'generate_icons',
        requested: count,
        accepted: count,
        rejected: 0,
        payloadPreview: {
          action: parentId ? 'derive' : 'create',
          sourceId: parentId || null,
          colorMode: multiMode,
          count,
          style: usedStyle || null,
          projectRef: usedRef ? usedRef.slug : null,
          icons: created.map((c) => c.id),
        },
      });

      notify({ type: 'message' });
    }

    function resolveDecision(msgId, payload) {
      const msg = state.messages.find((m) => m.id === msgId);
      if (!msg || !msg.decision || msg.decision.resolved) return;
      msg.decision.resolved = true;

      if (msg.decision.kind === 'quantity') {
        const count = Number(payload.count) || 2;
        msg.decision.chosenLabel = `已选 ${count} 个`;
        sendUserMessage(`先画 ${count} 个：${msg.decision.promptText}`, { forceCount: count, refs: msg.decision.refs, skipPendingCheck: true });
      } else if (msg.decision.kind === 'overlimit') {
        const count = Number(payload.count) || 4;
        msg.decision.chosenLabel = `已改为 ${count} 个`;
        sendUserMessage(`改为画 ${count} 个：${msg.decision.promptBase}`, { forceCount: count, skipPendingCheck: true });
      } else if (msg.decision.kind === 'clarify') {
        const chosenId = payload.iconId;
        const icon = getIcon(chosenId);
        if (!icon) return;
        msg.decision.chosenLabel = `已指定 #${icon.id}（${icon.variant}）`;
        sendUserMessage(`改 @#${icon.id} 这张，按「${msg.decision.requirement}」出 ${msg.decision.count} 个`, {
          forceCount: msg.decision.count,
          refs: [{ id: icon.id, label: icon.name, variant: icon.variant, archived: !icon.inContext }],
          skipPendingCheck: true,
        });
      }
    }

    /* ---------- AC08-07 流式生成 + 校验拦截 + 停止保留 + 找回输入 + 按原要求补缺 ---------- */
    function startStreamingDemo(colorMode) {
      clearTimers();
      const mode = colorMode || 'multi';
      state.colorMode = mode;
      state.batchCounter += 1;
      const batch = state.batchCounter;
      const msgId = uid('m-stream');
      const glyphs = ['spark-node', 'cloud-sync-mc', 'prism-mc', 'bolt-cube'];
      const origPrompt = `帮我生成 4 个${mode === 'multi' ? '多色' : '单色'}智能模块图标`;

      const streamMsg = {
        id: msgId,
        role: 'assistant',
        batch,
        time: nowTime(),
        inContext: true,
        text: `正在为你画 4 个${mode === 'multi' ? '多色' : '单色'}「智能模块」图标，画好一个就会先展示一个…`,
        iconIds: [],
        processes: [
          {
            id: msgId + '-th', type: 'thinking', title: '构思多色图标配色与层次', status: '思考中 · 0.6s', state: 'running', open: false,
            summary: '兼顾浅色与深色背景的对比度，保持 16px 小尺寸下依然清晰易认。',
          },
          {
            id: msgId + '-tl', type: 'tool', title: '候选生成与 SVG 安全校验', status: '进行中 · 已通过 0/4', state: 'running', open: false,
            codeName: 'stream_svg_validate',
            params: { target: 4, colorMode: mode, strictSanitize: true },
            result: '等待候选返回并逐枚校验…',
          },
        ],
        streamMeta: {
          active: true, stopped: false, target: 4, passed: 0, failed: 0,
          mode, topic: '智能模块', name: '智能模块', parentId: null, failReason: '', origPrompt,
        },
      };

      state.messages.push(streamMsg);
      state.streaming = { msgId, batch };
      notify({ type: 'stream' });

      const pushValidIcon = (idx, label) => {
        if (!streamMsg.streamMeta.active) return;
        const ic = {
          id: nextId('S'), name: '智能模块', variant: `${mode === 'multi' ? '多色' : '单色'} · ${label}`,
          glyph: glyphs[idx % glyphs.length], batch, topic: '智能模块', kind: 'origin',
          parentId: null, colorMode: mode, inContext: true, committed: false,
          note: `已通过画质检查（第 ${idx + 1} 个），可以随时预览或加入草稿`, createdAt: nowTime(),
          tune: { stroke: 1.75, radius: 0.4, scale: 1, rotate: 0, flipX: false }, undoStack: [], redoStack: [],
        };
        state.icons.push(ic);
        streamMsg.iconIds.push(ic.id);
        streamMsg.streamMeta.passed += 1;
        state.focusedId = ic.id;
        streamMsg.processes[0].status = '已完成 · 0.9s';
        streamMsg.processes[0].state = 'ok';
        streamMsg.processes[1].status = `进行中 · 已通过 ${streamMsg.streamMeta.passed}/4`;
        streamMsg.processes[1].result = `已通过 ${streamMsg.streamMeta.passed} 枚合格图标。`;
        notify({ type: 'stream' });
      };

      timerIds.push(setTimeout(() => pushValidIcon(0, '星核节点'), 500));
      timerIds.push(setTimeout(() => pushValidIcon(1, '云端流转'), 1050));
      timerIds.push(setTimeout(() => {
        if (!streamMsg.streamMeta.active) return;
        streamMsg.streamMeta.failed = 1;
        streamMsg.streamMeta.failReason = '第 3 个图标未通过 SVG 安全与图形校验，已自动拦下（不计入成功，也不能加入草稿）。';
        streamMsg.processes[1].state = 'error';
        streamMsg.processes[1].status = '1 项未通过 · 已拦截';
        streamMsg.processes[1].failure = 'candidate #3 含非法标签及未闭合路径，已拦截并丢弃；前 2 枚合格图标持续可用。';
        streamMsg.text = '已经画好 2 个合格图标，第 3 个没通过画质检查已被自动拦下。你可以先点「停止」留住这 2 个，再一键补齐缺少的 2 个。';
        notify({ type: 'toast', tone: 'danger', text: '第 3 个未通过检查已拦下，前面 2 个合格图标不受影响' });
        notify({ type: 'stream' });
      }, 1700));
    }

    function stopStreaming(msgId) {
      clearTimers();
      const targetId = msgId || (state.streaming && state.streaming.msgId);
      const msg = state.messages.find((m) => m.id === targetId);
      if (!msg || !msg.streamMeta) return;
      msg.streamMeta.active = false;
      msg.streamMeta.stopped = true;
      state.lastStoppedPrompt = msg.streamMeta.origPrompt || '';
      msg.processes.forEach((p) => {
        if (p.state === 'running') {
          p.state = 'warn';
          p.status = `已停止 · 保留 ${msg.streamMeta.passed}/${msg.streamMeta.target}`;
        }
      });
      const deficit = msg.streamMeta.target - msg.streamMeta.passed;
      msg.text = `已为你停止绘制。刚才合格的 ${msg.streamMeta.passed} 个图标都保留好了，还差 ${deficit} 个，点下面就能按原要求补齐。`;
      state.streaming = null;
      recordDebugEntry({
        source: '流式生成',
        outcome: 'aborted',
        outcomeLabel: '已停止',
        prompt: msg.streamMeta.origPrompt || '',
        task: 'stream_svg_validate',
        requested: msg.streamMeta.target,
        accepted: msg.streamMeta.passed,
        rejected: msg.streamMeta.failed || 0,
        issue: msg.streamMeta.failed ? 'candidate #3 未通过 SVG 校验 · 用户主动停止' : '用户主动停止',
        payloadPreview: { action: 'stream_stop', kept: msg.iconIds, deficit },
      });
      notify({ type: 'toast', tone: 'warn', text: `已停止：留住了 ${msg.streamMeta.passed} 个合格图标，并保留了上次输入可随时找回` });
      notify({ type: 'stream' });
    }

    function refillDeficit(msgId) {
      const msg = state.messages.find((m) => m.id === msgId);
      if (!msg || !msg.streamMeta) return;
      const deficit = msg.streamMeta.target - msg.streamMeta.passed;
      if (deficit <= 0) return;
      const glyphs = ['prism-mc', 'bolt-cube', 'layers', 'compass'];
      for (let i = 0; i < deficit; i++) {
        const ic = {
          id: nextId('S'), name: msg.streamMeta.name,
          variant: `补齐 ${i + 1} · ${msg.streamMeta.mode === 'multi' ? '多色' : '单色'}`,
          glyph: glyphs[i % glyphs.length], batch: msg.batch, topic: msg.streamMeta.topic,
          kind: msg.streamMeta.parentId ? 'derived' : 'origin', parentId: msg.streamMeta.parentId,
          colorMode: msg.streamMeta.mode, inContext: true, committed: false,
          note: '按原来的要求补齐（配色与来源保持一致）', createdAt: nowTime(),
          tune: { stroke: 1.75, radius: 0.4, scale: 1, rotate: 0, flipX: false }, undoStack: [], redoStack: [],
        };
        state.icons.push(ic);
        msg.iconIds.push(ic.id);
        msg.streamMeta.passed += 1;
        state.focusedId = ic.id;
      }
      msg.streamMeta.refilled = true;
      msg.processes[1].state = 'ok';
      msg.processes[1].failure = '';
      msg.processes[1].status = `已完成 · ${msg.streamMeta.passed}/${msg.streamMeta.target} 通过`;
      msg.processes[1].result = `已按原要求补齐 ${deficit} 枚缺额，全部 ${msg.streamMeta.passed} 枚通过校验。`;
      msg.text = `已经按原来的要求补齐了缺少的 ${deficit} 个图标，一共 ${msg.streamMeta.passed} 个全部合格，之前的图标和来源都保持不变。`;
      recordDebugEntry({
        source: '补齐缺额',
        outcome: 'success',
        outcomeLabel: '成功',
        prompt: msg.streamMeta.origPrompt || '补齐缺额',
        task: 'refill_deficit',
        requested: deficit,
        accepted: deficit,
        rejected: 0,
        payloadPreview: { action: 'refill', colorMode: msg.streamMeta.mode, totalIcons: msg.iconIds },
      });
      notify({ type: 'toast', tone: 'mint', text: `已按原要求补齐 ${deficit} 个图标` });
      notify({ type: 'stream' });
    }

    /* ---------- 8 组验收情景 ---------- */
    const AC_META = {
      'AC08-01': { code: 'AC08-01', short: '连续创作与对比', title: '同一段对话自由换题与跨轮对比', desc: '全程没有「新创作」重开门槛；底部对比区原地向上推开展示 #A1-2 × #B1-3，上方历史对话和下方输入框全程可见可用。' },
      'AC08-02': { code: 'AC08-02', short: '聊完直接画新图', title: '先聊天再直接画全新图标', desc: '选中 #B1-3 问「这个适合小尺寸吗」时只给建议不画图；紧接着说「另画三个导航图标」，不用取消选中直接画出 3 个新图。' },
      'AC08-03': { code: 'AC08-03', short: '找回早期图标', title: '历史对话恢复与 @ 精准找回早期原图', desc: '18 个图标里最早 2 段可展开恢复；当前看着最新图时仍可用 @ 准确找到早期 #A1 并修改，原图和最新图都不被覆盖。' },
      'AC08-04': { code: 'AC08-04', short: '同名先确认', title: '边对比同名图标边对话澄清', desc: '原地推开对比区并排展示两张同名铃铛 #N1 与 #N2，上方对话先发澄清卡片不乱画；选定后沿用圆角和 2 个数量生成。' },
      'AC08-05': { code: 'AC08-05', short: '选数量与上限', title: '没说数量给点选 · 超过 4 个友好提醒', desc: '没说数量时在对话内点选 1–4 个（也可直接打字）；一次要 5 个时会提醒单轮上限 4 个并等待调整。' },
      'AC08-06': { code: 'AC08-06', short: '微调与撤销', title: '手动微调独立撤销 · 回原图另做一版', desc: '切到 #A1-1-T1 体验粗细/圆角/大小/旋转/翻转微调与撤销重做，并可展开来源回到 #A1。' },
      'AC08-07': { code: 'AC08-07', short: '边画边检与补齐', title: '多色流式校验 · 停止保留与补齐缺额', desc: '演示 4 个多色图标流式生成、第 3 个被拦下；可点停止保留前 2 个并保留「找回输入」，再一键补齐剩下 2 个。' },
      'AC08-08': { code: 'AC08-08', short: '跨批次多选入稿', title: '跨轮次多选入稿 · 与对比互不影响', desc: '保留 #A1-2 × #B1-3 对比同时跨轮勾选 #A1、#B1-3、#M1 待加入草稿；表达喜欢不自动入稿，确认弹窗支持修改显示名称与英文标识。' },
    };

    function runAcScenario(code) {
      if (state.activeSessionId !== 'sess-main') switchSession('sess-main');
      state.activeAc = AC_META[code] || null;
      if (code === 'AC08-01') {
        state.compareIds = ['A1-2', 'B1-3'];
        state.compareOpen = true;
        state.focusedId = 'B1-3';
        notify({ type: 'ac', code });
      } else if (code === 'AC08-02') {
        state.compareOpen = false;
        state.focusedId = 'B1-3';
        sendUserMessage('这个适合小尺寸吗？', { bypassBudget: true });
        timerIds.push(setTimeout(() => {
          sendUserMessage('不用管当前选中，另画三个无关的导航图标', { bypassBudget: true });
        }, 420));
        notify({ type: 'ac', code });
      } else if (code === 'AC08-03') {
        state.compareOpen = false;
        state.earlyCollapsed = false;
        const latest = state.icons[state.icons.length - 1];
        state.focusedId = latest.id;
        sendUserMessage('请找回最早的 @#A1 在右上角加一个星标圆点，出 1 个，保留原来的脉冲折线', {
          forceCount: 1, bypassBudget: true,
          refs: [{ id: 'A1', label: '安全盾牌', variant: '尖底脉冲版', archived: true }],
        });
        notify({ type: 'ac', code });
      } else if (code === 'AC08-04') {
        state.earlyCollapsed = false;
        state.compareIds = ['N1', 'N2'];
        state.compareOpen = true;
        state.composerRefs = [];
        sendUserMessage('把那张改圆一点，出两版', { bypassBudget: true });
        notify({ type: 'ac', code });
      } else if (code === 'AC08-05') {
        state.compareOpen = false;
        sendUserMessage('帮我画一套搜索图标', { bypassBudget: true });
        timerIds.push(setTimeout(() => {
          sendUserMessage('再帮我一次画 5 个设置图标', { bypassBudget: true });
        }, 380));
        notify({ type: 'ac', code });
      } else if (code === 'AC08-06') {
        state.focusedId = 'A1-1-T1';
        state.compareIds = ['A1-1-T1', 'A1-2'];
        state.compareOpen = false;
        notify({ type: 'toast', tone: 'info', text: '已选中手调版 #A1-1-T1：可在右侧展开微调或撤销，展开「图标来源」可回原图 #A1' });
        notify({ type: 'ac', code });
      } else if (code === 'AC08-07') {
        state.compareOpen = false;
        startStreamingDemo('multi');
        notify({ type: 'ac', code });
      } else if (code === 'AC08-08') {
        state.earlyCollapsed = false;
        state.compareIds = ['A1-2', 'B1-3'];
        state.draftPickIds = ['A1', 'B1-3', 'M1'].filter((id) => getIcon(id) && !getIcon(id).committed);
        state.compareOpen = true;
        sendUserMessage('对比看了下，挺喜欢这两个的', { bypassBudget: true });
        timerIds.push(setTimeout(() => {
          openCommitModal(state.draftPickIds);
        }, 480));
        notify({ type: 'ac', code });
      }
    }

    function dismissAc() { state.activeAc = null; notify({ type: 'ac' }); }

    function resetAll() {
      clearTimers();
      clearPersistedState();
      state = createInitialState();
      notify({ type: 'toast', tone: 'info', text: '已重置演示到初始 18 个图标状态' });
      notify({ type: 'reset' });
    }

    return {
      getState: () => state,
      getMetrics: () => computeContextMetrics(state),
      getIcon, getLineageChain, getChildren, getCommittedIcons,
      switchSession, createBlankSession,
      setModel, setEffort, toggleRuler, toggleDebugRecording, clearDebugLogs, selectDebugLog, setDraftStyle, toggleDraftRef,
      setEarlyCollapsed, expandEarlyHistory, dismissRestoredNotice, simulateReloadRestore,
      setFocused, toggleCompare, setCompareOpen, setCompareBg, setCompareSize,
      toggleDraftPick, clearDraftPicks, addComposerRef, removeComposerRef, setColorMode,
      toggleProcess, createTunedCopy, applyTune, rotateIcon, flipIcon, undoTune, redoTune, downloadIconSvg,
      triggerLocalRefine, openCommitModal, removeFromCommitModal, closeCommitModal,
      confirmCommit, confirmBatchCommit, sendUserMessage, resolveDecision,
      startStreamingDemo, stopStreaming, refillDeficit, runAcScenario, dismissAc, resetAll,
      AC_META, MODEL_OPTIONS, EFFORT_OPTIONS,
    };
  }

  /* ---------- 5. 主题与共享界面片段 ---------- */
  function initThemeControls() {
    const savedTheme = localStorage.getItem('rinova_demo_theme') || 'theme-slate';
    const savedInvert = localStorage.getItem('rinova_demo_invert') === '1';
    applyTheme(savedTheme, savedInvert);
  }

  function applyTheme(themeClass, invert) {
    const html = document.documentElement;
    html.classList.remove('theme-slate', 'theme-terracotta', 'theme-sage');
    html.classList.add(themeClass || 'theme-slate');
    html.classList.toggle('invert', !!invert);
    localStorage.setItem('rinova_demo_theme', themeClass || 'theme-slate');
    localStorage.setItem('rinova_demo_invert', invert ? '1' : '0');

    document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.themeBtn === themeClass);
    });
    const invBtn = document.querySelector('[data-invert-btn]');
    if (invBtn) invBtn.textContent = invert ? '浅色外观' : '深色外观';
  }

  function renderDotMatrixR() {
    return `<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="2" y="2" width="3" height="3" fill="var(--accent)"/>
      <rect x="6" y="2" width="3" height="3" fill="var(--accent)"/>
      <rect x="10" y="2" width="3" height="3" fill="var(--accent)"/>
      <rect x="2" y="6" width="3" height="3" fill="var(--accent)"/>
      <rect x="14" y="6" width="3" height="3" fill="var(--accent)"/>
      <rect x="2" y="10" width="3" height="3" fill="var(--accent)"/>
      <rect x="6" y="10" width="3" height="3" fill="var(--accent)"/>
      <rect x="10" y="10" width="3" height="3" fill="var(--accent)"/>
      <rect x="2" y="14" width="3" height="3" fill="var(--accent)"/>
      <rect x="10" y="14" width="3" height="3" fill="var(--accent)"/>
      <rect x="14" y="14" width="3" height="3" fill="var(--accent)"/>
    </svg>`;
  }

  function renderReviewBar() {
    const acs = [
      ['AC08-01', '1 连续创作'],
      ['AC08-02', '2 聊完画新图'],
      ['AC08-03', '3 找回早期图'],
      ['AC08-04', '4 同名确认'],
      ['AC08-05', '5 数量与上限'],
      ['AC08-06', '6 微调撤销'],
      ['AC08-07', '7 边画边检'],
      ['AC08-08', '8 多选入稿'],
    ];
    return `
      <div class="review-bar" role="region" aria-label="演示快捷控台">
        <div class="review-group">
          <strong style="font-size:12px;color:var(--ink)">第八期交互演示 · 时间线版</strong>
        </div>
        <span class="review-divider" aria-hidden="true"></span>
        <div class="ac-strip" role="group" aria-label="快捷场景体验">
          <span class="ac-label">场景</span>
          ${acs.map(([c, label]) => `<button type="button" class="ac-pill" data-ac="${c}" title="${c}">${label}</button>`).join('')}
        </div>
        <span class="review-spacer"></span>
        <div class="review-group">
          <button type="button" class="review-btn" data-sim-restore title="模拟重新打开页面并恢复上次会话">模拟恢复</button>
          <div class="theme-dots" role="group" aria-label="切换主题色">
            <button type="button" class="theme-dot" data-theme-btn="theme-slate" title="雾蓝石青"><span style="background:#33599a"></span></button>
            <button type="button" class="theme-dot" data-theme-btn="theme-terracotta" title="陶土柔砂"><span style="background:#ac4933"></span></button>
            <button type="button" class="theme-dot" data-theme-btn="theme-sage" title="鼠尾草玉"><span style="background:#2e6b5b"></span></button>
          </div>
          <button type="button" class="review-btn" data-invert-btn>深色外观</button>
          <button type="button" class="review-btn" data-reset-demo>重置</button>
        </div>
      </div>
    `;
  }

  function renderMasthead(state, extraHtml) {
    const committed = state.draftCommittedCount;
    return `
      <header class="app-masthead">
        <div class="brand-cluster">
          <span class="brand-mark">${renderDotMatrixR()}<span>Rinova Iconfont</span></span>
          <span class="brand-sep">/</span>
          <span class="project-crumb">
            <strong>${state.projectName}</strong>
            <span class="mono" style="font-size:11px;color:var(--ink-3)">线上 ${state.publishedVersion}</span>
          </span>
        </div>
        <div class="mast-actions">
          ${extraHtml || ''}
          <button type="button" class="draft-box-btn" data-open-draft-summary title="仅确认后才会保存进项目草稿">
            <span>草稿</span>
            <span class="draft-count ${committed > 0 ? 'has-items' : ''}">${committed}</span>
          </button>
        </div>
      </header>
    `;
  }

  /* 第七期正式定稿：内联精密标尺上下文窗口（严格 5 项核心信息 + 双向悬停/聚焦联动 + 单行压缩/超限说明） */
  function renderInlineRuler(state) {
    const m = computeContextMetrics(state);
    const badge = m.over
      ? '超限 ' + Math.max(101, Math.round(100 * m.load)) + '%'
      : percentLabel(m.ratio);
    const share = m.ratio > 0 && m.ratio < 0.01 ? '不足 1%' : percentLabel(m.ratio);

    const rows = [
      {
        key: 'instructions', sw: 'inst', name: '指令与工具',
        val: tokenLabel(m.instructions), exact: exactTokens(m.instructions),
        pct: percentLabel(m.instructions / m.total), alert: false,
      },
      {
        key: 'conversation', sw: m.alert ? 'over' : 'conv', name: '当前对话',
        val: tokenLabel(m.conversation), exact: exactTokens(m.conversation),
        pct: percentLabel(m.conversation / m.total), alert: false,
      },
      {
        key: 'reserve', sw: 'reserve', name: `输出预留（${m.effortLabel}）`,
        val: tokenLabel(m.reserve), exact: exactTokens(m.reserve),
        pct: percentLabel(m.reserve / m.total), alert: false,
      },
      m.over
        ? {
            key: 'free', sw: 'over', name: '超出额度',
            val: '-' + tokenLabel(-m.remaining), exact: '超出 ' + exactTokens(-m.remaining),
            pct: '超限', alert: true,
          }
        : {
            key: 'free', sw: 'free', name: '预计剩余',
            val: tokenLabel(m.remaining), exact: exactTokens(m.remaining),
            pct: percentLabel(m.remaining / m.total), alert: m.alert,
          },
    ];

    const miniInst = Math.min(100, m.widths.instructions);
    const miniConv = Math.min(100 - miniInst, m.widths.conversation);
    const miniRes = Math.min(100 - miniInst - miniConv, m.widths.reserve);

    return `
      <section class="inline-ruler-dock tone-${m.tone} ${state.rulerOpen ? 'is-open' : ''}" role="region" aria-label="上下文窗口">
        <button type="button" class="dock-trigger" data-toggle-ruler aria-expanded="${state.rulerOpen}" title="展开或收起上下文窗口（Esc 收起）">
          <span class="mini-vernier" aria-hidden="true">
            <i style="width:${miniInst.toFixed(1)}%;background:var(--seg-inst)"></i>
            <i style="width:${miniConv.toFixed(1)}%;background:${m.tone === 'normal' ? 'var(--seg-conv)' : 'var(--danger)'}"></i>
            <i style="width:${miniRes.toFixed(1)}%;background:var(--seg-reserve);opacity:.65"></i>
          </span>
          <span class="dock-trigger-main">
            <span class="dock-trigger-title">上下文</span>
            <span class="dock-trigger-ratio">${tokenLabel(m.used)} / ${tokenLabel(m.total)}</span>
          </span>
          <span class="dock-trigger-pct">${badge}</span>
          <span class="dock-trigger-toggle">${state.rulerOpen ? '收起' : '展开'}${CHEVRON_SVG}</span>
        </button>
        <div class="dock-expand">
          <div class="dock-expand-inner">
            <div class="dock-content" data-context-panel>
              <dl class="kpi-strip">
                <div class="kpi-cell">
                  <dt class="kpi-label">预计已用</dt>
                  <dd class="kpi-val is-accent" title="${exactTokens(m.used)}">${tokenLabel(m.used)}<span class="kpi-sub">${share}</span></dd>
                </div>
                <div class="kpi-cell">
                  <dt class="kpi-label">总容量</dt>
                  <dd class="kpi-val" title="${exactTokens(m.total)} · ${m.model.provider}">${tokenLabel(m.total)}<span class="kpi-sub" title="${m.model.displayName}">${m.model.displayName}</span></dd>
                </div>
                <div class="kpi-cell">
                  <dt class="kpi-label">${m.over ? '预计剩余（超限）' : '预计剩余'}</dt>
                  <dd class="kpi-val ${m.alert ? 'is-alert' : ''}" title="${m.over ? '超出 ' + exactTokens(-m.remaining) : exactTokens(m.remaining)}">${m.over ? '-' + tokenLabel(-m.remaining) : tokenLabel(m.remaining)}<span class="kpi-sub">tokens</span></dd>
                </div>
              </dl>

              <div class="ruler-section">
                <div class="ruler-scale" aria-hidden="true">
                  <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>${m.over ? '>100%' : '100%'}</span>
                </div>
                <div class="ruler-track ${m.alert ? 'is-alert' : ''}" role="img" aria-label="上下文精密标尺">
                  <div class="ruler-seg seg-inst" data-hl="instructions" style="width:${m.widths.instructions.toFixed(2)}%" title="指令与工具：${exactTokens(m.instructions)}"></div>
                  <div class="ruler-seg seg-conv" data-hl="conversation" style="width:${m.widths.conversation.toFixed(2)}%" title="当前对话：${exactTokens(m.conversation)}"></div>
                  <div class="ruler-seg seg-reserve" data-hl="reserve" style="width:${m.widths.reserve.toFixed(2)}%" title="输出预留（${m.effortLabel}）：${exactTokens(m.reserve)}"></div>
                  ${m.over
                    ? `<div class="ruler-seg seg-overflow" data-hl="free" style="width:6%" title="超出额度：${exactTokens(-m.remaining)}"></div>`
                    : `<div class="ruler-seg seg-free" data-hl="free" title="预计剩余：${exactTokens(m.remaining)}"></div>`}
                  ${m.over ? '' : '<span class="ruler-tick t25"></span><span class="ruler-tick t50"></span><span class="ruler-tick t75"></span>'}
                </div>
              </div>

              <div class="breakdown-list" role="list" aria-label="占用明细">
                ${rows.map((r) => `
                  <div class="breakdown-row ${r.alert ? 'is-alert' : ''}" role="listitem" tabindex="0" data-hl="${r.key}" title="${r.exact}">
                    <i class="sw ${r.sw}" aria-hidden="true"></i>
                    <span>${r.name}</span>
                    <b class="bd-tok">${r.val}</b>
                    <small class="bd-pct">${r.pct}</small>
                  </div>
                `).join('')}
              </div>

              ${state.compressed ? '<p class="compress-note">部分历史对话已压缩</p>' : ''}
              ${m.blocked ? `
                <p class="overflow-note" role="status">
                  <span>预计需要 ${tokenLabel(m.need)}，超出容量 ${tokenLabel(m.total)}，发送前已拦截，未降档或删减需求。</span>
                  <span>可换用容量更大的模型，或降低推理强度。</span>
                </p>
              ` : ''}
            </div>
          </div>
        </div>
      </section>
    `;
  }

  /* 共用输入栏底部工具条：极简右对齐「模型 + 推理强度 + 发送/停止」，去掉 ＋、@ 按钮与单色多色切换 */
  function renderComposerToolbar(state, compact) {
    const metrics = computeContextMetrics(state);
    const isStreaming = !!state.streaming;
    return `
      <div class="composer-toolbar">
        <div class="composer-tools-right">
          <label class="ctrl-select-wrap" title="切换模型（实时联动上下文容量）">
            ${compact ? '' : '<span>模型</span>'}
            <select class="ctrl-select" data-model-select aria-label="选择模型">
              ${MODEL_OPTIONS.map((m) => `<option value="${m.key}" ${m.key === state.modelKey ? 'selected' : ''}>${m.displayName}${m.isDefault ? ' · 默认' : ''} (${tokenLabel(m.capacity)})</option>`).join('')}
            </select>
          </label>
          <label class="ctrl-select-wrap" title="推理强度会影响输出预留空间">
            <span>推理强度</span>
            <select class="ctrl-select" data-effort-select aria-label="推理强度">
              ${EFFORT_OPTIONS.map((e) => `<option value="${e.value}" ${e.value === state.effort ? 'selected' : ''}>${e.label}</option>`).join('')}
            </select>
          </label>
          ${isStreaming
            ? `<button type="button" class="btn btn-sm btn-danger" data-stop-stream="${state.streaming.msgId}">■ 停止</button>`
            : metrics.blocked
              ? `<button type="button" class="btn btn-sm btn-danger" data-send-msg title="超出模型容量，点击查看上下文说明">已阻断</button>`
              : `<button type="button" class="btn btn-sm btn-primary" data-send-msg>发送</button>`}
        </div>
      </div>
    `;
  }

  /* 将用户消息正文中的 @图标#ID 渲染为行内可点击核对标签，不额外在气泡下方堆芯片 */
  function renderMessageWithInlineRefs(text, engine) {
    const safe = String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return safe.replace(/@([^\s@#]*)#([A-Za-z0-9-]+)/g, (match, namePart, id) => {
      const ic = engine.getIcon(id);
      if (!ic) return `<span class="inline-ref" style="color:var(--danger);border-color:var(--danger)">${match}</span>`;
      return `<button type="button" class="inline-ref ${!ic.inContext ? 'is-archived' : ''}" data-click-ref="${ic.id}" title="点击定位到 ${ic.name} #${ic.id}">${renderIconSvg(ic, 13)}<span>@${namePart || ic.name}#${ic.id}</span></button>`;
    });
  }

  /* 第七期正式定稿：思考与工具记录独立折叠条（严格还原 AiProcessItem） */
  function renderProcessCards(msg) {
    if (!msg.processes || !msg.processes.length) return '';
    return msg.processes.map((p) => {
      const isThinking = p.type === 'thinking';
      const cls = [
        'proc-item',
        isThinking ? 'is-thinking' : 'is-tool',
        p.state === 'error' ? 'state-error' : '',
        p.state === 'warn' ? 'state-warn' : '',
        p.open ? 'is-open' : '',
      ].filter(Boolean).join(' ');

      const bodyHtml = isThinking
        ? (p.summary
          ? `<div class="proc-summary">${p.summary}</div>`
          : `<div class="proc-empty">本段思考无公开说明，仅记录真实状态。</div>`)
        : `<dl class="proc-kv">
            <dt>调用标识</dt><dd class="mono">${p.codeName || 'tool_call'}</dd>
            <dt>调用参数</dt><dd><pre>${JSON.stringify(p.params || {}, null, 2)}</pre></dd>
            ${p.command ? `<dt>执行命令</dt><dd><pre>${p.command}</pre></dd>` : ''}
            ${p.failure ? `<dt>失败原因</dt><dd style="color:var(--danger)">${p.failure}</dd>` : ''}
            ${p.result ? `<dt>返回结果</dt><dd>${p.result}</dd>` : ''}
          </dl>`;

      return `
        <div class="${cls}">
          <button type="button" class="proc-head" data-toggle-proc="${msg.id}::${p.id}" aria-expanded="${!!p.open}">
            <span class="proc-tag">${isThinking ? '思考' : '工具'}</span>
            <span class="proc-title">${p.title}</span>
            <span class="proc-status">
              ${p.state === 'running' ? '<span class="pulse-sq" aria-hidden="true"></span>' : ''}
              ${p.status}
            </span>
            <span class="proc-chev">${CHEVRON_SVG}</span>
          </button>
          <div class="proc-body" ${p.open ? '' : 'hidden'}>${bodyHtml}</div>
        </div>
      `;
    }).join('');
  }

  /* 明确入稿二次确认弹窗（补齐现行产品：显示名称 + 英文标识 + 历史标识复用确认） */
  function renderCommitModal(state, engine) {
    const ids = (state.modalCommitIds && state.modalCommitIds.length)
      ? state.modalCommitIds
      : (state.modalCommitId ? [state.modalCommitId] : []);
    const icons = ids.map((id) => engine.getIcon(id)).filter(Boolean);
    if (!icons.length) return `<div class="modal-mask" hidden></div>`;

    const isBatch = icons.length > 1;
    return `
      <div class="modal-mask" role="dialog" aria-modal="true" aria-labelledby="commit-title">
        <div class="modal-box" style="width:min(600px, 100%)">
          <div class="modal-head">
            <span id="commit-title">${isBatch ? `加入草稿（${icons.length} 个）` : '加入草稿'}</span>
            <button type="button" class="btn btn-sm" data-close-commit>取消</button>
          </div>
          <div class="modal-body" style="max-height:64vh;overflow-y:auto">
            <div style="font-size:12.5px;color:var(--ink-2)">
              写入 <strong>${state.projectName}</strong> 草稿，不影响线上版本 <span class="mono">${state.publishedVersion}</span>。
            </div>
            <div style="display:flex;flex-direction:column;gap:10px">
              ${icons.map((ic) => {
                const defaultSlug = `ic-${ic.id.toLowerCase()}-${ic.glyph.split('-')[0]}`;
                return `
                  <div class="commit-preview-row" data-commit-entry="${ic.id}" style="padding:10px 12px;align-items:flex-start">
                    <div class="commit-icon-box icon-canvas" style="width:52px;height:52px">${renderIconSvg(ic, 32)}</div>
                    <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:6px">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                        <div style="font-weight:600;font-size:12.5px">
                          <span class="mono" style="color:var(--accent)">#${ic.id}</span>
                          <span style="font-weight:400;font-size:11.5px;color:var(--ink-3)"> · ${ic.variant}</span>
                        </div>
                        ${icons.length > 1 ? `<button type="button" class="btn btn-sm" data-drop-modal-icon="${ic.id}">移除</button>` : ''}
                      </div>
                      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                        <label style="font-size:11px;color:var(--ink-2)">显示名称
                          <input type="text" class="commit-name-item" data-name-for="${ic.id}" value="${ic.name}" style="width:100%;height:30px;margin-top:3px;padding:0 8px;border:1px solid var(--line-strong);background:var(--bg);font-size:12px">
                        </label>
                        <label style="font-size:11px;color:var(--ink-2)">英文标识
                          <input type="text" class="commit-slug-item" data-slug-for="${ic.id}" value="${defaultSlug}" placeholder="如 ic-shield" style="width:100%;height:30px;margin-top:3px;padding:0 8px;border:1px solid var(--line-strong);background:var(--bg);font-family:var(--mono);font-size:12px">
                        </label>
                      </div>
                      <label class="slug-reuse-warn" data-reuse-for="${ic.id}" hidden style="font-size:11.5px;color:var(--warn);display:flex;align-items:center;gap:6px;padding:4px 7px;border:1px solid var(--warn);background:var(--warn-soft)">
                        <input type="checkbox" class="slug-reuse-chk" data-reuse-chk="${ic.id}">
                        <span>该标识曾被历史图标使用，勾选确认复用</span>
                      </label>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
          <div class="modal-foot" style="justify-content:flex-end">
            <div style="display:flex;gap:8px">
              <button type="button" class="btn" data-close-commit>取消</button>
              <button type="button" class="btn btn-primary" data-confirm-batch-commit>确认加入${isBatch ? `（${icons.length}）` : ''}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /* 右侧面板内嵌 Debug 诊断视图（还原现行产品 AiDebugPanel.vue 结构） */
  function renderDebugPanelContent(state) {
    if (!state.debugRecording) {
      return `
        <div class="dbg-off">
          <p>Debug 记录已关闭。开启后将从下一次发送起保留请求链路、耗时步骤与公开输出结构，关闭即清空。</p>
          <button type="button" class="btn btn-sm btn-primary" data-toggle-debug-rec>开启 Debug 记录</button>
        </div>
      `;
    }
    const logs = state.debugLogs || [];
    const current = state.selectedDebugSeq
      ? logs.find((r) => r.sequence === state.selectedDebugSeq) || logs[0]
      : logs[0];
    const m = computeContextMetrics(state);

    return `
      <div class="dbg-wrap">
        <div class="dbg-bar">
          <span class="dbg-live"><i aria-hidden="true"></i>记录中（${logs.length}/30）</span>
          <div style="display:inline-flex;gap:5px">
            <button type="button" class="btn btn-sm" data-clear-debug ${logs.length ? '' : 'disabled'}>清空</button>
            <button type="button" class="btn btn-sm" data-toggle-debug-rec>关闭</button>
          </div>
        </div>

        <div class="dbg-env">
          <span>${m.model.displayName}</span>
          <span>推理：${m.effortLabel}</span>
          <span>上下文 ${tokenLabel(m.used)}/${tokenLabel(m.total)}</span>
        </div>

        ${!current ? `
          <div class="dbg-empty">暂无请求日志。发送任意对话后，这里会实时记录请求链路与公开输出。</div>
        ` : `
          <label class="dbg-select-row">
            <span>请求</span>
            <select data-debug-select aria-label="选择请求诊断">
              <option value="0" ${state.selectedDebugSeq === 0 ? 'selected' : ''}>跟随最新请求</option>
              ${logs.map((r) => `
                <option value="${r.sequence}" ${state.selectedDebugSeq === r.sequence ? 'selected' : ''}>
                  #${r.sequence} · ${r.time} · ${r.source} · ${r.outcomeLabel}
                </option>
              `).join('')}
            </select>
          </label>

          <div class="dbg-summary-card">
            <div class="dbg-summary-top">
              <strong class="${current.outcome === 'invalid' ? 'is-err' : ''}">#${current.sequence} · ${current.outcomeLabel}</strong>
              <span class="mono">+${current.elapsedMs} ms · HTTP ${current.http}</span>
            </div>
            <div class="mono dbg-id">${current.id} · ${current.model} · ${current.effort}</div>
            <div class="dbg-counts">
              <span>候选 ${current.accepted}/${current.requested}</span>
              <span>拒收 ${current.rejected}</span>
              <span>入 ${tokenLabel(current.inputTokens)} / 出 ${tokenLabel(current.outputTokens)}</span>
            </div>
            ${current.issue ? `<div class="dbg-issue">${current.issue}</div>` : ''}
          </div>

          <ol class="dbg-steps">
            ${current.steps.map((s) => `
              <li>
                <span class="mono">+${s.at} ms</span>
                <div><strong>${s.phase}</strong><small>${s.detail}</small></div>
              </li>
            `).join('')}
          </ol>

          <details class="dbg-evidence">
            <summary>提交内容与结构化输出</summary>
            <pre>${JSON.stringify({ prompt: current.prompt, output: current.payloadPreview }, null, 2)}</pre>
          </details>
        `}
      </div>
    `;
  }

  function renderDecisionCard(msg, engine) {
    const d = msg.decision;
    if (!d) return '';
    if (d.resolved) {
      return `<div class="decision-card"><span class="tag tag-mint">已确认</span> <span style="font-size:12px;margin-left:6px;color:var(--ink-2)">${d.chosenLabel}</span></div>`;
    }
    if (d.kind === 'quantity') {
      return `
        <div class="decision-card">
          <div class="decision-title">选择数量（1–4 个，或直接输入）</div>
          <div class="decision-actions">
            ${[1, 2, 3, 4].map((n) => `<button type="button" class="qty-btn" data-resolve-qty="${msg.id}::${n}">${n} 个</button>`).join('')}
          </div>
        </div>
      `;
    }
    if (d.kind === 'overlimit') {
      return `
        <div class="decision-card is-warn">
          <div class="decision-title">单轮最多生成 4 个</div>
          <div class="decision-actions">
            <button type="button" class="btn btn-sm btn-primary" data-resolve-over="${msg.id}::4">画 4 个</button>
            <button type="button" class="btn btn-sm" data-resolve-over="${msg.id}::2">画 2 个</button>
          </div>
        </div>
      `;
    }
    if (d.kind === 'clarify') {
      return `
        <div class="decision-card is-warn">
          <div class="decision-title">选择目标图标（按「${d.requirement}」出 ${d.count} 个）</div>
          <div class="clarify-grid">
            ${d.candidates.map((cid) => {
              const ic = engine.getIcon(cid);
              if (!ic) return '';
              return `
                <button type="button" class="clarify-opt" data-resolve-clarify="${msg.id}::${ic.id}">
                  <span class="at-item-thumb icon-canvas">${renderIconSvg(ic, 24)}</span>
                  <span style="min-width:0;flex:1">
                    <strong style="display:block;font-size:12px">${ic.name} <span class="mono" style="color:var(--accent)">#${ic.id}</span></strong>
                    <span style="display:block;font-size:11px;color:var(--ink-3)">${ic.variant} · 第 ${ic.batch} 轮</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
          <div class="decision-actions">
            <button type="button" class="btn btn-sm" data-simulate-broken-ref>模拟引用失效</button>
          </div>
        </div>
      `;
    }
    if (d.kind === 'broken-ref') {
      return `
        <div class="decision-card is-danger">
          <div class="decision-title">目标不可读</div>
          <div style="font-size:12px;color:var(--ink-2)">输入 @ 重新选择可用图标，或直接描述新需求。</div>
        </div>
      `;
    }
    return '';
  }

  function renderStreamControls(msg) {
    const sm = msg.streamMeta;
    if (!sm) return '';
    const deficit = sm.target - sm.passed;
    return `
      <div class="decision-card ${sm.failed ? 'is-danger' : ''}">
        <div class="decision-title">
          <span>绘制进度：已合格 ${sm.passed} / 目标 ${sm.target} 个</span>
          ${sm.failed ? '<span class="tag tag-danger">1 个未通过检查</span>' : ''}
        </div>
        ${sm.failReason ? `<div style="font-size:11.5px;color:var(--danger);margin-bottom:6px">${sm.failReason}</div>` : ''}
        <div class="decision-actions">
          ${sm.active ? `<button type="button" class="btn btn-sm btn-danger" data-stop-stream="${msg.id}">停止绘制（留住已画好的 ${sm.passed} 个）</button>` : ''}
          ${(!sm.active && deficit > 0) ? `<button type="button" class="btn btn-sm btn-primary" data-refill-stream="${msg.id}">按原要求补齐剩下 ${deficit} 个</button>` : ''}
          ${(!sm.active && deficit === 0) ? '<span class="tag tag-mint">已全部补齐并通过检查</span>' : ''}
        </div>
      </div>
    `;
  }

  function renderAtPickerList(icons, query, activeIdx) {
    const q = (query || '').trim().toLowerCase();
    const list = icons.filter((ic) => {
      if (!q) return true;
      return (
        ic.id.toLowerCase().includes(q) ||
        ic.name.toLowerCase().includes(q) ||
        ic.variant.toLowerCase().includes(q) ||
        ic.topic.toLowerCase().includes(q) ||
        (ic.kind === 'tuned' && '手调'.includes(q)) ||
        (!ic.inContext && '早期'.includes(q))
      );
    });
    if (!list.length) {
      return `<div style="padding:14px;text-align:center;color:var(--ink-3);font-size:12px">没有匹配的图标</div>`;
    }
    const safeIdx = Math.max(0, Math.min(activeIdx || 0, list.length - 1));
    return list.map((ic, idx) => `
      <button type="button" class="at-item ${idx === safeIdx ? 'is-focused' : ''}" data-pick-at="${ic.id}">
        <span class="at-item-thumb icon-canvas">${renderIconSvg(ic, 24)}</span>
        <span class="at-item-info">
          <span class="at-item-top">
            <span>${ic.name}</span>
            <span class="mono" style="color:var(--accent)">#${ic.id}</span>
            <span class="tag tag-mono">第${ic.batch}轮</span>
            ${ic.kind === 'tuned' ? '<span class="tag tag-accent">手调</span>' : ''}
            ${!ic.inContext ? '<span class="tag tag-warn">早期</span>' : ''}
          </span>
          <span class="at-item-sub">${ic.variant}</span>
        </span>
      </button>
    `).join('');
  }

  function showToast(text, tone) {
    let stack = document.getElementById('rinova-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'rinova-toast-stack';
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    const el = document.createElement('div');
    el.className = `toast-item ${tone ? 'is-' + tone : ''}`;
    el.textContent = text;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3400);
  }

  /* ---------- 6. 通用事件代理（输入框内直接 @ 检索插入 + 第七期标尺双向联动） ---------- */
  function bindSharedDelegation(root, engine, opts) {
    const onAfter = (opts && opts.onAfter) || function () {};
    let atOpen = false;
    let atQuery = '';
    let atIndex = 0;

    function refreshAtList() {
      const pop = root.querySelector('.at-popover');
      if (!pop) return;
      const list = pop.querySelector('.at-list');
      const hint = pop.querySelector('.at-query-hint');
      if (hint) hint.textContent = atQuery ? `搜索「${atQuery}」` : '继续打字可搜索 · ↑↓ 选择 · Enter 插入';
      if (list) list.innerHTML = renderAtPickerList(engine.getState().icons, atQuery, atIndex);
    }

    function openAt(query) {
      const pop = root.querySelector('.at-popover');
      if (!pop) return;
      atOpen = true;
      atQuery = query || '';
      atIndex = 0;
      pop.hidden = false;
      refreshAtList();
    }

    function closeAt() {
      const pop = root.querySelector('.at-popover');
      atOpen = false;
      atQuery = '';
      atIndex = 0;
      if (pop) pop.hidden = true;
    }

    function insertAtTokenIntoTextarea(iconId) {
      const ic = engine.getIcon(iconId);
      const ta = root.querySelector('.composer-textarea');
      if (!ic || !ta) return;
      const token = `@${ic.name}#${ic.id} `;
      const pos = ta.selectionStart ?? ta.value.length;
      const before = ta.value.slice(0, pos);
      const after = ta.value.slice(pos);
      const replacedBefore = /@[^\s@]*$/.test(before)
        ? before.replace(/@[^\s@]*$/, token)
        : (before && !/\s$/.test(before) ? before + ' ' : before) + token;
      ta.value = replacedBefore + after;
      engine.getState().composerText = ta.value;
      closeAt();
      ta.focus();
      const newPos = replacedBefore.length;
      ta.setSelectionRange(newPos, newPos);
    }

    // 第七期定稿：标尺分段与占用明细双向悬停/聚焦高亮（原位改 class，零 DOM 重建）
    function applyRulerHighlight(panel, key) {
      if (!panel) return;
      const track = panel.querySelector('.ruler-track');
      if (track) track.classList.toggle('has-hl', !!key);
      panel.querySelectorAll('[data-hl]').forEach((el) => {
        el.classList.toggle('is-hl', !!key && el.dataset.hl === key);
      });
    }

    root.addEventListener('mousemove', (e) => {
      if (!e.movementX && !e.movementY) return;
      const hlEl = e.target.closest('[data-hl]');
      if (!hlEl) return;
      applyRulerHighlight(hlEl.closest('[data-context-panel]'), hlEl.dataset.hl);
    });

    root.addEventListener('focusin', (e) => {
      const hlEl = e.target.closest('[data-hl]');
      if (!hlEl) return;
      applyRulerHighlight(hlEl.closest('[data-context-panel]'), hlEl.dataset.hl);
    });

    root.addEventListener('mouseout', (e) => {
      const panel = e.target.closest('[data-context-panel]');
      if (!panel) return;
      if (!e.relatedTarget || !panel.contains(e.relatedTarget)) applyRulerHighlight(panel, '');
    });

    root.addEventListener('focusout', (e) => {
      const panel = e.target.closest('[data-context-panel]');
      if (!panel) return;
      if (!e.relatedTarget || !panel.contains(e.relatedTarget)) applyRulerHighlight(panel, '');
    });

    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t.hasAttribute('data-model-select')) engine.setModel(t.value);
      else if (t.hasAttribute('data-effort-select')) engine.setEffort(t.value);
      else if (t.hasAttribute('data-debug-select')) engine.selectDebugLog(t.value);
    });

    root.addEventListener('click', (e) => {
      const t = e.target;
      const btn = t.closest('[data-ac],[data-theme-btn],[data-invert-btn],[data-reset-demo],[data-sim-restore],[data-switch-session],[data-new-session],[data-expand-early],[data-collapse-early],[data-dismiss-restore],[data-toggle-ruler],[data-toggle-debug-rec],[data-clear-debug],[data-toggle-proc],[data-close-at],[data-pick-at],[data-recover-prompt],[data-click-ref],[data-send-msg],[data-resolve-qty],[data-resolve-over],[data-resolve-clarify],[data-simulate-broken-ref],[data-stop-stream],[data-refill-stream],[data-toggle-draft-pick],[data-clear-draft-picks],[data-open-batch-commit],[data-open-commit],[data-drop-modal-icon],[data-close-commit],[data-confirm-commit],[data-confirm-batch-commit],[data-dismiss-ac],[data-open-draft-summary],[data-focus-icon],[data-toggle-compare],[data-open-compare],[data-close-compare],[data-compare-bg],[data-compare-size],[data-quick-refine],[data-rotate-icon],[data-flip-icon],[data-download-svg],[data-undo-tune],[data-redo-tune],[data-create-tune]');
      if (!btn) {
        if (atOpen && !t.closest('.at-popover') && !t.classList.contains('composer-textarea')) closeAt();
        return;
      }

      if (btn.dataset.ac) { engine.runAcScenario(btn.dataset.ac); return; }
      if (btn.dataset.switchSession) { engine.switchSession(btn.dataset.switchSession); return; }
      if (btn.hasAttribute('data-new-session')) { engine.createBlankSession(); return; }
      if (btn.dataset.themeBtn) { applyTheme(btn.dataset.themeBtn, document.documentElement.classList.contains('invert')); return; }
      if (btn.hasAttribute('data-invert-btn')) {
        const curTheme = ['theme-slate', 'theme-terracotta', 'theme-sage'].find((c) => document.documentElement.classList.contains(c)) || 'theme-slate';
        applyTheme(curTheme, !document.documentElement.classList.contains('invert'));
        return;
      }
      if (btn.hasAttribute('data-reset-demo')) { engine.resetAll(); return; }
      if (btn.hasAttribute('data-sim-restore')) { engine.simulateReloadRestore(); return; }
      if (btn.hasAttribute('data-expand-early')) { engine.expandEarlyHistory(); return; }
      if (btn.hasAttribute('data-collapse-early')) { engine.setEarlyCollapsed(true); return; }
      if (btn.hasAttribute('data-dismiss-restore')) { engine.dismissRestoredNotice(); return; }
      if (btn.hasAttribute('data-toggle-ruler')) { engine.toggleRuler(); return; }
      if (btn.hasAttribute('data-toggle-debug-rec')) { engine.toggleDebugRecording(); return; }
      if (btn.hasAttribute('data-clear-debug')) { engine.clearDebugLogs(); return; }
      if (btn.dataset.toggleProc) {
        const [mid, pid] = btn.dataset.toggleProc.split('::');
        engine.toggleProcess(mid, pid);
        return;
      }
      if (btn.hasAttribute('data-close-at')) { closeAt(); return; }
      if (btn.dataset.pickAt) { insertAtTokenIntoTextarea(btn.dataset.pickAt); return; }
      if (btn.hasAttribute('data-recover-prompt')) {
        const ta = root.querySelector('.composer-textarea');
        const p = engine.getState().lastStoppedPrompt;
        if (ta && p) {
          ta.value = p;
          engine.getState().composerText = p;
          engine.getState().lastStoppedPrompt = '';
          ta.focus();
          showToast('已找回上次输入', 'info');
        }
        return;
      }
      if (btn.dataset.clickRef) {
        const id = btn.dataset.clickRef;
        engine.setFocused(id);
        onAfter('locate', id);
        return;
      }
      if (btn.hasAttribute('data-send-msg')) {
        const metrics = engine.getMetrics();
        if (metrics.blocked) {
          if (!engine.getState().rulerOpen) engine.toggleRuler();
          showToast(`超出模型容量 ${tokenLabel(metrics.total)}，已展开上下文说明`, 'danger');
          return;
        }
        const ta = root.querySelector('.composer-textarea');
        if (ta && ta.value.trim()) {
          closeAt();
          engine.sendUserMessage(ta.value);
          ta.value = '';
        }
        return;
      }
      if (btn.dataset.resolveQty) { const [mid, cnt] = btn.dataset.resolveQty.split('::'); engine.resolveDecision(mid, { count: Number(cnt) }); return; }
      if (btn.dataset.resolveOver) { const [mid, cnt] = btn.dataset.resolveOver.split('::'); engine.resolveDecision(mid, { count: Number(cnt) }); return; }
      if (btn.dataset.resolveClarify) { const [mid, cid] = btn.dataset.resolveClarify.split('::'); engine.resolveDecision(mid, { iconId: cid }); return; }
      if (btn.hasAttribute('data-simulate-broken-ref')) { engine.sendUserMessage('修改失效引用 @#X99，帮我加粗线条', { bypassBudget: true }); return; }
      if (btn.dataset.stopStream) { engine.stopStreaming(btn.dataset.stopStream); return; }
      if (btn.dataset.refillStream) { engine.refillDeficit(btn.dataset.refillStream); return; }
      if (btn.dataset.toggleDraftPick) { engine.toggleDraftPick(btn.dataset.toggleDraftPick); return; }
      if (btn.hasAttribute('data-clear-draft-picks')) { engine.clearDraftPicks(); return; }
      if (btn.hasAttribute('data-open-batch-commit')) { engine.openCommitModal(engine.getState().draftPickIds); return; }
      if (btn.dataset.openCommit) { engine.openCommitModal(btn.dataset.openCommit); return; }
      if (btn.dataset.dropModalIcon) { engine.removeFromCommitModal(btn.dataset.dropModalIcon); return; }
      if (btn.hasAttribute('data-close-commit')) { engine.closeCommitModal(); return; }
      if (btn.hasAttribute('data-confirm-batch-commit')) {
        const slugInputs = [...root.querySelectorAll('.commit-slug-item')];
        for (const inp of slugInputs) {
          const id = inp.dataset.slugFor;
          const slug = inp.value.trim();
          if (HISTORICAL_SLUGS.has(slug)) {
            const chk = root.querySelector(`[data-reuse-chk="${id}"]`);
            if (chk && !chk.checked) {
              const warn = root.querySelector(`[data-reuse-for="${id}"]`);
              if (warn) warn.hidden = false;
              showToast(`#${id} 的标识「${slug}」曾被历史使用，请勾选确认复用后再保存`, 'warn');
              return;
            }
          }
        }
        const entries = slugInputs.map((inp) => {
          const id = inp.dataset.slugFor;
          const nameInp = root.querySelector(`[data-name-for="${id}"]`);
          return { id, slug: inp.value.trim(), displayName: nameInp ? nameInp.value.trim() : '' };
        });
        engine.confirmBatchCommit(entries);
        return;
      }
      if (btn.dataset.confirmCommit) {
        const input = root.querySelector('#commit-slug-input');
        engine.confirmCommit(btn.dataset.confirmCommit, input ? input.value.trim() : '');
        return;
      }
      if (btn.hasAttribute('data-dismiss-ac')) { engine.dismissAc(); return; }
      if (btn.hasAttribute('data-open-draft-summary')) {
        const committed = engine.getCommittedIcons();
        if (!committed.length) showToast('草稿箱为空（选中、对比和勾选待入稿均不自动保存）', 'info');
        else showToast(`已保存进草稿 ${committed.length} 个：${committed.map((c) => `#${c.id}`).join('、')}`, 'mint');
        return;
      }
      if (btn.dataset.focusIcon) { engine.setFocused(btn.dataset.focusIcon); onAfter('focus', btn.dataset.focusIcon); return; }
      if (btn.dataset.toggleCompare) { engine.toggleCompare(btn.dataset.toggleCompare); return; }
      if (btn.hasAttribute('data-open-compare')) { engine.setCompareOpen(true); return; }
      if (btn.hasAttribute('data-close-compare')) { engine.setCompareOpen(false); return; }
      if (btn.dataset.compareBg) { engine.setCompareBg(btn.dataset.compareBg); return; }
      if (btn.dataset.compareSize) { engine.setCompareSize(btn.dataset.compareSize); return; }
      if (btn.dataset.quickRefine) { engine.triggerLocalRefine(btn.dataset.quickRefine, '把主要轮廓和细节做得更清楚'); return; }
      if (btn.dataset.rotateIcon) { engine.rotateIcon(btn.dataset.rotateIcon); return; }
      if (btn.dataset.flipIcon) { engine.flipIcon(btn.dataset.flipIcon); return; }
      if (btn.dataset.downloadSvg) { engine.downloadIconSvg(btn.dataset.downloadSvg); return; }
      if (btn.dataset.undoTune) { engine.undoTune(btn.dataset.undoTune); return; }
      if (btn.dataset.redoTune) { engine.redoTune(btn.dataset.redoTune); return; }
      if (btn.dataset.createTune) { engine.createTunedCopy(btn.dataset.createTune); return; }
    });

    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.classList.contains('composer-textarea')) {
        engine.getState().composerText = t.value;
        const pos = t.selectionStart ?? t.value.length;
        const before = t.value.slice(0, pos);
        const match = before.match(/@([^\s@]*)$/);
        if (match) openAt(match[1]);
        else if (atOpen) closeAt();
      } else if (t.dataset.tuneField) {
        engine.applyTune(t.dataset.tuneTarget, { [t.dataset.tuneField]: parseFloat(t.value) });
      } else if (t.classList.contains('commit-slug-item')) {
        const id = t.dataset.slugFor;
        const warn = root.querySelector(`[data-reuse-for="${id}"]`);
        if (warn) warn.hidden = !HISTORICAL_SLUGS.has(t.value.trim());
      }
    });

    root.addEventListener('keydown', (e) => {
      if (e.target.classList.contains('composer-textarea') && atOpen) {
        const items = [...root.querySelectorAll('.at-popover .at-item')];
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (items.length) { atIndex = (atIndex + 1) % items.length; refreshAtList(); }
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (items.length) { atIndex = (atIndex - 1 + items.length) % items.length; refreshAtList(); }
          return;
        }
        if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing && items.length) {
          e.preventDefault();
          const chosen = items[Math.max(0, Math.min(atIndex, items.length - 1))];
          if (chosen && chosen.dataset.pickAt) insertAtTokenIntoTextarea(chosen.dataset.pickAt);
          return;
        }
      }

      if (e.key === 'Escape') {
        if (engine.getState().modalCommitIds.length || engine.getState().modalCommitId) { engine.closeCommitModal(); return; }
        if (atOpen) { closeAt(); return; }
        if (engine.getState().rulerOpen) {
          engine.toggleRuler();
          const trig = root.querySelector('.dock-trigger');
          if (trig) trig.focus();
          return;
        }
        if (engine.getState().compareOpen) { engine.setCompareOpen(false); }
      }
      if (e.target.classList.contains('composer-textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const val = e.target.value.trim();
        if (val) {
          engine.sendUserMessage(val);
          if (!engine.getMetrics().blocked) e.target.value = '';
        }
      }
    });

    return { openAt, closeAt, insertAtTokenIntoTextarea };
  }

  global.RinovaM8 = {
    renderIconSvg, createSessionEngine, initThemeControls, applyTheme,
    renderDotMatrixR, renderReviewBar, renderMasthead, renderInlineRuler,
    renderComposerToolbar, renderMessageWithInlineRefs, renderDebugPanelContent, renderCommitModal, renderProcessCards,
    renderDecisionCard, renderStreamControls, renderAtPickerList, showToast, bindSharedDelegation,
    computeContextMetrics, MODEL_OPTIONS, EFFORT_OPTIONS, PROJECT_SAMPLE_ICONS,
  };
})(window);
