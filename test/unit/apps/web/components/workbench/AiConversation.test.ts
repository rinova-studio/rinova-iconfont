import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  prepareOriginalSvgForPreview,
  prepareSvgForPreview,
  shouldPreserveAiSvgColor,
} from '@src/web/utils/svg';

const conversationSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/workbench/AiConversation.vue', import.meta.url),
  'utf8',
);
const workspaceSource = readFileSync(
  new URL('../../../../../../apps/web/src/components/workbench/AiWorkspace.vue', import.meta.url),
  'utf8',
);
const glyphSource = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/AiGlyph.vue', import.meta.url), 'utf8');
const requestSource = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/use-ai-request.ts', import.meta.url), 'utf8');

describe('AiConversation, AiWorkspace & AiGlyph M6 07–09 contract', () => {
  it('按问题显示可键盘操作的选项，移除独立数量栏与替换弹窗', () => {
    expect(conversationSource).toContain('aria-label="回答当前问题"');
    expect(conversationSource).toContain("emit('answer', decision.id, option)");
    expect(workspaceSource).toContain('decision.value?.id !== id');
    expect(workspaceSource + conversationSource).not.toMatch(/#quantity|name="quantity"|<RModal/);
  });

  it('progressively renders reasoning summary only when returned by API and removes generic thinking/waiting filler text', () => {
    expect(conversationSource).toContain('v-if="turn.reasoning"');
    expect(conversationSource).toContain('v-if="entry.reasoning"');
    expect(conversationSource).toContain('v-if="entry.rev.reasoning"');
    expect(conversationSource).toContain('v-if="liveReasoning"');
    expect(conversationSource).toContain('data-testid="ai-reasoning-summary"');
    expect(conversationSource).toContain('<span>推理摘要</span>');

    for (const source of [conversationSource, workspaceSource, requestSource]) {
      expect(source).not.toContain('正在思考');
      expect(source).not.toContain('已连接，等待回复');
      expect(source).not.toContain('模型正在回复');
      expect(source).not.toContain('正在确认模型');
      expect(source).not.toContain('正在读取模型');
    }
  });

  it('supports pre-creation and in-candidate free chat timeline turns with 1-char natural confirmations', () => {
    expect(conversationSource).toContain('v-for="turn in preTurns"');
    expect(conversationSource).toContain('data-testid="ai-chat-turn"');
    expect(conversationSource).toContain("v-if=\"entry.kind === 'chat'\"");
    expect(conversationSource).toContain('data-testid="ai-live-turn"');
    expect(workspaceSource).toContain('draft.value.trim().length >= 1');
    expect(workspaceSource).toContain('recentMessages(buildConversationMessages(visiblePreTurns.value, subject.value, Infinity, partial.value?.id), requestContext)');
    expect(conversationSource).toContain('aria-label="查看上下文用量和摘要"');
    expect(conversationSource).toContain('contextMemory.pins');
    expect(workspaceSource).toContain('appendChatTurn(subject.value');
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
  expect(workspaceSource.split('<template #actions>')[1]!.split('</template>')[0]).not.toContain('Debug');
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

it('用量环和选择器同排，未知容量保留细实线，会话估算叠加单段弧，详情区分参考与配置', () => {
  const controls = conversationSource.split('<div class="options">')[1]!.split('<slot name="options"')[0]!;
  expect(controls).toContain('class="context-ring"');
  expect(controls).toContain('上下文容量未知');
  expect(controls.match(/<circle[^>]+\/>/g)?.[0]).not.toContain('dash');
  expect(controls).toContain('meter.ratio != null');
  expect(controls).toContain('<section class="context-info">');
  expect(controls).toContain('side="top" :side-offset="contextOffset"');
  expect(controls).toContain(':title="capacityTitle"');
  expect(controls).not.toMatch(/估算明细|尚未压缩历史|按下次正常对话|当前未挂载工具/);
  expect(controls).toContain('contextMemory?.summary || contextMemory?.pins.length');
  expect(conversationSource).toContain('background-color: var(--bg, #fff)');
  expect(conversationSource).toContain('width: min(318px, 100vw - 24px');
  expect(controls).toContain('PopoverPortal');
  expect(controls).not.toContain('cacheLabel');
  expect(workspaceSource).not.toContain('requestContext.usage');
  expect(conversationSource.indexOf('<slot name="options"')).toBeLessThan(conversationSource.indexOf('class="send stopping"'));
  expect(controls).toContain('stroke-dasharray="100"');
  expect(conversationSource).toContain('渠道实际上限未知');
  expect(conversationSource).toContain("return '预计已用 ' + exact(meter.value.used)");
  expect(conversationSource).toContain("{ name: '预计剩余', value: meter.value.remaining }");
  expect(controls).toContain("row.name === '预计剩余' ? remainingLabel(row.value, meter.total)");
  expect(conversationSource).toContain('部署配置');
  expect(workspaceSource).toContain(':context-reference="model?.contextReference"');
  const css = readFileSync(new URL('../../../../../../apps/web/src/components/workbench/ai-workspace.css', import.meta.url), 'utf8');
  expect(css).toContain('@container ai-options');
  expect(css).toContain('.effort-label { display: none; }');
});
