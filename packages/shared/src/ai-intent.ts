import type { AiChatMessage } from './ai.js';

export interface AiDecision {
  kind: 'count' | 'discussion';
  options: string[];
}

const numbers = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
function numberOf(value: string) {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === '两' || value === '俩') return 2;
  const index = numbers.indexOf(value);
  return index < 0 ? Infinity : index;
}

export function countAnswer(text: string): number | undefined {
  const match = /^(?:好,?|那|就|请|帮我|给我|先|只|还是|可以|我|想|做|要|来|选|生成|画|改为|改成|出|确定|数量|为|是|总共|一共|需要|用|定)*([\d零一二两三四五六七八九十百俩]+)(?:枚|个|款|套|张|种|幅|份)?(?:图标|方案|候选)?(?:就好|即可|就行|吧|了|谢谢|[。,!])*$/.exec(text.normalize('NFKC').replace(/\s/g, ''));
  return match ? numberOf(match[1]!) : undefined;
}

// “按你推荐的画吧”是在采纳方案。只接受明确的执行语句，保留“推荐的画法”等讨论。
function acceptsDrawingPlan(text: string) {
  const compact = text.replace(/\s/g, '');
  if (/[?？]|吗[。！!]*$|只聊|只讨论|先聊|先讨论|会不会|能不能/.test(compact)) return false;
  const plan = /(?:^|[，,。！!])(?:好[的啊呀]?|那|就|请|直接)*(?:按照?|照着?|采用|用)(?:你们?的?)?(?:刚才的?|上面的?)?(?:推荐|建议)的?(?:方案|方向|风格)?[，,]?/;
  const match = plan.exec(compact);
  if (!match) return false;
  const action = compact.slice(match.index + match[0].length);
  return /^(?:来|帮我|直接)*(?:画|绘制|生成|做|出图|来)(?=吧|[一二两三四五六七八九十\d几]|[，,。！!]|$)/.test(action);
}

// 兼容只返回正文的渠道。限定为独立数量问句，不能从讨论里的举例推断授权。
export function asksIconCount(reply: string) {
  return /^(?:请问[，,]?)?(?:这次|本次|你|您|要|想|希望|需要|打算|准备|我|帮你|为你)*(?:生成|绘制|画|做)(?:几|多少)(?:枚|个|款)(?:图标|方案|候选)?(?:呢|呀)?[?？]$/.test(reply.replace(/[\s*]/g, ''));
}

export function isCountRange(text: string) {
  return /^(?:画|要|做|生成)?[零一二两三四五六七八九十\d]+(?:[-~至到或]|或者)[零一二两三四五六七八九十\d]+(?:枚|个|款)?[。!]*$/.test(text.normalize('NFKC').replace(/\s/g, ''));
}

export function isDiscussion(text: string) {
  if (/^(?:你好|您好|早上好|晚上好|谢谢|hi|hello)[!！。.，,\s]*$/i.test(text) ||
      /^(?:只聊|只讨论|先聊聊|只谈|你觉得|你怎么看|能不能先)|(?:会不会|怎么样)[。！!]*$/.test(text)) return true;
  if (/(?:不要|不用|先不|暂不|不想|无需|别|不必)(?:再|直接|现在|帮我|给我|马上)*(?:生成|制作|设计|创建|做|画|绘制|修改|改|调整|上色)|\b(?:do not|don't)\b/i.test(text)) return true;
  if (/^(?:如果|假如|假设|能否先|怎么看|如何|怎么|为什么|是否|讨论|聊聊|比较|介绍|解释|分析|说说|对比)|区别|什么区别|哪个好|哪种|什么颜色|有什么|有什么用|怎么做|怎么画|怎么生成|设计师|生成式/.test(text)) return true;
  return /(?:建议|推荐|[?？]|吗[。！!]*$)/i.test(text)
    && !acceptsDrawingPlan(text)
    && !/(?:请|帮我|给我|现在|直接)(?:生成|制作|画|绘制|做|修改|改成|调整|上色)/.test(text);
}

export function editIntent(prompt: string, history: AiChatMessage[] = []) {
  if (isDiscussion(prompt)) return false;
  const last = history.at(-1);
  if (last?.role === 'assistant' && /修改|调整|上色|改成|改为|重绘/.test(last.content) &&
      /[?？]|吗/.test(last.content) && /^(好[的啊呀]?|可以|确认|行|是的|对|开始|嗯)[。！!]*$/.test(prompt)) return true;
  return /改|调|设为|换|替换|涂|上色|着色|填充|绘|画|加|增|删|去掉|移|挪|转|放大|缩|减|变|简化|优化|圆润|细化|粗一|细一|大一|小一|一点|居中|翻转|对齐|\b(?:edit|modify|change|make|remove|add|color|resize|rotate)\b/i.test(prompt);
}

export function creationIntent(prompt: string, history: AiChatMessage[] = []) {
  const text = prompt.normalize('NFKC').trim();
  const last = history.at(-1);
  const confirmed = acceptsDrawingPlan(text) || (last?.role === 'assistant' && /生成|画图|绘制/.test(last.content)
    && /[?？]|吗/.test(last.content) && /^(好[的啊呀]?|可以|确认|行|是的|对|开始|嗯)[。！!]*$/.test(text));
  if (isDiscussion(text) || /(?:周报|文章|故事|代码|脚本|论文|合同|邮件|视频|简历|菜谱|做饭)/.test(text)) return;
  if (!confirmed && !/(?:生成|绘制|画出|画一|画个|画几|设计(?:一|两|三|四|五|几|个|\d|.*图标)|制作|创建|来[一二两三四五六七八九十\d几]|[帮给]我画|做[一二两三四五六七八九十\d几]|请画|^画(?!布)|^做.*图标|[帮给]我做|按.{0,10}画|\b(?:generate|create|draw|make|design)\b)/i.test(text)) return;
  if (/\d+\.\d+\s*(?:枚|个|款|套|张)|[一二两三四五六七八九十\d]+\s*[-~至到或]\s*[一二两三四五六七八九十\d]+\s*(?:枚|个|款|套|张)/.test(text)) {
    return { count: undefined };
  }
  // 只在提取数量时排除属性描述，发送和补缺仍沿用完整提示词。
  const countText = text
    .replace(/[\d零一二两三四五六七八九十百俩]+\s*(?:种|套|款)\s*(?:不同的?\s*)?(?:配色|颜色|色|风格|尺寸)/g, ' ')
    .replace(/[\d零一二两三四五六七八九十百俩]+\s*个\s*像素(?!风)/g, ' ')
    .replace(/\d+\s*(?:[x×*]\s*\d+\s*)?(?:像素|px|pixels?|pt|dp|mm|cm)/gi, ' ');
  // “枚”直接指明候选数，优先于“种”等也可描述图标属性的量词。
  const value = countText.match(/([\d零一二两三四五六七八九十百俩]+)\s*枚/)
    ?? countText.match(/([\d零一二两三四五六七八九十百俩]+)\s*(?:个|款|套|张|种|幅|份|版|icons?\b|variants?\b|options?\b)/i)
    ?? countText.match(/(?:生成|画|做|来|出|绘制|设计|制作|创建)\s*(\d+)(?!\d|\s*[.x×*色种D])/i);
  const count = value ? numberOf(value[1]!) : countAnswer(text);
  return { count };
}

export function quantityQuestion(outOfRange: boolean, invalid = false): { reply: string; decision: AiDecision } {
  return {
    reply: invalid ? '请选 1–4 枚，或直接回复一个数量。'
      : (outOfRange ? '每轮最多生成 4 枚，请调整数量。' : '') + '这次想生成几枚图标？',
    decision: { kind: 'count', options: ['1 枚', '2 枚', '3 枚', '4 枚'] },
  };
}
