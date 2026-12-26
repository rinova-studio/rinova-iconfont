/**
 * Rinova Iconfont · 第七期 AI 创作工作区「上下文窗口与过程折叠」正式设计稿演示数据
 * 零构建依赖，兼容 file:// 直接打开，数据口径对齐 apps/web/src/components/workbench/ai-context.ts 与 apps/server/src/modules/ai/budget.ts。
 */
(function (global) {
  'use strict';

  var EFFORT_OPTIONS = [
    { value: 'default', label: '默认' },
    { value: 'off', label: '关闭' },
    { value: 'low', label: '低' },
    { value: 'medium', label: '中' },
    { value: 'high', label: '高' },
  ];

  var TASK_BODY_TOKENS = {
    chat: 1536,
    edit: 2048,
    generate4: 8192,
  };

  var THEMES = [
    { id: 'slate', label: '雾蓝石青', light: '#33599A', dark: '#91B6F4' },
    { id: 'terracotta', label: '陶土柔砂', light: '#AC4933', dark: '#F5A58E' },
    { id: 'sage', label: '鼠尾草玉', light: '#2E6B5B', dark: '#86C5B4' },
  ];

  // 四枚手绘 24x24 精密天文仪风格 SVG（统一 1.6px 几何线宽）
  var CANDIDATES = [
    {
      id: 'sun-astrolabe',
      name: '星轨日轮',
      version: 'V2',
      summary: '中心日核 + 双环黄道刻度',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="2 2"/><path d="M12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8"/></svg>',
    },
    {
      id: 'sundial-needle',
      name: '精密日晷',
      version: 'V1',
      summary: '45° 晷针与半圆小时刻度',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><path d="M3 18h18"/><path d="M5 18a7 7 0 0 1 14 0"/><path d="M12 18V5l5 7"/><path d="M12 5h1.5M7.5 10.5l1 1M16.5 10.5l-1 1M4 21h16"/></svg>',
    },
    {
      id: 'armillary-sphere',
      name: '赤道浑仪',
      version: 'V4',
      summary: '交叉椭圆轨与子午轴线',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.4" transform="rotate(-24 12 12)"/><ellipse cx="12" cy="12" rx="3.4" ry="8.5" transform="rotate(-24 12 12)"/><path d="M12 1.5v21"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/></svg>',
    },
    {
      id: 'eclipse-gauge',
      name: '日蚀刻度',
      version: 'V1',
      summary: '偏心日冕环与水平标尺',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" stroke-linejoin="miter"><circle cx="10.5" cy="12" r="6.5"/><path d="M14.2 6.6A6.5 6.5 0 0 1 14.2 17.4"/><path d="M2 12h2M20 12h2M10.5 2v2M10.5 20v2"/><path d="M17.5 9.5L21 8M17.5 14.5L21 16"/></svg>',
    },
  ];

  // 五组上下文状态演示场景（覆盖空态、常规、长历史含压缩、临近上限、超出容量）
  var SCENARIOS = [
    {
      id: 'empty',
      shortLabel: '1. 初始空态',
      topic: '图标创作',
      model: 'deepseek-flash',
      capacity: 1000000,
      outputLimit: 65536,
      defaultEffort: 'default',
      taskId: 'chat',
      instructions: 2180,
      conversation: 320,
      compressed: false,
      candidateIndex: 0,
      draftSample: '帮我聊聊 16px 小尺寸线性图标的设计要点',
      turns: [
        {
          id: 't-empty-1',
          user: '线性图标和双色图标在 16px 下有什么区别？导出前一般怎么压缩 SVG？',
          segments: [
            {
              type: 'text',
              text: '在 16px 字号下，**线性图标**依赖统一 `1.5px–2px` 描边与充足的内白间距，避免细线贴合发糊；**双色图标**可利用主色块 + 低饱和辅色强化辨识度，但内部切分不宜超过两层。\n\n导出前常见压缩命令示例（正文示例，不触发工具调用）：',
              codeBlock: 'svgo --precision=2 --multipass sun-astrolabe.svg',
              afterText: '如果你已有明确主题，可以直接告诉我需要生成的图标方向与枚数（单轮最多 4 枚）。',
            },
          ],
        },
      ],
    },
    {
      id: 'regular',
      shortLabel: '2. 常规多轮',
      topic: '创作 · 星轨日轮',
      model: 'MiniMax-M4',
      capacity: 128000,
      outputLimit: 16384,
      defaultEffort: 'high',
      taskId: 'generate4',
      instructions: 4620,
      conversation: 20180,
      compressed: false,
      candidateIndex: 0,
      draftSample: '把星轨日轮的外圈刻度再拉开一点，避免 16px 发糊',
      turns: [
        {
          id: 't-reg-1',
          user: '帮我生成 4 枚「精密天文仪」风格的线性太阳与星轨图标，24×24 网格，1.6px 等宽描边。',
          segments: [
            {
              type: 'thinking',
              id: 'reg-think-1',
              title: '构图与比例规划',
              hasSummary: true,
              statusDone: '已完成 · 1.8s',
              statusLive: '思考中 · 1.4s',
              summaryDone:
                '1. 主题限定为精密天文仪（星轨、日晷、浑仪、日蚀），统一使用 24×24 光学网格与 1.6px 方形线帽。\n2. 避免过密射线导致 16px 缩略图粘连，将外圈安全边距控制在 1.5–2px。\n3. 需调用动作复核确认 4 枚上限，再逐枚生成并通过 SVG 安全与闭合校验。',
              summaryLive:
                '1. 主题限定为精密天文仪（星轨、日晷、浑仪、日蚀），统一使用 24×24 光学网格与 1.6px 方形线帽。\n2. 正在核对 4 枚候选在 16px 下的光学重心分布…',
            },
            {
              type: 'text',
              text: '收到，我将按「精密天文仪」主题为你生成 4 枚不同构图切面的 24×24 线性图标：**星轨日轮、精密日晷、赤道浑仪、日蚀刻度**，统一采用 1.6px 等宽直角描边。',
            },
            {
              type: 'tool',
              id: 'reg-tool-1',
              toolName: '动作与枚数复核',
              codeName: 'action_guard',
              statusDone: '已完成 · 120ms',
              statusLive: '已完成 · 120ms',
              stateDone: 'ok',
              stateLive: 'ok',
              params: { intent: 'generate', requestedCount: 4, maxAllowed: 4, style: 'monochrome-1.6px' },
              command: null,
              resultDone: '复核通过：目标数量 4 枚符合单轮上限（≤ 4），按高推理档位分配 16,384 输出上限。',
              resultLive: '复核通过：目标数量 4 枚符合单轮上限（≤ 4），按高推理档位分配 16,384 输出上限。',
            },
            {
              type: 'tool',
              id: 'reg-tool-2',
              toolName: '候选生成与 SVG 图形校验',
              codeName: 'svg_generate_verify',
              statusDone: '已完成 · 4/4 通过',
              statusLive: '进行中 · 已通过 2/4',
              stateDone: 'ok',
              stateLive: 'running',
              params: { grid: '24x24', count: 4, strokeWidth: 1.6, safeFilter: true },
              command: 'rinova-svg-check --grid 24 --safe-filter --auth "Bearer ***" --batch 4',
              resultDone: '4 枚候选全部通过安全过滤与边界盒校验（#1 星轨日轮、#2 精密日晷、#3 赤道浑仪、#4 日蚀刻度），无非法脚本与外链。',
              resultLive: '已保留前 2 枚通过校验的候选（#1 星轨日轮、#2 精密日晷），正在校验第 3 枚路径闭合度…',
            },
            {
              type: 'thinking',
              id: 'reg-think-2',
              title: '输出收尾核对',
              hasSummary: false,
              statusDone: '已完成 · 0.7s',
              statusLive: '等待前序完成',
              summaryDone: null,
              summaryLive: null,
            },
            {
              type: 'text',
              text: '4 枚候选已绘制并全部通过 SVG 校验，已在右侧画布就绪。点选任意候选即可进入局部微调或对比历史版本。',
              liveHidden: true,
            },
          ],
          versionCard: {
            version: 'V1',
            title: '星轨日轮 · 初稿',
            meta: '起始版本 · 当前版本',
            candidateIndex: 0,
          },
        },
      ],
    },
    {
      id: 'long',
      shortLabel: '3. 长历史（含压缩）',
      topic: '创作 · 赤道浑仪',
      model: 'MiniMax-M4',
      capacity: 128000,
      outputLimit: 16384,
      defaultEffort: 'medium',
      taskId: 'edit',
      instructions: 5120,
      conversation: 91280,
      compressed: true,
      candidateIndex: 2,
      draftSample: '加粗子午轴线至 2px，并检查 16px 下中心点是否粘连',
      turns: [
        {
          id: 't-long-1',
          user: '基于 V3 把赤道浑仪的椭圆轨再收紧 1px，顺便再补 1 枚日蚀刻度备选。',
          segments: [
            {
              type: 'tool',
              id: 'long-tool-0',
              toolName: '历史对话整理',
              codeName: 'context_compact',
              statusDone: '已完成 · 释放 18.2K',
              statusLive: '整理中 · 第 1–10 轮',
              stateDone: 'ok',
              stateLive: 'running',
              params: { throughTurns: 10, preserveCanvasSvg: true },
              command: null,
              resultDone: '已整理第 1–10 轮历史对话，保留关键设计约束与当前画布 V3 原稿。',
              resultLive: '正在整理早期历史对话并保留当前画布 V3 原稿…',
            },
            {
              type: 'thinking',
              id: 'long-think-1',
              title: '局部轨道收紧与校验复盘',
              hasSummary: true,
              statusDone: '已完成 · 2.1s',
              statusLive: '思考中 · 1.6s',
              summaryDone:
                '当前 rx=8.5, ry=3.4，收紧至 ry=3.0 后可增大椭圆交汇处负空间；同时检查备选 SVG 路径完整性，避免上次断流产生的半截节点混入。',
              summaryLive:
                '正在比对 V3 原稿路径坐标，测算椭圆短半轴收紧 1px 后的 16px 清晰度…',
            },
            {
              type: 'tool',
              id: 'long-tool-1',
              toolName: 'SVG 安全与图形校验',
              codeName: 'svg_verify',
              statusDone: '1 项未通过 · 已拦截',
              statusLive: '校验中 · 第 2/2 项',
              stateDone: 'error',
              stateLive: 'running',
              params: { checkSafeTags: true, checkBounds: '0..24', allowDuplicate: false },
              command: null,
              resultDone: '拦截原因：备选图含未闭合 `<path>` 与非白名单属性 `filter`，已丢弃且未计入完成数；主精修稿 V4 通过校验。',
              resultLive: '主精修稿 V4 已通过安全与边界盒校验，正在核验备选图路径闭合…',
            },
            {
              type: 'tool',
              id: 'long-tool-2',
              toolName: '缺项补齐（仅补 1 枚）',
              codeName: 'recover_missing',
              statusDone: '已完成 · 补齐 1/1',
              statusLive: '补缺中 · 0/1',
              stateDone: 'ok',
              stateLive: 'running',
              params: { retainedCount: 1, missingCount: 1, avoidRules: ['unclosed-path', 'disallowed-filter'] },
              command: 'rinova-recover --missing 1 --skip-rules unclosed-path,filter --key ***',
              resultDone: '已保留原有效成果，仅补齐 1 枚合规备选图标，未重复生成或覆盖 V4。',
              resultLive: '沿用既有要求与 V4 成果，仅请求缺失的 1 枚备选图…',
            },
            {
              type: 'text',
              text: '已生成 V4 局部修订稿并补齐 1 枚备选图。先前未通过安全校验的半截图形已自动拦截，原稿与已有版本均保持完整。',
              liveHidden: true,
            },
          ],
          versionCard: {
            version: 'V4',
            title: '收紧椭圆轨并校准中心锚点',
            meta: '基于 V3 · 当前版本',
            candidateIndex: 2,
          },
        },
      ],
    },
    {
      id: 'warning',
      shortLabel: '4. 临近上限 91%',
      topic: '创作 · 赤道浑仪（多色迭代）',
      model: 'MiniMax-M4',
      capacity: 128000,
      outputLimit: 16384,
      defaultEffort: 'high',
      taskId: 'edit',
      instructions: 5120,
      conversation: 111080,
      compressed: true,
      candidateIndex: 2,
      draftSample: '保留外轮廓，把内环高光改为更柔和的石青浅色',
      turns: [
        {
          id: 't-warn-1',
          user: '把赤道浑仪的三色版本再对比出 4 套低饱和配色，附详细对比说明。',
          segments: [
            {
              type: 'thinking',
              id: 'warn-think-1',
              title: '多配色方案推演',
              hasSummary: false,
              statusDone: '已停止 · 3.2s（未完成）',
              statusLive: '思考中 · 3.2s',
              stateDone: 'stopped',
              stateLive: 'running',
              summaryDone: null,
              summaryLive: null,
            },
            {
              type: 'tool',
              id: 'warn-tool-1',
              toolName: '发送前容量核验',
              codeName: 'budget_preflight',
              statusDone: '已完成 · 剩 11.8K',
              statusLive: '核验中…',
              stateDone: 'warn',
              stateLive: 'running',
              params: { estimatedInput: 116200, capacity: 128000, effort: 'high', expectedReserve: 10496 },
              command: null,
              resultDone: '已估算当前上下文占 90.8%，扣除当前档位输出预留后净剩余 1,304 tokens。',
              resultLive: '正在按当前模型与推理档位估算输入与输出预留…',
            },
            {
              type: 'text',
              text: '本次生成已手动停止，原稿与 V4 配色方案均已保留。',
              incomplete: true,
            },
          ],
        },
      ],
    },
    {
      id: 'overflow',
      shortLabel: '5. 超出容量',
      topic: '创作 · 赤道浑仪（超限会话）',
      model: 'MiniMax-M4',
      capacity: 128000,
      outputLimit: 16384,
      defaultEffort: 'high',
      taskId: 'generate4',
      instructions: 5120,
      conversation: 126380,
      compressed: true,
      candidateIndex: 2,
      draftSample: '再基于前面 20 轮的所有变体重新汇总生成 4 枚最终定稿',
      turns: [
        {
          id: 't-over-1',
          user: '再基于前面 20 轮的所有变体重新汇总生成 4 枚最终定稿。',
          segments: [
            {
              type: 'tool',
              id: 'over-tool-1',
              toolName: '发送前容量核验',
              codeName: 'budget_preflight',
              statusDone: '已阻断 · context_limit',
              statusLive: '已阻断 · context_limit',
              stateDone: 'error',
              stateLive: 'error',
              params: {
                model: 'MiniMax-M4',
                estimatedInput: 131500,
                capacity: 128000,
                reasoningEffort: 'high',
                requiredReserve: 16384,
              },
              command: null,
              resultDone:
                '阻断原因（context_limit）：预计已用 131,500 tokens 已超出当前模型上下文上限 128,000 tokens。本次在发送前已拦截，0 扣费，未静默降档或删减需求。',
              resultLive:
                '阻断原因（context_limit）：预计已用 131,500 tokens 已超出当前模型上下文上限 128,000 tokens。本次在发送前已拦截，0 扣费，未静默降档或删减需求。',
            },
            {
              type: 'text',
              text: '本次请求因超出 `MiniMax-M4` 的 128K 上下文上限已在发送前拦截，原有画布与历史对话保持不变。',
            },
          ],
        },
      ],
    },
  ];

  function tokenLabel(value) {
    if (value == null || Number.isNaN(value)) return '未知';
    if (value < 1000) return String(Math.round(value));
    if (value < 1000000) return Number((value / 1000).toFixed(1)) + 'K';
    return Number((value / 1000000).toFixed(2)) + 'M';
  }

  function exactTokens(value) {
    if (value == null || Number.isNaN(value)) return '未知';
    return Math.round(value).toLocaleString('zh-CN') + ' tokens';
  }

  function usageLabel(ratio) {
    if (ratio == null) return '占比未知';
    if (ratio > 1) return '超限 ' + Math.round(ratio * 100) + '%';
    if (ratio > 0 && ratio < 0.01) return '不足 1%';
    return '约 ' + Math.round(ratio * 100) + '%';
  }

  function pctLabel(value, total) {
    if (!total || value == null) return '—';
    var p = (value / total) * 100;
    if (p > 0 && p < 0.1) return '<0.1%';
    if (p < 10) return p.toFixed(1) + '%';
    return Math.round(p) + '%';
  }

  // 与 apps/server/src/modules/ai/budget.ts 同构的容量估算公式
  function computeMetrics(scenario, effortValue) {
    var effort = effortValue || scenario.defaultEffort || 'default';
    var bodyBase = TASK_BODY_TOKENS[scenario.taskId] || 2048;
    var isMiniMaxM4 = /^MiniMax-M4$/i.test(scenario.model);
    var reasoningMap = {
      off: 0,
      low: 1024,
      medium: 4096,
      high: 8192,
      default: isMiniMaxM4 ? 7936 : 1792,
    };
    var reasoningReserve = reasoningMap[effort] != null ? reasoningMap[effort] : 1792;
    var bodyReserve = bodyBase + 256;
    var rawReserve = bodyReserve + reasoningReserve;
    var effectiveReserve = Math.min(rawReserve, scenario.outputLimit || rawReserve);

    var used = scenario.instructions + scenario.conversation;
    var capacity = scenario.capacity;
    var inputRatio = capacity ? used / capacity : 0;
    var projectedTotal = used + effectiveReserve;
    var projectedRatio = capacity ? projectedTotal / capacity : 0;

    var netRemaining = Math.max(0, capacity - used - effectiveReserve);
    var inputOverflow = Math.max(0, used - capacity);
    var reserveDeficit = Math.max(0, projectedTotal - capacity);

    var tone = 'normal';
    var blocked = false;
    var blockReasonText = '';

    if (used > capacity) {
      tone = 'overflow';
      blocked = true;
      blockReasonText =
        '预计已用 ' + tokenLabel(used) + ' 已超出窗口容量 ' + tokenLabel(capacity) + '（超出 ' + tokenLabel(inputOverflow) + '）';
    } else if (projectedTotal > capacity) {
      tone = 'overflow';
      blocked = true;
      blockReasonText =
        '当前占用 ' + tokenLabel(used) + ' 与输出预留 ' + tokenLabel(effectiveReserve) + ' 合计超出窗口容量 ' + tokenLabel(capacity);
    } else if (inputRatio >= 0.9 || projectedRatio >= 0.92) {
      tone = 'warning';
    }

    var effortItem = EFFORT_OPTIONS.find(function (e) { return e.value === effort; }) || EFFORT_OPTIONS[0];

    return {
      effort: effort,
      effortLabel: effortItem.label,
      instructions: scenario.instructions,
      conversation: scenario.conversation,
      used: used,
      capacity: capacity,
      effectiveReserve: effectiveReserve,
      netRemaining: netRemaining,
      inputOverflow: inputOverflow,
      reserveDeficit: reserveDeficit,
      inputRatio: inputRatio,
      projectedRatio: projectedRatio,
      tone: tone,
      blocked: blocked,
      blockReasonText: blockReasonText,
      segmentsPct: {
        instructions: capacity ? Math.min(100, (scenario.instructions / capacity) * 100) : 0,
        conversation: capacity ? Math.min(100, (scenario.conversation / capacity) * 100) : 0,
        reserve: capacity ? Math.min(100, (effectiveReserve / capacity) * 100) : 0,
        free: capacity ? Math.max(0, (netRemaining / capacity) * 100) : 0,
      },
    };
  }

  function readInitialParams() {
    var params = new URLSearchParams(global.location.search || '');
    var hash = (global.location.hash || '').replace(/^#/, '');
    var validScenes = SCENARIOS.map(function (s) { return s.id; });
    var scene = params.get('scene') || (validScenes.indexOf(hash) >= 0 ? hash : 'regular');
    if (validScenes.indexOf(scene) < 0) scene = 'regular';
    var theme = params.get('theme') || 'slate';
    if (['slate', 'terracotta', 'sage'].indexOf(theme) < 0) theme = 'slate';
    var invert = params.get('invert') === '1' || params.get('invert') === 'true';
    var viewport = params.get('viewport') === 'mobile' ? 'mobile' : 'desktop';
    var stream = params.get('stream') === 'live' ? 'live' : 'done';
    var open = params.get('open') !== '0';
    return {
      scene: scene,
      theme: theme,
      invert: invert,
      viewport: viewport,
      stream: stream,
      open: open,
    };
  }

  function applyTheme(themeId, invert) {
    var root = document.documentElement;
    root.classList.remove('theme-slate', 'theme-terracotta', 'theme-sage', 'invert');
    root.classList.add('theme-' + (themeId || 'slate'));
    if (invert) root.classList.add('invert');
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderSimpleMarkdown(text) {
    return escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');
  }

  // 精工几何 SVG 图标（统一 1.6px 描边，零 emoji）
  var ICONS = {
    sparkle: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4.5 6L8 9.5L11.5 6"/></svg>',
    alert: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 2L14.5 13.5H1.5L8 2z"/><path d="M8 6.2v3.3M8 11.4v.6"/></svg>',
    send: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M8 13V3M4 7l4-4 4 4"/></svg>',
    sun: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"/></svg>',
    moon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12.8 9.8A5.2 5.2 0 0 1 6.2 3.2a5.4 5.4 0 1 0 6.6 6.6z"/></svg>',
    desktop: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="9"/><path d="M5.5 13.5h5M8 11.5v2"/></svg>',
    mobile: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="4" y="1.5" width="8" height="13"/><path d="M7 12.2h2"/></svg>',
    brandR: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2" y="2" width="3" height="3"/><rect x="6" y="2" width="3" height="3"/><rect x="10" y="2" width="3" height="3"/><rect x="2" y="6" width="3" height="3"/><rect x="10" y="6" width="3" height="3"/><rect x="2" y="10" width="3" height="3"/><rect x="6" y="10" width="3" height="3"/><rect x="10" y="12" width="3" height="3"/></svg>',
  };

  function showToast(msg) {
    var el = document.getElementById('demo-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'demo-toast';
      el.className = 'demo-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  global.RINOVA_CONTEXT_DATA = {
    EFFORT_OPTIONS: EFFORT_OPTIONS,
    THEMES: THEMES,
    CANDIDATES: CANDIDATES,
    SCENARIOS: SCENARIOS,
    ICONS: ICONS,
    tokenLabel: tokenLabel,
    exactTokens: exactTokens,
    usageLabel: usageLabel,
    pctLabel: pctLabel,
    computeMetrics: computeMetrics,
    readInitialParams: readInitialParams,
    applyTheme: applyTheme,
    escapeHtml: escapeHtml,
    renderSimpleMarkdown: renderSimpleMarkdown,
    showToast: showToast,
  };
})(window);
