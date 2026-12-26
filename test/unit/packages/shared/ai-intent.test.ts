import { expect, it } from 'vitest';
import { countAnswer, creationIntent, editIntent } from '@src/shared/ai-intent.js';

it.each(['这四种风格有什么区别', '聊聊生成四枚的预算', '不要帮我生成三个', '怎么生成图标？', '设计师一般喜欢什么', '今天做饭', '给我写代码'])(
  '讨论、否定和其他任务不触发创作 %s', text => expect(creationIntent(text)).toBeUndefined(),
);
it.each([
  ['帮我生成太阳图标', undefined], ['请生成三色太阳图标', undefined], ['画两枚太阳', 2],
  ['生成 3 枚太阳', 3], ['帮我做四个彩色太阳', 4], ['生成五枚星星', 5],
  ['生成 24×24 的太阳', undefined], ['生成2至4枚图标', undefined], ['生成三种颜色的太阳', undefined],
  ['生成24像素的太阳图标', undefined], ['生成 ３２ PX 的太阳', undefined],
  ['生成 2 px 描边的太阳', undefined], ['绘制 24 x 24 像素的太阳', undefined],
  ['画 24 * 24 的太阳', undefined], ['生成 24 个像素宽的图标', undefined],
  ['生成两个像素宽的描边图标', undefined], ['生成2个像素风太阳图标', 2],
  ['生成24像素的四枚太阳图标', 4], ['生成三枚 24px 的图标', 3],
  ['生成三种配色的太阳', undefined], ['生成 3 种不同的配色的太阳', undefined],
  ['帮我生成三种配色的四枚太阳图标', 4], ['生成4枚带三种配色的太阳', 4],
  ['生成24px、三套配色的 2 个图标', 2], ['生成 3 种颜色的五枚太阳', 5],
  ['生成三种风格的四枚图标', 4], ['生成三种太阳图标', 3],
  ['生成3太阳图标', 3], ['生成 12 枚 24 像素图标', 12],
] as const)('意图区分候选数量和描述 %s', (text, count) => expect(creationIntent(text)).toEqual({ count }));
it.each(['做三枚', '3', '3 枚', '就给我画三枚吧', '那就三枚，谢谢'])('点选和自然语言回答 %s', value => {
  expect(countAnswer(value)).toBe(3);
});
it('配色讨论和改图指令分开处理', () => {
  expect(editIntent('这四种配色有什么区别')).toBe(false);
  expect(editIntent('把单色图标改为三色')).toBe(true);
  expect(editIntent('好', [{ role: 'assistant', content: '现在上色吗？' }])).toBe(true);
  expect(editIntent('你好')).toBe(false);
});
