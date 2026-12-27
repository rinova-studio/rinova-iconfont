import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL('../../../../../../apps/web/src/components/workbench/' + name, import.meta.url), 'utf8');
const names = [
  'AiWorkspace', 'AiSessionRail', 'AiSessionItem', 'AiNewSessionStage', 'AiConversation', 'AiTimelineNode', 'AiTimelineIconCard', 'AiTurnDecision',
  'AiReplyText', 'AiComposer', 'AiAtMentionPopover', 'AiIconPeek', 'AiDraftPickTray', 'AiCompareDrawer', 'AiRightInspector', 'AiRefinePad', 'AiBatchCommitModal', 'AiPanelToggles',
] as const;
const parts = Object.fromEntries(names.map(name => [name, read(name + '.vue')])) as Record<(typeof names)[number], string>;
const template = (name: (typeof names)[number]) => parts[name].slice(parts[name].indexOf('<template>'), parts[name].lastIndexOf('</template>'));
const between = (source: string, start: string, end: string) => source.split(start)[1]!.split(end)[0]!;

describe('设计红线', () => {
  it.each(names)('%s 不写死色值和圆角，不用表情拼图标，不出现「新创作」', name => {
    const source = parts[name];
    expect(source).not.toMatch(/#[0-9a-f]{3}(?:[0-9a-f]{3})?\b(?=[;\s,)])/i);
    expect(source).not.toMatch(/border-radius|position:\s*fixed/);
    expect(source).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(source).not.toMatch(/新创作|v-html|innerHTML/);
  });

  it('输入栏只有模型、强度和发送，不放加号、@ 按钮、单色多色开关和上方芯片', () => {
    const composer = template('AiComposer');
    expect(composer.match(/<button/g)).toHaveLength(2);
    expect(composer).not.toMatch(/name="plus"|>@<|单色|多色|class="chips?"/);
    expect(composer).toContain('placeholder');
    expect(parts.AiComposer).toContain('描述想画的图标，输入 @ 引用历史图标…');
  });

  it('右侧详情底部只有加入草稿一个主操作，不放勾选和固定的衍生快捷按钮', () => {
    const footer = between(parts.AiRightInspector, 'class="insp-footer">', '</template>');
    expect(footer.match(/<button/g)).toHaveLength(2);
    expect(footer).toContain('已加入草稿');
    expect(footer).toContain('v-else type="button"');
    expect(template('AiRightInspector')).not.toMatch(/勾选|再画一版|换个风格|多色版/);
  });

  it('Debug 只在右侧面板里，与详情切换，不占顶栏也不悬浮', () => {
    expect(parts.AiRightInspector).toContain('<AiDebugPanel');
    for (const name of names) if (name !== 'AiRightInspector') expect(parts[name]).not.toContain('<AiDebugPanel');
    expect(parts.AiRightInspector).toContain('role="tablist"');
    expect(parts.AiRightInspector).toContain('data-testid="ai-tab-debug"');
  });

  it('对比只有底部一处入口，展开在原位推开时间线', () => {
    expect(template('AiWorkspace').match(/<AiCompareDrawer/g)).toHaveLength(1);
    expect(parts.AiCompareDrawer).toContain('grid-template-rows: 0fr');
    expect(parts.AiCompareDrawer).toContain('data-testid="ai-compare-toggle"');
    expect(parts.AiCompareDrawer).toContain(':inert="!open"');
    expect(parts.AiRightInspector).not.toContain('AiCompareDrawer');
  });
});

describe('布局与开合', () => {
  const css = parts.AiWorkspace.slice(parts.AiWorkspace.indexOf('<style'));

  it('左右栏在宽中窄三档切换，窄屏改为抽屉，不压缩时间线', () => {
    expect(css).toContain('--left-w: 204px;');
    expect(css).toContain('--right-w: 332px;');
    expect(between(css, '@media (max-width: 1120px)', '/* 窄屏')).toContain('--right-w: 308px;');
    const narrow = between(css, '@media (max-width: 820px)', '@media (prefers-reduced-motion');
    expect(narrow).toContain('position: absolute; inset-block: 0;');
    expect(narrow).toContain('min(296px, calc(100vw - 44px))');
    expect(narrow).toContain('visibility: hidden');
  });

  it('收起的面板不可聚焦，抽屉打开时下面的内容也不可操作', () => {
    const view = template('AiWorkspace');
    expect(view).toContain('aria-label="历史对话列表" :inert="!left"');
    expect(view).toContain(':inert="!right"');
    expect(view).toContain('aria-label="对话时间线" :inert="drawer"');
    expect(view).toContain('class="tl-mask" aria-hidden="true" @click="panels.closeDrawer()"');
  });

  it('同一次 Esc 只关最上层：上下文、对比、抽屉依次处理，下拉与弹窗优先', () => {
    const escape = between(parts.AiWorkspace, 'function escape(', '\n}');
    const order = ['layered', 'contextOpen.value', 'studio.view.compareOpen', 'panels.closeDrawer()'].map(text => escape.indexOf(text));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    expect(parts.AiWorkspace).toContain("window.addEventListener('keydown', noteLayer, true);");
    expect(parts.AiWorkspace).toContain("window.removeEventListener('keydown', noteLayer, true);");
    // 检索浮层和精修自己处理 Esc，不会连带收起外层。
    expect(parts.AiComposer).toContain('dismissed.value = true;');
    expect(parts.AiRightInspector).toContain('@keydown.esc.prevent.stop="closeRefine"');
  });

  it('选中框画在最上层，四边等宽，预览格四列撑满', () => {
    expect(parts.AiTimelineIconCard).toMatch(/\.is-focused::after \{[^}]*inset: -1px;[^}]*border: 2px solid var\(--accent\)/);
    expect(parts.AiRightInspector).toContain('grid-template-columns: repeat(4, minmax(0, 1fr)); place-items: stretch;');
  });

  it.each(['AiWorkspace', 'AiConversation', 'AiTimelineNode', 'AiTimelineIconCard', 'AiTurnDecision', 'AiSessionRail', 'AiSessionItem', 'AiCompareDrawer'] as const)(
    '%s 的动效在减弱动态时停用', name => {
      expect(parts[name]).toContain('@media (prefers-reduced-motion: reduce)');
    });
});

describe('分支、底色与引用预览', () => {
  it('分支默认收起，概括直接来源和去向数量，点任意一项都能定位', () => {
    const view = template('AiRightInspector');
    expect(parts.AiRightInspector).toContain('const branchOpen = ref(false);');
    expect(view).toContain('<span>分支</span>');
    expect(view).not.toContain('<span>来源</span>');
    expect(parts.AiRightInspector).toContain("from: '来源 ' + count('from')");
    expect(parts.AiRightInspector).toContain("to: '去向 ' + count('to')");
    expect(between(view, 'id="ai-branch-body"', '</ol>')).toContain("@click=\"emit('locate', node.icon.id)\"");
    // 同一分支里靠编号区分，放不下时换行，不截断。
    expect(parts.AiRightInspector).toMatch(/\.names b \{[^}]*flex-wrap: wrap;/);
    expect(parts.AiRightInspector).toMatch(/\.names code \{[^}]*overflow-wrap: anywhere;/);
  });

  it('右侧切到深底时，对话里的卡片、澄清卡、引用和检索列表一起变，没切换时仍跟随主题', () => {
    expect(template('AiWorkspace')).toContain(`class="tl-center" :class="{ 'specimen-surface-dark': studio.dark }"`);
    expect(parts.AiRightInspector.match(/@click="studio\.dark = !studio\.dark"/g)).toHaveLength(2);
    expect(parts.AiTimelineIconCard).toContain('var(--specimen-bg, var(--bg-subtle))');
    expect(parts.AiTimelineIconCard).toContain('color: var(--specimen-ink, var(--ink))');
    for (const name of ['AiTurnDecision', 'AiTimelineNode', 'AiAtMentionPopover'] as const) expect(parts[name]).toMatch(/var\(--specimen-bg, [^;]+;[^}]*var\(--specimen-ink, /);
    // 浮层挂在 body 下，继承不到，单独给底色。对比抽屉有自己的开关。
    expect(parts.AiIconPeek).toContain("'specimen-surface-dark': dark");
    expect(parts.AiCompareDrawer).toContain('const dark = ref(false);');
  });

  it('输入栏仍是原生输入框，引用只在上面染色，不挡点击、光标和读屏', () => {
    const composer = parts.AiComposer;
    expect(template('AiComposer')).toMatch(/<div v-if="marked" ref="tint" class="tint" aria-hidden="true">/);
    expect(composer).toMatch(/\.tint \{[^}]*pointer-events: none;[^}]*color: transparent;[^}]*mix-blend-mode: lighten;/);
    expect(composer).toContain('.invert .tint { mix-blend-mode: darken; }');
    // 两层的字号、行高和内边距必须一起改，否则颜色会错位。
    expect(composer).toContain('textarea, .tint { padding: 9px 12px 4px;');
    expect(between(composer, '@media (max-width: 820px)', '\n}\n')).toContain('textarea, .tint { font-size: 16px; line-height: 1.5; }');
    expect(composer).not.toMatch(/\n\s*textarea \{[^}]*(?:font-size|line-height|padding)/);
    // 找不到的引用不上色，免得看起来像是认出来了。
    expect(composer).toContain('mentionRefs(shown.value, props.studio.icons).filter(ref => ref.iconId)');
  });

  it('悬停预览只看不点，触屏和正在选字时不出现，气泡里的引用用键盘也能看到', () => {
    expect(between(parts.AiComposer, 'function aim(', '\n}')).toMatch(/pointerType !== 'touch' && !event\.buttons && !mentioning\.value/);
    expect(parts.AiIconPeek).toContain('disable-hoverable-content');
    expect(parts.AiIconPeek).toContain('ignore-non-keyboard-focus');
    expect(parts.AiIconPeek).toContain('z-index: 130;');
    // 键盘聚焦会带动滚动，滚动又会收起浮层，所以晚一帧打开。
    expect(parts.AiIconPeek).toContain('requestAnimationFrame(() => { open.value = true; })');
    expect(template('AiIconPeek')).toContain('<TooltipRoot :open="open" @update:open="change">');
    expect(template('AiTimelineNode')).toMatch(/<AiIconPeek v-if="part\.icon"[^>]*>\s*<button type="button" class="inline-ref"/);
  });
});

describe('对话归档与删除', () => {
  it('同一个菜单里提供归档、恢复和删除，正在处理时停用并说明原因', () => {
    const rail = parts.AiSessionRail;
    expect(rail).toContain("menu.status === 'active' ? '归档对话' : '恢复对话'");
    expect(rail).toContain('删除对话…');
    expect(rail.match(/:disabled="menu\.running"/g)).toHaveLength(2);
    expect(rail).toContain('正在处理，完成或停止后可归档或删除。');
    expect(rail).toContain('已归档 ({{ archived.length }})');
    expect(parts.AiSessionItem).toContain('aria-haspopup="menu"');
  });

  it('归档后可以立即恢复，删除前写明会失去什么且不会误报成功', () => {
    const view = parts.AiWorkspace;
    expect(view).toContain("action: { label: '恢复'");
    expect(view).toContain('title="删除这段对话？"');
    expect(view).toContain('会一起删除，无法恢复。已经加入草稿的图标不受影响。');
    expect(view).toContain('可以改用归档');
    const confirm = between(view, 'async function confirmRemove()', '\n}\n');
    expect(confirm.indexOf('await studio.remove')).toBeLessThan(confirm.indexOf('removing.value = undefined'));
    expect(confirm).toContain('removeError.value = formatErrorMessage');
  });

  it('归档后只读：不能发送、微调、勾选和入稿，仍可查看与对比', () => {
    expect(parts.AiWorkspace).toContain('const frozen = computed(() => props.locked || studio.archived);');
    expect(parts.AiWorkspace).toContain('这段对话已归档，只能查看。');
    expect(parts.AiComposer).toContain(':readonly="studio.archived"');
    expect(parts.AiRightInspector).toContain('const readonly = computed(() => props.studio.archived);');
    expect(parts.AiRightInspector.match(/:disabled="readonly/g)!.length).toBeGreaterThanOrEqual(8);
    expect(parts.AiTimelineIconCard).toContain(':aria-checked="picked" :disabled="locked"');
  });
});

describe('提示与反馈', () => {
  it('高频操作不弹 Toast，只在对比满额、归档和失败时提示', () => {
    expect(parts.AiWorkspace.match(/toast\.show\(/g)).toHaveLength(3);
    expect(parts.AiWorkspace).toContain('最多同时对比 ${AI_COMPARE_MAX} 个图标');
    for (const name of names) if (name !== 'AiWorkspace') expect(parts[name]).not.toContain('useToastStore');
  });

  it('时间线等待时说明真实阶段，其他页面处理和停止都有各自说明', () => {
    expect(parts.AiConversation).toContain("studio.request.phase || '正在发送请求'");
    expect(parts.AiTimelineNode).toContain('正在其他页面处理，内容会自动更新');
    expect(parts.AiWorkspace).toContain('还在处理，完成或停止后再发送');
    for (const name of names) expect(parts[name]).not.toMatch(/正在思考|深度思考中/);
  });

  it('停止、补齐、数量与目标选择都在对应的回复里，点过之后收成一行', () => {
    const view = template('AiTurnDecision');
    expect(view.indexOf('decision?.answer')).toBeLessThan(view.indexOf("decision?.kind === 'count'"));
    for (const text of ['停止绘制', '按原要求补齐剩下', '重新 @ 选择', '选择目标图标', '单轮最多生成 4 个']) expect(view).toContain(text);
    expect(parts.AiTurnDecision).toContain('over.value ? [4, 2] : [1, 2, 3, 4]');
  });

  it('入稿确认单个和多选共用，权限、历史标识和结果未知都写明', () => {
    expect(template('AiWorkspace').match(/<AiBatchCommitModal/g)).toHaveLength(1);
    const modal = parts.AiBatchCommitModal;
    for (const text of ['{{ REUSE_TEXT }}', '{{ UNKNOWN_TEXT }}', 'READONLY_TEXT', '仅重试失败项', '不影响线上版本', '返回项目核对草稿']) expect(modal).toContain(text);
  });

  it('检索浮层不抢焦点，读屏能知道当前高亮项', () => {
    expect(parts.AiAtMentionPopover).toContain('@mousedown.prevent');
    expect(parts.AiAtMentionPopover).toContain('role="listbox"');
    expect(parts.AiComposer).toContain(":aria-activedescendant=\"mentioning && found.length ? 'ai-mention-' + active : undefined\"");
    expect(parts.AiComposer).toContain('event.isComposing || event.keyCode === 229');
  });
});
