import { describe, expect, it } from 'vitest';
import {
  aiCommitSchema, aiTurnSchema, conversationHistory, conversationTitle, iconMention, parseIconMentions, sceneGraphics, sceneText,
  type AiConversationIcon, type AiConversationMessage,
} from '@src/shared/ai-conversation.js';

const icon = (code: string, change: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id: 'i-' + code, messageId: 'a1', code, kind: 'original', parentId: null, name: '首页', slug: 'home', note: '', topic: '首页',
  svg: '<svg viewBox="0 0 24 24"><path d="M4 4h8z"/></svg>', tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1, ...change,
});
const message = (role: AiConversationMessage['role'], turn: number, change: Partial<AiConversationMessage> = {}): AiConversationMessage => ({
  id: role[0] + String(turn), seq: turn * 2, turn, role, status: 'done', content: '', createdAt: 1, ...change,
});

describe('对话引用', () => {
  it('只按编号定位，名称中的空格与符号不影响引用', () => {
    expect(iconMention(icon('A1-2', { name: '侧边 栏@首页' }))).toBe('@侧边栏首页#A1-2');
    expect(parseIconMentions('参考 @首页#a1 和@安全 盾#B2-1-r1、@盾牌#A1-T2，改粗')).toEqual([
      { index: 3, text: '@首页#a1', name: '首页', code: 'A1' },
      { index: 25, text: '@盾牌#A1-T2', name: '盾牌', code: 'A1-T2' },
    ]);
    expect(parseIconMentions('发到 a@b.com，颜色 #FF0000')).toEqual([]);
  });

  it('标题取首句前 14 个字，去掉引用编号', () => {
    expect(conversationTitle('参考 @首页#A1 的画风，画 3 个导航图标。要简洁')).toBe('参考 首页 的画风，画 3');
    expect(conversationTitle('  \n  ')).toBe('新对话');
  });
});

describe('对话历史', () => {
  it('每轮固定一问一答，写明画了什么和还差多少，系统记录不进入历史', () => {
    const history = conversationHistory([
      message('user', 1, { content: '画 3 个导航图标', style: '圆角柔和', reference: { id: 'x', name: '旧首页' } }),
      message('assistant', 1, { target: 3, blocks: [{ type: 'process', process: { id: 'p1', kind: 'thinking', title: '构思图形', state: 'done' } }] }),
      message('system', 1, { content: '已加入草稿' }),
      message('user', 2, { content: '线条多粗合适？' }),
      message('assistant', 2, { blocks: [{ type: 'text', text: '1.75px。' }] }),
      message('user', 3, { content: '继续' }),
    ], [icon('A1', { note: '尖顶' }), icon('A2', { name: '消息' }), icon('A1-T1', { kind: 'tuned' })]);
    expect(history.map(row => row.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(history[0]!.content).toBe('画 3 个导航图标\n（风格偏好：圆角柔和；参考项目图标：旧首页）');
    expect(history[1]!.content).toBe('已画好 2 个：#A1 首页（尖顶）、#A2 消息。\n还差 1 个没有完成。');
    expect(history[3]!.content).toBe('1.75px。');
    expect(history[5]!.content).toBe('（这一轮没有完成）');
  });

  it('按轮次截取，没说完的回复注明中断', () => {
    const messages = [1, 2, 3].flatMap(turn => [
      message('user', turn, { content: '问题 ' + turn }),
      message('assistant', turn, { status: turn === 2 ? 'stopped' : 'done', blocks: [{ type: 'text', text: '回答 ' + turn }] }),
    ]);
    const history = conversationHistory(messages, [], { after: 1, before: 3 });
    expect(history).toEqual([
      { role: 'user', content: '问题 2' },
      { role: 'assistant', content: '回答 2\n\n（这条回复中途停止，没有说完）' },
    ]);
  });
});

describe('图标清单', () => {
  it('只给最近的图标，明确引用的始终列出，关注与对比单独标明', () => {
    const icons = Array.from({ length: 70 }, (_, i) => icon('A' + (i + 1), { turn: i + 1 }));
    const text = sceneText({ icons, refs: ['i-A2'], focus: 'i-A70', compare: ['i-A69', 'gone'] });
    const data = JSON.parse(text.slice(text.indexOf('{'))) as { icons: { code: string }[]; earlierNotListed: number; referenced: string[]; viewing: string; comparing: string[] };
    expect(data.icons).toHaveLength(61);
    expect(data.icons[0]!.code).toBe('A2');
    expect(data).toMatchObject({ earlierNotListed: 9, referenced: ['A2'], viewing: 'A70', comparing: ['A69'] });
    expect(sceneText({ icons: [] })).toBe('');
    expect(text).not.toContain('<svg');
  });

  it('回答问题时附上引用的图形，仅关注的过大时略去', () => {
    const big = '<svg viewBox="0 0 24 24"><path d="M' + '1 '.repeat(4000) + '"/></svg>';
    const icons = [icon('A1', { svg: big }), icon('A2', { svg: big }), icon('A3')];
    const text = sceneGraphics({ icons, refs: ['i-A1'], focus: 'i-A2', compare: ['i-A3'] });
    expect(text).toContain('#A1');
    expect(text).not.toContain('#A2');
    expect(text).toContain('#A3');
    expect(sceneGraphics({ icons })).toBe('');
  });
});

describe('请求格式', () => {
  const turn = { projectId: 'p', conversationId: '01JGZ7N8W0ABCDEFGHJKMNPQRS', prompt: '画 2 个首页图标' };
  it.each([
    { conversationId: '../secret' }, { prompt: ' ' }, { prompt: '长'.repeat(401) }, { history: [] },
    { answer: { kind: 'count', messageId: 'm', count: 1 } }, { prompt: undefined, answer: { kind: 'count', messageId: 'm', count: 5 } },
    { prompt: undefined, answer: { kind: 'option', messageId: 'm', option: '圆角' }, resume: 'm' }, { prompt: undefined },
    { compareIconIds: ['1', '2', '3', '4', '5'] },
  ])('拒绝越界或矛盾的发送 %#', change => {
    expect(aiTurnSchema.safeParse(turn).success).toBe(true);
    expect(aiTurnSchema.safeParse({ ...turn, ...change }).success).toBe(false);
  });

  it('点选答案和补齐不需要重复输入文字', () => {
    const { prompt: _, ...rest } = turn;
    expect(aiTurnSchema.safeParse({ ...rest, answer: { kind: 'count', messageId: 'm', count: 4 } }).success).toBe(true);
    expect(aiTurnSchema.safeParse({ ...rest, resume: 'm' }).success).toBe(true);
  });

  it('入稿不接受重复图标和客户端图形', () => {
    const item = { iconId: 'i', displayName: '首页', slug: 'home' };
    expect(aiCommitSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(aiCommitSchema.safeParse({ items: [item, item] }).success).toBe(false);
    expect(aiCommitSchema.safeParse({ items: [{ ...item, svg: '<svg/>' }] }).success).toBe(false);
  });
});
