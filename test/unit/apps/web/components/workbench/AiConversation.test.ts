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
    expect(workspaceSource).toContain('buildConversationMessages(visiblePreTurns.value, subject.value)');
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
