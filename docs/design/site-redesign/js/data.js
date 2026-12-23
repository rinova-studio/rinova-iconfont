/* Demo 种子数据：全部为虚构示例，仅在浏览器内存与 localStorage 中运行。 */
(function () {
  const G = window.RI_GLYPHS.bySlug;
  const now = Date.now();
  const H = 3600e3, D = 24 * H;

  function mkIcons(pid, rows, startUni) {
    let u = startUni;
    return rows.map(([slug, group, extra = {}]) => {
      const g = G[slug];
      const icon = {
        id: pid + ':' + slug, slug, name: extra.name || g.name, glyph: slug, group: group || null,
        keywords: g.kw.slice(), mode: extra.mode || 'font', unicode: extra.mode === 'svg' ? null : 'E' + (u++).toString(16).toUpperCase().padStart(3, '0'),
        change: extra.change || null, source: extra.source || '本地 SVG', license: extra.license || '团队自有',
        updatedBy: extra.by || '林设计', updatedAt: now - (extra.ago || 3 * D),
        params: Object.assign({ scale: 1, dx: 0, dy: 0, rot: 0 }, extra.params || {}), multicolor: !!extra.multicolor,
      };
      return icon;
    });
  }

  const projects = [
    {
      id: 'mall', name: '商城前台', slug: 'mall-web', desc: '电商前台通用图标：导航、交易、营销位', creator: '林设计', status: 'active',
      updatedAt: now - 2 * H, groups: ['导航', '交易', '营销', '账户'],
      font: { family: 'mall-icons', baseClass: 'mi', prefix: 'mi-', fileName: 'mall-icons', fontDir: 'fonts/', formats: ['woff2', 'woff', 'ttf'] },
      icons: mkIcons('mall', [
        ['home', '导航'], ['search', '导航'], ['menu', '导航'], ['grid', '导航'], ['filter', '导航'], ['arrow-right', '导航'],
        ['cart', '交易'], ['bag', '交易', { change: 'new', by: '周开发', ago: 3 * H, source: 'AI 创作', license: '团队自有' }], ['wallet', '交易'], ['card', '交易'], ['receipt', '交易'], ['truck', '交易'],
        ['ticket', '营销', { change: 'new', by: '林设计', ago: 5 * H }], ['gift', '营销'], ['tag', '营销', { change: 'mod', by: '周开发', ago: 6 * H, params: { scale: 0.94 } }], ['star', '营销'], ['heart', '营销'],
        ['user', '账户'], ['settings', '账户'], ['bell', '账户'], ['lock', '账户'], ['shield', '账户'], ['logout', '账户'],
        ['store', null, { change: 'new', by: '林设计', ago: 1 * H, source: 'Iconify · Tabler', license: 'MIT' }], ['qrcode', null], ['share', null], ['chat', null], ['phone', null],
      ], 0xE001),
      releases: [
        { v: 'v3', at: now - 2 * D, by: '林设计', notes: '新增会员中心与物流相关图标，统一交易类线宽。', counts: { added: 4, modified: 2, deleted: 0 }, total: 25 },
        { v: 'v2', at: now - 12 * D, by: '周开发', notes: '补齐营销位图标，修正购物车视觉重心。', counts: { added: 6, modified: 1, deleted: 1 }, total: 21 },
        { v: 'v1', at: now - 30 * D, by: '林设计', notes: '首个正式版本。', counts: { added: 16, modified: 0, deleted: 0 }, total: 16 },
      ],
      deleted: [{ slug: 'coffee', name: '咖啡', glyph: 'coffee', by: '周开发', at: now - 4 * H }],
    },
    {
      id: 'admin', name: '管理后台', slug: 'admin-console', desc: '运营后台操作与数据图标', creator: '周开发', status: 'active',
      updatedAt: now - 1 * D, groups: ['操作', '数据', '文件'],
      font: { family: 'admin-icons', baseClass: 'ai', prefix: 'ai-', fileName: 'admin-icons', fontDir: 'fonts/', formats: ['woff2', 'woff'] },
      icons: mkIcons('admin', [
        ['plus', '操作'], ['edit', '操作'], ['trash', '操作'], ['check', '操作'], ['close', '操作'], ['refresh', '操作'], ['download', '操作'], ['upload', '操作'],
        ['chart', '数据'], ['pie', '数据'], ['layers', '数据'], ['clock', '数据'], ['calendar', '数据'], ['eye', '数据'],
        ['file', '文件'], ['folder', '文件'], ['image', '文件'], ['link', '文件'], ['key', null], ['globe', null], ['mail', null], ['flag', null],
      ], 0xE001),
      releases: [
        { v: '2.1.0', at: now - 1 * D, by: '周开发', notes: '新增数据看板图标组。', counts: { added: 5, modified: 0, deleted: 0 }, total: 22 },
        { v: '2.0.0', at: now - 20 * D, by: '周开发', notes: '视觉统一至 1.8px 线宽，标识重新命名。', counts: { added: 2, modified: 11, deleted: 3 }, total: 17 },
      ],
      deleted: [],
    },
    {
      id: 'mobile', name: '移动端 App', slug: 'mobile-app', desc: '底部导航与功能入口图标', creator: '林设计', status: 'active',
      updatedAt: now - 3 * D, groups: ['底部导航', '功能'],
      font: { family: 'app-icons', baseClass: 'ap', prefix: 'ap-', fileName: 'app-icons', fontDir: 'fonts/', formats: ['woff2', 'ttf'] },
      icons: mkIcons('mobile', [
        ['home', '底部导航'], ['compass' in G ? 'compass' : 'globe', '底部导航'], ['chat', '底部导航'], ['user', '底部导航'],
        ['camera', '功能'], ['mic', '功能'], ['music', '功能'], ['play', '功能'], ['wifi', '功能'], ['bolt', '功能'], ['map-pin', '功能'], ['moon', '功能'], ['sun', '功能'],
        ['bookmark', null], ['cloud', null], ['leaf', null], ['coffee', null], ['box', null],
      ], 0xE001),
      releases: [{ v: 'v1', at: now - 3 * D, by: '林设计', notes: '首个正式版本。', counts: { added: 18, modified: 0, deleted: 0 }, total: 18 }],
      deleted: [],
    },
    {
      id: 'campaign', name: '双旦活动', slug: 'holiday-2026', desc: '年末活动临时图标，未发布', creator: '陈运营', status: 'active',
      updatedAt: now - 6 * H, groups: [],
      font: { family: 'holiday', baseClass: 'hd', prefix: 'hd-', fileName: 'holiday', fontDir: 'fonts/', formats: ['woff2'] },
      icons: mkIcons('campaign', [['gift', null, { change: 'new' }], ['ticket', null, { change: 'new' }], ['star', null, { change: 'new' }], ['bolt', null, { change: 'new' }], ['heart', null, { change: 'new', multicolor: true, mode: 'svg' }]], 0xE001),
      releases: [], deleted: [],
    },
    {
      id: 'legacy', name: '旧版官网', slug: 'legacy-site', desc: '2024 版官网图标，已停止维护', creator: '林设计', status: 'archived',
      updatedAt: now - 60 * D, groups: [],
      font: { family: 'legacy', baseClass: 'lg', prefix: 'lg-', fileName: 'legacy', fontDir: 'fonts/', formats: ['woff2', 'woff', 'ttf'] },
      icons: mkIcons('legacy', [['home'], ['mail'], ['phone'], ['map-pin'], ['globe'], ['share'], ['link'], ['file']], 0xE001),
      releases: [{ v: 'v4', at: now - 60 * D, by: '林设计', notes: '最后一个版本，项目归档。', counts: { added: 0, modified: 1, deleted: 0 }, total: 8 }],
      deleted: [],
    },
  ];

  const sources = [
    { id: 'tabler', name: 'Tabler', kind: 'Iconify', license: 'MIT', total: 5890, enabled: true, synced: true },
    { id: 'lucide', name: 'Lucide', kind: 'Iconify', license: 'ISC', total: 1540, enabled: true, synced: true },
    { id: 'phosphor', name: 'Phosphor', kind: 'Iconify', license: 'MIT', total: 9072, enabled: true, synced: false },
    { id: 'team', name: '设计组精选', kind: '本地 ZIP', license: '团队自有', total: 64, enabled: true, synced: true },
    { id: 'material', name: 'Material Symbols', kind: 'Iconify', license: 'Apache 2.0', total: 13200, enabled: false, synced: false },
  ];

  const members = [
    { id: 'u1', name: '林设计', login: 'lin', role: 'admin', status: 'active', created: now - 90 * D },
    { id: 'u2', name: '周开发', login: 'zhou', role: 'member', status: 'active', created: now - 80 * D },
    { id: 'u3', name: '陈运营', login: 'chen', role: 'member', status: 'active', created: now - 40 * D },
    { id: 'u4', name: '王实习', login: 'wang', role: 'member', status: 'disabled', created: now - 20 * D },
  ];

  const ai = {
    enabled: true,
    providers: [
      { id: 'p1', name: '云端服务 A', kind: 'OpenAI 兼容', base: 'https://api.example.com/v1', keySet: true, models: [
        { id: 'm1', name: 'Atlas Vector Pro', model: 'atlas-vector-pro', status: 'ok', enabled: true, isDefault: true, effort: true },
        { id: 'm2', name: 'Atlas Vector Mini', model: 'atlas-vector-mini', status: 'ok', enabled: true, isDefault: false, effort: true },
      ] },
      { id: 'p2', name: '内网推理服务', kind: '自定义兼容', base: 'http://10.0.8.12:8000/v1', keySet: true, models: [
        { id: 'm3', name: 'Local Glyph 7B', model: 'glyph-7b', status: 'fail', failReason: '连接超时：10.0.8.12:8000 无响应', enabled: false, isDefault: false, effort: false },
      ] },
    ],
  };

  const tokens = [
    { id: 't1', name: 'Cursor 编程助手', prefix: 'rnv_8f2a', created: now - 12 * D, lastUsed: now - 2 * H, expires: now + 78 * D },
    { id: 't2', name: 'CI 构建机', prefix: 'rnv_c41d', created: now - 40 * D, lastUsed: now - 3 * D, expires: null },
  ];

  const autoBackups = [
    { id: 'b1', project: '商城前台', at: now - 2 * D, reason: '覆盖导入前自动备份', size: '412 KB' },
    { id: 'b2', project: '管理后台', at: now - 8 * D, reason: '覆盖导入前自动备份', size: '298 KB' },
  ];
  const siteBackups = [
    { id: 's1', at: now - 6 * D, reason: '恢复整站前自动备份', size: '18.4 MB' },
  ];

  /* 一段已存在的历史创作会话，用于验证“回看历史 / 继续修改”。 */
  const seedSessions = [
    {
      id: 'sess-bag', projectId: 'mall', title: '购物袋 · 交易入口', createdAt: now - 26 * H, updatedAt: now - 3 * H, model: 'm1', effort: 'medium',
      focus: 'c-bag-b', target: null, tray: [], mobileTab: 'chat',
      candidates: {
        'c-bag-a': { id: 'c-bag-a', label: 'A', name: '购物袋 · 线性', slug: 'shopping-bag', glyph: 'bag', status: 'none', current: 'a1',
          versions: [{ id: 'a1', n: 1, parent: null, p: { sw: 1.8 }, prompt: '', summary: '线性购物袋，提手为半圆。', by: 'ai', at: now - 26 * H }] },
        'c-bag-b': { id: 'c-bag-b', label: 'B', name: '购物袋 · 圆角', slug: 'shopping-bag-round', glyph: 'bag', status: 'added', addedAs: 'bag', addedVersion: 'b2', current: 'b3',
          versions: [
            { id: 'b1', n: 1, parent: null, p: { sw: 2.2 }, prompt: '', summary: '加粗线宽，袋身更饱满。', by: 'ai', at: now - 26 * H },
            { id: 'b2', n: 2, parent: 'b1', p: { sw: 2.2, scale: 0.92 }, prompt: '整体缩小一点，留出安全边距', summary: '整体缩放至 92%，四周留白更均衡。', by: 'ai', at: now - 25 * H },
            { id: 'b3', n: 3, parent: 'b2', p: { sw: 2.2, scale: 0.92, badge: true }, prompt: '右上角加一个小圆点表示有新商品', summary: '在右上角加入实心圆点，线宽保持 2.2。', by: 'ai', at: now - 3 * H },
          ] },
        'c-bag-c': { id: 'c-bag-c', label: 'C', name: '购物袋 · 实心', slug: 'shopping-bag-fill', glyph: 'bag', status: 'shelved', current: 'c1',
          versions: [{ id: 'c1', n: 1, parent: null, p: { sw: 1.6, fill: true }, prompt: '', summary: '实心剪影版本，适合选中态。', by: 'ai', at: now - 26 * H }] },
      },
      turns: [
        { id: 't1', role: 'user', text: '交易入口用的购物袋图标，线性风格，和现有购物车保持同样的线宽', count: 3, at: now - 26 * H, ref: 'cart' },
        { id: 't2', role: 'ai', kind: 'batch', concept: '参考购物车的 1.8px 线宽与圆头端点，袋身取梯形保证 16px 下可辨识；提手用半圆弧，避免与锁形混淆。分别探索线性、加粗圆角与实心三个方向。', results: ['c-bag-a', 'c-bag-b', 'c-bag-c'], status: 'done', at: now - 26 * H, model: 'Atlas Vector Pro', effort: '中' },
        { id: 't3', role: 'user', text: '整体缩小一点，留出安全边距', target: { cid: 'c-bag-b', vid: 'b1' }, at: now - 25 * H },
        { id: 't4', role: 'ai', kind: 'revise', cid: 'c-bag-b', from: 'b1', vid: 'b2', text: '整体缩放至 92%，四周留白更均衡，线宽不变。', status: 'done', at: now - 25 * H, model: 'Atlas Vector Pro', effort: '中' },
        { id: 't5', role: 'event', text: '方案 B · V2 已加入「商城前台」草稿，标识 bag', at: now - 25 * H },
        { id: 't6', role: 'event', text: '方案 C 已悬置，稍后再定', at: now - 25 * H },
        { id: 't7', role: 'user', text: '右上角加一个小圆点表示有新商品', target: { cid: 'c-bag-b', vid: 'b2' }, at: now - 3 * H },
        { id: 't8', role: 'ai', kind: 'revise', cid: 'c-bag-b', from: 'b2', vid: 'b3', text: '在右上角加入实心圆点（直径 3 格），与袋身保持 1 格间距。V3 尚未写入草稿，可继续调整或更新草稿中的 bag。', status: 'done', at: now - 3 * H, model: 'Atlas Vector Pro', effort: '中' },
      ],
    },
    {
      id: 'sess-ticket', projectId: 'mall', title: '优惠券 · 营销位', createdAt: now - 3 * D, updatedAt: now - 3 * D + 2 * H, model: 'm2', effort: 'low',
      focus: 'c-tk-a', target: null, tray: [], mobileTab: 'chat',
      candidates: {
        'c-tk-a': { id: 'c-tk-a', label: 'A', name: '优惠券', slug: 'coupon', glyph: 'ticket', status: 'added', addedAs: 'ticket', addedVersion: 'k1', current: 'k1',
          versions: [{ id: 'k1', n: 1, parent: null, p: { sw: 1.8 }, prompt: '', summary: '票券两侧半圆缺口，中间虚线分隔。', by: 'ai', at: now - 3 * D }] },
        'c-tk-b': { id: 'c-tk-b', label: 'B', name: '优惠券 · 斜置', slug: 'coupon-tilt', glyph: 'ticket', status: 'none', current: 'k2',
          versions: [{ id: 'k2', n: 1, parent: null, p: { sw: 1.8, rot: -15 }, prompt: '', summary: '整体倾斜 15°，更有动势。', by: 'ai', at: now - 3 * D }] },
      },
      turns: [
        { id: 'u1', role: 'user', text: '营销位用的优惠券图标', count: 2, at: now - 3 * D },
        { id: 'u2', role: 'ai', kind: 'batch', concept: '票券轮廓 + 两侧缺口是最通用的识别特征；另给一个倾斜版本用于活动角标。', results: ['c-tk-a', 'c-tk-b'], status: 'done', at: now - 3 * D, model: 'Atlas Vector Mini', effort: '低' },
        { id: 'u3', role: 'event', text: '方案 A · V1 已加入「商城前台」草稿，标识 ticket', at: now - 3 * D + 2 * H },
      ],
    },
  ];

  const basket = [
    { pid: 'admin', slug: 'chart', from: '管理后台 · 2.1.0' },
    { pid: 'mobile', slug: 'camera', from: '移动端 App · v1' },
  ];

  window.RI_SEED = { projects, sources, members, ai, tokens, autoBackups, siteBackups, seedSessions, basket };
})();
