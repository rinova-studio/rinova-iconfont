import { AI_PROMPT_MAX, type AiConversationIcon, type AiConversationMessage } from '@rinova/shared';
import { describe, expect, it } from 'vitest';
import {
  appendMention, drawNote, drawState, failureText, insertMention, lineage, mentionQuery, savedBlocks, searchIcons,
  textParts, turnBlocks, variantLabel,
} from '@src/web/components/workbench/ai-timeline';

const icon = (id: string, extra: Partial<AiConversationIcon> = {}): AiConversationIcon => ({
  id, messageId: 'a1', code: 'A1', kind: 'original', parentId: null, name: '极简灯塔', slug: 'lighthouse', note: '', topic: '灯塔',
  svg: '<svg/>', tune: null, locked: false, turn: 1, committedIconId: null, createdAt: 1, ...extra,
});
const message = (extra: Partial<AiConversationMessage> = {}): AiConversationMessage => ({
  id: 'a1', seq: 2, turn: 1, role: 'assistant', status: 'done', content: '', createdAt: 1, ...extra,
});
const process = (id: string, state: 'running' | 'done' = 'done') => ({ id, kind: 'thinking' as const, state, title: '理解要求' });

const root = icon('i1');
const derived = icon('i2', { code: 'A1-1', kind: 'derived', parentId: 'i1', note: '加粗版', messageId: 'a2', turn: 2 });
const tuned = icon('i3', { code: 'A1-1-T1', kind: 'tuned', parentId: 'i2', messageId: 'a2', turn: 2 });
const refined = icon('i4', { code: 'A1-R1', kind: 'refined', parentId: 'i1', messageId: 'a3', turn: 3 });
const other = icon('i5', { code: 'B1', name: '帆船', slug: 'boat', topic: '海边', turn: 4 });
const icons = [root, derived, tuned, refined, other];

describe('来源与变体', () => {
  it('来源只列直接祖先，不混入同一批的兄弟图标，循环或缺失时停下', () => {
    expect(lineage(icons, 'i3').map(item => item.code)).toEqual(['A1', 'A1-1', 'A1-1-T1']);
    expect(lineage(icons, 'i4').map(item => item.code)).toEqual(['A1', 'A1-R1']);
    expect(lineage(icons, 'i5').map(item => item.code)).toEqual(['B1']);
    expect(lineage(icons, 'missing')).toEqual([]);
    expect(lineage([icon('x', { parentId: 'y' }), icon('y', { parentId: 'x' })], 'x')).toHaveLength(2);
    expect(lineage([tuned], 'i3').map(item => item.id)).toEqual(['i3']);
  });

  it('变体优先用说明，没有说明时按来源方式命名', () => {
    expect(icons.map(variantLabel)).toEqual(['原图', '加粗版', '手调', '局部精修', '原图']);
  });
});

describe('出图结果', () => {
  it('手调副本不占名额，缺口按目标计算，不会出现负数', () => {
    const turn = message({ id: 'a2', target: 2, rejected: 1 });
    expect(drawState(turn, icons)).toEqual({ target: 2, made: 1, missing: 1, rejected: 1 });
    expect(drawState(message({ id: 'a2', target: 1 }), [derived, icon('i6', { messageId: 'a2' })])).toMatchObject({ made: 2, missing: 0 });
    expect(drawState(message(), icons)).toBeUndefined();
  });

  it('气泡只说实际发生的结果，不编造设计理由', () => {
    const plain = (extra: Partial<AiConversationMessage>, own: AiConversationIcon[] = []) => drawNote(message({ target: 2, ...extra }), own);
    expect(plain({ status: 'running' })).toBe('正在按要求画图标，一共 2 个，画好一个显示一个。');
    expect(plain({ status: 'running' }, [root])).toContain('还差 1 个');
    expect(plain({}, [root, icon('i9')])).toBe('画好了 2 个。');
    expect(plain({ status: 'failed' }, [root])).toBe('画好的 1 个已保留，还差 1 个。');
    expect(plain({ status: 'stopped' }, [root])).toBe('已停止，画好的 1 个已保留，还差 1 个。');
    expect(plain({ status: 'stopped' })).toBe('已停止，这一轮还没有画好的图标。');
    expect(drawNote(message(), [])).toBe('');
  });

  it('基于已有图标出图时点明来源编号，并说明原图保留', () => {
    const turn = message({ id: 'a2', target: 1, sourceId: 'i1' });
    expect(drawNote({ ...turn, status: 'running' }, [root])).toBe('正在基于 #A1 画新版本，一共 1 个，原图保留。');
    expect(drawNote(turn, icons)).toBe('基于 #A1 画好了 1 个新版本，原图保留。');
    expect(drawNote({ ...turn, id: 'a3', status: 'running' }, [root], true)).toBe('正在精修 #A1 框选的部分，原图保留。');
    expect(drawNote({ ...turn, id: 'a3' }, icons, true)).toBe('已改好 #A1 框选的部分，原图保留。');
  });

  it('失败原因用中文说明，未知代码不直接显示', () => {
    expect(failureText({ error: 'rate_limit' })).toContain('限流');
    expect(failureText({ error: 'toString' })).toBe('这一轮没有完成，请重试。');
    expect(failureText({})).toBe('这一轮没有完成，请重试。');
  });
});

describe('过程记录', () => {
  it('写入前后编号不变，已展开的记录不会收起，空白正文不占位', () => {
    const live = [
      { id: 'unit-0', type: 'process' as const, process: process('p1', 'running'), since: 5 },
      { id: 'unit-1', type: 'text' as const, text: '好的' },
    ];
    const before = turnBlocks(message(), live);
    const after = turnBlocks(message({ blocks: savedBlocks(live) }));
    expect(before.map(block => block.id)).toEqual(['a1-0', 'a1-1']);
    expect(after.map(block => block.id)).toEqual(before.map(block => block.id));
    // 计时起点只在当前页面使用，不写入对话。
    expect(JSON.stringify(savedBlocks(live))).not.toContain('since');
    expect(turnBlocks(message({ blocks: [{ type: 'text', text: ' \n' }, { type: 'text', text: '保留' }] })).map(block => block.id)).toEqual(['a1-0']);
  });
});

describe('引用', () => {
  const refs = [{ code: 'A1', name: '极简灯塔', iconId: 'i1' }, { code: 'B1', name: '帆船', iconId: null }];

  it('旧消息按发送时记下的编号还原，之后改名或删除都不影响，邮箱和未知编号按原文显示', () => {
    expect(textParts('把 @旧名字#A1 和 @帆船#b1 放一起', refs)).toEqual([
      { type: 'text', text: '把 ' }, { type: 'mention', name: '极简灯塔', code: 'A1', iconId: 'i1' },
      { type: 'text', text: ' 和 ' }, { type: 'mention', name: '帆船', code: 'B1', iconId: null },
      { type: 'text', text: ' 放一起' },
    ]);
    expect(textParts('发到 a@b.com 的 @谁#C9', refs)).toEqual([{ type: 'text', text: '发到 a@b.com 的 @谁#C9' }]);
    expect(textParts('')).toEqual([]);
  });

  it('光标前有未写完的 @ 才弹出，写完整的引用后面不再弹出', () => {
    expect(mentionQuery('参考 @', 4, icons)).toBe('');
    expect(mentionQuery('参考 @灯塔 后面', 6, icons)).toBe('灯塔');
    expect(mentionQuery('参考 @极简灯塔#A1', 11, icons)).toBeUndefined();
    expect(mentionQuery('参考 @极简灯塔#A1', 8, icons)).toBe('极简灯塔');
    expect(mentionQuery('没有引用', 4, icons)).toBeUndefined();
    expect(mentionQuery('@灯塔 空格后', 7, icons)).toBeUndefined();
  });

  it('按编号、名称、变体、主题、轮次与状态检索，编号完全一致的在最前，其余从新到旧', () => {
    const codes = (query: string, through?: number) => searchIcons(icons, query, through).map(item => item.code);
    expect(codes('')).toEqual(['B1', 'A1-R1', 'A1-1-T1', 'A1-1', 'A1']);
    expect(codes('a1')).toEqual(['A1', 'A1-R1', 'A1-1-T1', 'A1-1']);
    expect(codes('#A1-1')).toEqual(['A1-1', 'A1-1-T1']);
    expect(codes('加粗')).toEqual(['A1-1']);
    expect(codes('手调')).toEqual(['A1-1-T1']);
    expect(codes('海边')).toEqual(['B1']);
    expect(codes('第2轮')).toEqual(['A1-1-T1', 'A1-1']);
    expect(codes('早期', 1)).toEqual(['A1']);
    expect(codes('早期')).toEqual([]);
    expect(codes('不存在')).toEqual([]);
    expect(icons[0]).toBe(root);
  });

  it('插入时替换正在输入的部分并留一个空格，超出上限时保留原文', () => {
    expect(insertMention('参考 @灯 画两个', 5, root)).toEqual({ text: '参考 @极简灯塔#A1 画两个', caret: '参考 @极简灯塔#A1 '.length });
    expect(insertMention('', 0, other)).toEqual({ text: '@帆船#B1 ', caret: 7 });
    expect(appendMention('参考', root)).toBe('参考 @极简灯塔#A1 ');
    expect(appendMention('', root)).toBe('@极简灯塔#A1 ');
    const full = '字'.repeat(AI_PROMPT_MAX - 3);
    expect(insertMention(full, full.length, root)).toEqual({ text: full, caret: full.length });
    expect(appendMention(full, root)).toBe(full);
  });
});
