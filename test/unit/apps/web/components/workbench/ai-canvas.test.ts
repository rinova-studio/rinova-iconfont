import {
  AI_REPLY_MESSAGE_MAX,
  DEFAULT_TRANSFORM,
  aiChatMessageSchema,
  composeTransformMatrix,
  multiplyMatrices,
  isIdentityMatrix,
} from '@rinova/shared';
import { expect, it } from 'vitest';
import {
  appendChatTurn,
  buildConversationMessages,
  revise,
  previewEdit,
  resolvePreview,
  versionFeature,
  revisionTitle,
  restoreVersion,
  atLatest,
  conversationScroll,
  composeMessage,
  recoveryPrompt,
  sendsMessage,
  acceptPatch,
  board,
  commit,
  inverse,
  render,
  same,
  travel,
  workspace,
} from '@src/web/components/workbench/ai-canvas';

const item = {
  id: '1',
  name: '圆形',
  suggestedSlug: 'circle',
  svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/></svg>',
  pathLength: 0,
  repaired: false,
};
const transform = {
  ...DEFAULT_TRANSFORM,
  rotate: 90 as const,
  flipH: true,
  scale: 105,
  offsetX: 5,
};
it('每个候选独立记录，暂存不随新操作变化，撤销后修改清除重做', () => {
  const first = workspace(item),
    second = workspace({ ...item, id: '2' });
  commit(first, { svg: item.svg, transform });
  const staged = render(first.current);
  commit(first, first.initial);
  expect(render(first.current)).not.toEqual(staged);
  travel(first, true);
  expect(render(first.current)).toEqual(staged);
  travel(first, false);
  expect(same(first.current, first.initial)).toBe(true);
  travel(first, true);
  commit(first, { svg: item.svg, transform: { ...transform, scale: 110 } });
  expect(first.redo).toHaveLength(0);
  expect(second.undo).toHaveLength(0);
  expect(second.current).toEqual(second.initial);
});
it('变换后接受局部提案，复位保留局部内容，撤回回到上一份副本', () => {
  const matrix = composeTransformMatrix(board, transform);
  expect(isIdentityMatrix(multiplyMatrices(matrix, inverse(matrix)))).toBe(true);
  const w = workspace(item, transform);
  commit(w, acceptPatch(item.svg.replace('r="6"', 'r="4"'), transform));
  commit(w, { ...w.current, transform: DEFAULT_TRANSFORM });
  expect(render(w.current)).toContain('r="4"');
  travel(w, true);
  travel(w, true);
  expect(same(w.current, w.initial)).toBe(true);
});
it('非标准画板归一到 24 格并保持原比例', () => {
  const rendered = render({
    svg: '<svg viewBox="0 0 48 24"><path d="M0 0"/></svg>',
    transform: DEFAULT_TRANSFORM,
  });
  expect(rendered).toContain('viewBox="0 0 24 24"');
  expect(rendered).toContain('matrix(0.5 0 0 0.5 0 6)');
});

it('返回初稿再续改保留旧分支、各版手调与其他候选', () => {
  const w = workspace(item),
    other = workspace(item);
  revise(w, '缩小', '小圆', item.svg.replace('r="6"', 'r="3"'));
  commit(w, { ...w.current, transform });
  const hand = render(w.current);
  revise(w, '放大', '大圆', item.svg.replace('r="6"', 'r="7"'));
  travel(w, true);
  expect(w.current.version).toBe(2);
  expect(render(w.current)).toBe(hand);
  travel(w, false);
  expect(w.current.version).toBe(3);
  restoreVersion(w, 1);
  revise(w, '微调', '另一版', item.svg.replace('r="6"', 'r="5"'));
  expect(w.versions.map((v) => v.parent)).toEqual([undefined, 1, 2, 1]);
  restoreVersion(w, 2);
  expect(render(w.current)).toBe(hand);
  expect(w.redo).toEqual([]);
  expect(other.versions).toHaveLength(1);
  expect(render(other.current)).toBe(item.svg);
});
it('普通发送清空原文，点选、重试和确认不覆盖新输入，补缺显示已确认的数目', () => {
  expect(composeMessage('  按推荐画，不加文字。 ')).toEqual({ prompt: '按推荐画，不加文字。', remaining: '' });
  expect(composeMessage('还在编辑', '1 枚')).toEqual({ prompt: '1 枚', remaining: '还在编辑' });
  expect(composeMessage('新输入', '上次失败的内容')?.remaining).toBe('新输入');
  expect(composeMessage('  　')).toBeUndefined();
  expect(composeMessage('a'.repeat(400))?.prompt).toHaveLength(400);
  expect(composeMessage('a'.repeat(401))).toBeUndefined();
  expect(recoveryPrompt(1, 0)).toContain('本轮共 1 枚');
  expect(recoveryPrompt(4, 2)).toContain('剩余 2 枚');
});
it('长对话发送后跟随新消息、进度和选项，布局重置或迟到的滚动事件不进入回看', () => {
  const scroll = conversationScroll();
  const flow = { clientHeight: 400, scrollHeight: 2300, scrollTop: 1900 };
  flow.scrollHeight += 100;
  expect(scroll.update(flow, true)).toBe(false);
  expect(flow.scrollTop).toBe(2000);
  flow.scrollTop = 0;
  expect(scroll.update(flow)).toBe(false);
  expect(atLatest(flow)).toBe(true);
  for (const height of [2460, 2720, 2850, 2820]) {
    flow.scrollHeight = height;
    expect(scroll.update(flow)).toBe(false);
    expect(atLatest(flow)).toBe(true);
  }
});

it('还没有对话时从头显示引导，展开面板压缩高度也不滚到底部', () => {
  const scroll = conversationScroll();
  const flow = { clientHeight: 400, scrollHeight: 380, scrollTop: 0 };
  scroll.update(flow, false, false);
  flow.clientHeight = 210;
  expect(scroll.update(flow, false, false)).toBe(false);
  expect(flow.scrollTop).toBe(0);
  // 从长对话回到空会话时也从头开始，用户自己滚动后保持原位。
  flow.scrollTop = 170;
  scroll.update(flow, true, false);
  expect(flow.scrollTop).toBe(0);
  flow.scrollTop = 60;
  expect(scroll.update(flow, false, false)).toBe(false);
  expect(flow.scrollTop).toBe(60);
  scroll.update(flow, true);
  expect(atLatest(flow)).toBe(true);
});

it('主动回看时流式内容和完成状态不抢位置，回到底部或再次发送后恢复跟随', () => {
  const scroll = conversationScroll();
  const flow = { clientHeight: 400, scrollHeight: 2300, scrollTop: 1900 };
  scroll.update(flow);
  scroll.interact();
  flow.scrollTop = 140;
  expect(scroll.update(flow)).toBe(true);
  scroll.endInteraction();
  flow.scrollHeight += 300;
  expect(scroll.update(flow)).toBe(true);
  expect(flow.scrollTop).toBe(140);
  flow.scrollTop = 2200;
  expect(scroll.update(flow)).toBe(false);
  flow.scrollHeight += 100;
  scroll.update(flow);
  expect(atLatest(flow)).toBe(true);
  scroll.interact();
  flow.scrollTop = 0;
  expect(scroll.update(flow)).toBe(true);
  expect(scroll.update(flow, true)).toBe(false);
  expect(atLatest(flow)).toBe(true);
  expect(scroll.update({ ...flow, clientHeight: 0 })).toBe(false);
});

it('最新消息使用两像素容差，组字或换行时不发出请求', () => {
  const el = { clientHeight: 100, scrollTop: 98, scrollHeight: 200 };
  expect(atLatest(el)).toBe(true);
  expect(atLatest({ ...el, scrollTop: 97.9 })).toBe(false);
  expect(atLatest({ ...el, scrollHeight: 90, scrollTop: 0 })).toBe(true);
  const e = { key: 'Enter', shiftKey: false, keyCode: 13, isComposing: false };
  expect(sendsMessage(e)).toBe(true);
  expect(sendsMessage({ ...e, shiftKey: true })).toBe(false);
  expect(sendsMessage({ ...e, keyCode: 229 })).toBe(false);
  expect(sendsMessage({ ...e, isComposing: true })).toBe(false);
});

it('各候选单独维护显示名称与英文标识且保留初始值作为回退', () => {
  const first = workspace(item);
  const second = workspace({ ...item, id: '2', name: '方形', suggestedSlug: 'square' });
  first.candidate.name = '徽章圆';
  first.candidate.suggestedSlug = 'badge-circle';
  first.slugTouched = true;
  expect(first.initialName).toBe('圆形');
  expect(first.initialSlug).toBe('circle');
  expect(first.candidate.name).toBe('徽章圆');
  expect(first.candidate.suggestedSlug).toBe('badge-circle');
  expect(second.candidate.name).toBe('方形');
  expect(second.candidate.suggestedSlug).toBe('square');
  expect(second.slugTouched).toBe(false);
  expect(item.name).toBe('圆形');
  expect(item.suggestedSlug).toBe('circle');
});

const tool = (id: string) => ({ id, type: 'process' as const,
  process: { id, kind: 'tool' as const, state: 'done' as const, title: '候选生成与图形校验', tool: 'svg_generate_verify' as const } });

it('按时间顺序记录纯文字交流与版本修订，组装最近多轮对话上下文且不影响撤销栈', () => {
  const preTurns = [
    {
      id: 'pre-1',
      kind: 'chat' as const,
      prompt: '聊聊天气图标的配色',
      reply: '可以用暖橙搭配明黄，需要现在生成吗？',
    },
  ];
  const w = workspace(item, DEFAULT_TRANSFORM, '好，生成吧', {
    blocks: [tool('p1')],
    reply: '已生成初稿。',
  });
  appendChatTurn(w, {
    prompt: '能不能再加个蓝色点缀？先说说看',
    reply: '可以在外圈加深蓝描边，需要现在修改吗？',
  });
  revise(w, '按这个改', '已增加深蓝外圈', item.svg.replace('r="6"', 'r="7"'), {
    blocks: [tool('p2')],
    reply: '已添加深蓝外圈并保留透明背景。',
  });

  expect(w.entries.map((e) => e.kind)).toEqual(['revision', 'chat', 'revision']);
  expect(w.versions.map(v => v.blocks?.[0]?.id)).toEqual(['p1', 'p2']);

  const messages = buildConversationMessages(preTurns, w);
  expect(messages).toEqual([
    { role: 'user', content: '聊聊天气图标的配色' },
    { role: 'assistant', content: '可以用暖橙搭配明黄，需要现在生成吗？' },
    { role: 'user', content: '好，生成吧' },
    { role: 'assistant', content: '已生成初稿。' },
    { role: 'user', content: '能不能再加个蓝色点缀？先说说看' },
    { role: 'assistant', content: '可以在外圈加深蓝描边，需要现在修改吗？' },
    { role: 'user', content: '按这个改' },
    { role: 'assistant', content: '已添加深蓝外圈并保留透明背景。' },
  ]);
});

it('中断的回复带标注进入上下文，重新生成时不重复同一问题，补完后恢复为完整原文', () => {
  const chat = (id: string, prompt: string, reply: string, incomplete?: boolean) =>
    ({ id, kind: 'chat' as const, prompt, reply, incomplete });
  const turns = [chat('a', '聊聊配色', '可以用暖橙。'), chat('b', '列三个方案', '一、暖橙配明黄。二、', true)];
  expect(buildConversationMessages(turns)).toEqual([
    { role: 'user', content: '聊聊配色' },
    { role: 'assistant', content: '可以用暖橙。' },
    { role: 'user', content: '列三个方案' },
    { role: 'assistant', content: '一、暖橙配明黄。二、\n\n（这条回复中途停止，没有说完）' },
  ]);
  expect(buildConversationMessages(turns, undefined, Infinity, 'b')).toEqual(buildConversationMessages(turns.slice(0, 1)));

  const w = workspace(item, undefined, '画个圆形');
  w.entries.push(chat('c', '讲讲线宽', '建议 1.5 到', true));
  expect(buildConversationMessages([], w).map(m => m.content)).toEqual(['画个圆形', '初稿', '讲讲线宽',
    '建议 1.5 到\n\n（这条回复中途停止，没有说完）']);
  expect(buildConversationMessages([], w, Infinity, 'c')).toHaveLength(2);
  // 补完后轮次位置不变，已整理的历史范围不会错位。
  Object.assign(w.entries.at(-1)!, { reply: '建议 1.5 到 2。', incomplete: false });
  expect(buildConversationMessages([], w)).toHaveLength(4);
  expect(buildConversationMessages([], w).at(-1)?.content).toBe('建议 1.5 到 2。');
});

it('长回复完整进入上下文，超出上限时保留开头并注明，结果始终能通过接口校验', () => {
  const send = (reply: string, incomplete?: boolean) =>
    buildConversationMessages([{ id: 'a', kind: 'chat', prompt: '讲讲构图', reply, incomplete }]);
  const long = '构图说明。'.repeat(1200);
  expect(send(long)[1]!.content).toBe(long);
  const limit = '长'.repeat(AI_REPLY_MESSAGE_MAX);
  expect(send(limit)[1]!.content).toBe(limit);
  // 截断点落在表情中间时不留下半个字符。
  const emoji = send('甲' + '😀'.repeat(AI_REPLY_MESSAGE_MAX))[1]!.content;
  expect(emoji.endsWith('😀\n\n（后文较长，已省略）')).toBe(true);
  // 有落单的半个字符时编码会抛错。
  expect(() => encodeURIComponent(emoji)).not.toThrow();
  for (const messages of [send(long), send(limit), send(limit + '。'), send(limit, true),
    send('甲' + '😀'.repeat(AI_REPLY_MESSAGE_MAX)), send('短', true)]) {
    expect(aiChatMessageSchema.array().safeParse(messages).success).toBe(true);
  }
});

it('上下文接口放宽助手回复的长度，用户消息仍限 2000 字', () => {
  const check = (role: 'user' | 'assistant', length: number) =>
    aiChatMessageSchema.safeParse({ role, content: '字'.repeat(length) }).success;
  expect([check('user', 2000), check('user', 2001), check('assistant', 8000), check('assistant', 8001)])
    .toEqual([true, false, true, false]);
  expect(aiChatMessageSchema.safeParse({ role: 'assistant', content: '  ' }).success).toBe(false);
});

it('待确认图形可以接着讨论和修改，接受时只提交最终预览及其原始修改记录', () => {
  const w = workspace(item);
  const first = previewEdit(w, item.svg.replace('r="6"', 'r="4"'), '缩小', '改为小圆');
  appendChatTurn(w, { prompt: '这个尺寸合适吗？', reply: '可以继续放大一点' });
  expect(w.versions).toHaveLength(1);
  expect(render(w.current)).toBe(item.svg);
  const next = previewEdit(w, first.svg.replace('r="4"', 'r="5"'), '稍微放大', '改为中圆', { reply: '中圆。', blocks: [tool('p1')], choice: true });
  appendChatTurn(w, { prompt: '聊聊配色', reply: '橙色' });
  w.draft = '尚未发送';
  expect(buildConversationMessages([], w).at(-1)?.content).toBe('橙色');
  resolvePreview(w, next, true);
  expect(w.versions).toHaveLength(2);
  expect(w.versions[1]).toMatchObject({ parent: 1, prompt: '稍微放大', reply: '中圆。', choice: true, blocks: [{ id: 'p1' }] });
  expect(w.entries.at(-1)).toMatchObject({ kind: 'chat', prompt: '聊聊配色' });
  expect(render(w.current)).toContain('r="5"');
  expect(w.draft).toBe('尚未发送');
  const discarded = previewEdit(w, first.svg, '再缩小', '小圆');
  resolvePreview(w, discarded, false);
  expect(render(w.current)).toContain('r="5"');
  expect(w.versions).toHaveLength(2);
});

it('连续预览仅在接受后切换说明与配色，放弃及恢复按实际版本显示', () => {
  const svg = '<svg viewBox="0 0 24 24"><path fill="#2563EB" d="M2 14Q12 0 22 14Z"/><circle fill="#FACC15" cx="12" cy="19" r="2"/></svg>';
  const w = workspace({ ...item, svg, name: '蓝雨伞', feature: '蓝伞黄雨' });
  const purple = previewEdit(w, svg.replace('#2563EB', '#8233CC'), '改伞', '紫色伞面');
  const pink = previewEdit(w, purple.svg.replace('#FACC15', '#FF4477'), '再改雨', '粉色雨滴', undefined, purple);
  expect(versionFeature(w)).toBe('蓝伞黄雨');
  resolvePreview(w, pink, true);
  expect(revisionTitle(w.versions[1]!)).toBe('紫色伞面 · 粉色雨滴');
  expect(versionFeature(w)).toBe('当前配色 #8233CC · #FF4477');
  resolvePreview(w, previewEdit(w, svg, '改回去', '蓝伞'), false);
  expect(versionFeature(w)).toBe('当前配色 #8233CC · #FF4477');
  restoreVersion(w, 1);
  expect(versionFeature(w)).toBe('蓝伞黄雨');
  restoreVersion(w, 2);
  expect(w.current.svg).toBe(pink.svg);
  expect(versionFeature(w)).not.toContain('蓝');
});

it('放弃修改只在正文末尾注明，过程记录和先后顺序不变', () => {
  const w = workspace(item);
  const blocks = [{ id: 't1', type: 'text' as const, text: '改成小圆。' }, tool('p1')];
  const preview = previewEdit(w, item.svg.replace('r="6"', 'r="4"'), '缩小', '小圆', { reply: '改成小圆。', blocks });
  resolvePreview(w, preview, false);
  expect(preview.turn.reply).toBe('改成小圆。（已放弃）');
  expect(preview.turn.blocks).toEqual([{ ...blocks[0], text: '改成小圆。（已放弃）' }, blocks[1]]);
  expect(blocks[0]).toHaveProperty('text', '改成小圆。');
});

it('没有生效的提问留在对话里回看，不进入后续上下文', () => {
  const w = workspace(item, undefined, '画个圆形');
  w.entries.push({ id: 'failed-1', kind: 'chat', prompt: '把圆切成两半', reply: '', outcome: 'failed', blocks: [tool('p1')] });
  expect(buildConversationMessages([], w).map(m => m.content)).toEqual(['画个圆形', '初稿']);
  expect(w.entries).toHaveLength(2);
});
