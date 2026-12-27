import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  prepareOriginalSvgForPreview,
  prepareSvgForPreview,
  shouldPreserveAiSvgColor,
} from '@src/web/utils/svg';

const conversationSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/workbench/AiEditorConversation.vue', import.meta.url),
  'utf8',
);
const workspaceSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/workbench/AiIconEditor.vue', import.meta.url),
  'utf8',
);
const part = (name: string) => readFileSync(new URL('../../../../../../apps/web/src/components/workbench/' + name, import.meta.url), 'utf8');
const dockSource = part('AiContextDock.vue'), turnSource = part('AiTurnBody.vue'), processSource = part('AiProcessItem.vue');
const glyphSource = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/AiGlyph.vue', import.meta.url), 'utf8');
const requestSource = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/use-ai-request.ts', import.meta.url), 'utf8');

describe('AiEditorConversation, AiIconEditor & AiGlyph M6 07–09 contract', () => {
  it('按问题显示可键盘操作的选项，移除独立数量栏与替换弹窗', () => {
    expect(conversationSource).toContain('aria-label="回答当前问题"');
    expect(conversationSource).toContain("emit('answer', decision.id, option)");
    expect(workspaceSource).toContain('decision.value?.id !== id');
    expect(workspaceSource + conversationSource).not.toMatch(/#quantity|name="quantity"|<RModal/);
  });

  it('正文、思考和工具按到达顺序混排，各自默认折叠，不出现猜测性的等待文字', () => {
    expect(turnSource).toContain('v-for="(block, i) in items"');
    expect(turnSource).toContain(':open="opened.has(block.id)"');
    expect(conversationSource.match(/:opened="opened"/g)).toHaveLength(3);
    expect(processSource).toContain(':aria-expanded="open"');
    expect(processSource).toContain(':hidden="!open"');
    expect(processSource).toContain('aria-label="思考内容"');
    expect(processSource).toContain('这段思考没有可显示的内容。');
    // 参数、结果和思考内容都只作文本节点输出。
    expect(processSource + turnSource).not.toMatch(/v-html|innerHTML/);
    // 上下文与过程互不跳转。
    expect(processSource).not.toMatch(/ContextDock|上下文窗口/);

    for (const source of [conversationSource, workspaceSource, requestSource, processSource]) {
      expect(source).not.toContain('正在思考');
      expect(source).not.toContain('已连接，等待回复');
      expect(source).not.toContain('模型正在回复');
      expect(source).not.toContain('正在确认模型');
      expect(source).not.toContain('正在读取模型');
      expect(source).not.toContain('已收到有效进展');
    }
  });

  it('版本对比只暂停输入，历史列表的收起、对比和回退仍可用', () => {
    const history = conversationSource.split('class="ver"')[1]!.split('</article>')[0]!;
    expect(history.match(/:disabled="[^"]*"/g)).toHaveLength(3);
    expect(history).not.toContain('paused');
    expect(workspaceSource).toContain(':blocked="talkLocked"');
    expect(workspaceSource).toContain('const paused = computed(() => !!compared.value || original.value)');
    expect(conversationSource).toContain(':readonly="blocked || paused"');
  });

  it('supports free chat timeline turns with 1-char natural confirmations', () => {
    expect(conversationSource).toContain('data-testid="ai-chat-turn"');
    expect(conversationSource).toContain("v-if=\"entry.kind === 'chat'\"");
    expect(conversationSource).toContain('data-testid="ai-live-turn"');
    expect(workspaceSource).toContain('draft.value.trim().length >= 1');
    expect(workspaceSource).toContain('recentMessages(buildConversationMessages(active.value, Infinity, partial.value?.id), requestContext)');
    expect(workspaceSource).toContain('appendChatTurn(active.value');
  });

  it('只编辑已有图标，不再承担新建、选图和批量加入草稿', () => {
    expect(workspaceSource).toContain("kind: 'patch'");
    expect(workspaceSource).not.toMatch(/kind: 'create'|preTurns|recoveryPrompt|新创作|再画|换一批/);
    expect(conversationSource).not.toMatch(/preTurns|新创作/);
    expect(part('ai-icon-editor.css')).not.toMatch(/\.pick-tools|\.choices/);
  });

  it('AiGlyph delegates multicolor SVGs to preserve-color preview without stripping colors or filling transparent backgrounds black', () => {
    expect(glyphSource).toContain('shouldPreserveAiSvgColor(props.svg)');
    expect(glyphSource).toContain(':preserve-color="preserveColor"');
    expect(glyphSource).not.toContain('key + \'="currentColor"\'');

    const multicolorWithTransparentRect =
      '<svg viewBox="0 0 24 24" fill="none"><rect width="24" height="24" fill="transparent"/><circle cx="12" cy="12" r="7" fill="#2563EB"/><path d="M9 12l2 2 4-4" stroke="#10B981" stroke-width="2"/></svg>';
    const preserve = shouldPreserveAiSvgColor(multicolorWithTransparentRect);
    expect(preserve).toBe(true);
    const html = preserve
      ? prepareOriginalSvgForPreview(multicolorWithTransparentRect)
      : prepareSvgForPreview(multicolorWithTransparentRect);
    expect(html).toContain('fill="none"');
    expect(html).toContain('fill="transparent"');
    expect(html).toContain('fill="#2563EB"');
    expect(html).toContain('stroke="#10B981"');
    expect(html).not.toContain('fill="currentColor"');
  });
});

it('Debug 使用独立侧轨和自适应面板，原文只通过文本节点展示', () => {
  const view = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/AiDebugOutput.vue', import.meta.url), 'utf8');
  expect(view).toContain('v-text="text"');
  expect(view).not.toMatch(/v-html|innerHTML|Markstream|<iframe|<img/);
  expect(workspaceSource).toContain('aria-expanded="debug"');
  expect(conversationSource).toContain('@container ai-studio (min-width: 1160px)');
  expect(conversationSource).toContain('grid-template-columns: minmax(0, 1fr) var(--rail) var(--panel)');
  expect(conversationSource).toContain(':slotted(.debug-toggle) { grid-area: 2 / 2 / 4 / 3; }');
  expect(conversationSource).toContain(':slotted(.debug-panel) { grid-area: 3 / 1 / 4 / 2; }');
  expect(conversationSource).toContain(':slotted(.debug-panel) { grid-area: 1 / 3 / -1 / 4; }');
});

it('按 UTF-16 对齐围栏和 CRLF 换行后的行列，分片边界定位下一片，允许末尾错误', async () => {
  const { inspectOutput } = await import('@src/web/components/workbench/ai-debug-output');
  const prefix = '\uFEFF\r\n```json\r\n';
  const part = '{\r\n"x":"🚀';
  const body = part + '\n"}';
  const value = { state: 'available' as const, call: 1, task: 'chat' as const, chunks: [prefix, part, '\n"}\r\n```'],
    input: { kind: 'fenced_json' as const, start: prefix.length, end: prefix.length + body.length } };
  const result = inspectOutput({ ...value, position: part.length });
  expect(result.body).toBe(body);
  expect(result.error).toMatchObject({ body: { line: 2, column: 8 }, raw: { line: 4, column: 8 },
    symbol: '"\\n"', chunk: 2, within: 0 });
  expect(inspectOutput({ ...value, position: body.length }).error?.symbol).toBe('输入末尾');
  const invalid = '{"s":"no", "x":no}';
  const estimated = inspectOutput({ ...value, chunks: [invalid], syntax: 'token',
    input: { kind: 'json', start: 0, end: invalid.length } });
  expect(estimated.error).toMatchObject({ estimated: true, raw: { offset: invalid.lastIndexOf('o') } });
});

it('上下文在输入区上方内联展开，只留五项信息，压缩与超限各一行', () => {
  expect(conversationSource.indexOf('<AiContextDock')).toBeLessThan(conversationSource.indexOf('<textarea'));
  expect(conversationSource.indexOf('<AiContextDock')).toBeGreaterThan(conversationSource.indexOf('class="composer"'));
  expect(conversationSource).toContain('const contextOpen = ref(false);');
  expect(conversationSource).not.toMatch(/context-ring|context-info|contextMemory/);
  for (const text of ['预计已用', '总容量', '预计剩余', '上下文精密标尺', '占用明细', '输出预留（']) expect(dockSource).toContain(text);
  expect(dockSource).toContain('v-if="compressed"');
  expect(dockSource).toContain('部分历史对话已压缩');
  expect(dockSource).toContain('v-if="blocked"');
  expect(dockSource).toContain('发送前已拦截，未降档或删减需求');
  expect(dockSource).not.toMatch(/关注|空间紧张|<details|summary|预算推演|pins/);
  expect(dockSource).toContain('渠道实际上限未知');
  expect(dockSource).toContain('部署配置');
  expect(dockSource).toContain('grid-template-rows: 0fr');
  expect(dockSource).not.toMatch(/border-radius|Popover/);
  expect(dockSource).toContain('prefers-reduced-motion');
  expect(conversationSource.indexOf('<slot name="options"')).toBeLessThan(conversationSource.indexOf('class="send stopping"'));
  const css = part('ai-icon-editor.css');
  expect(css).toContain('@container ai-options');
  expect(css).toContain('.effort-label { display: none; }');
});
