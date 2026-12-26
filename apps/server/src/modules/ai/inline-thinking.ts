const tags = ['<think>', '<thinking>'];
const open = /^<think(?:ing)?>/i;
const close = /<\/think(?:ing)?>/i;

// 一些兼容渠道把思考过程写在正文最前面。只剥离开头的思考块，正文中间出现的同名标签仍由正文检查处理。
// 没有思考块时逐片原样交付，不改变片段边界。
export function thinkingFilter() {
  let held: string[] = [];
  let inside = false;
  let removed = false;
  let started = false;
  return {
    get thinking() { return inside; },
    push(delta: string): string[] {
      if (!delta) return [];
      if (started) return [delta];
      held.push(delta);
      for (;;) {
        const text = held.join('');
        if (inside) {
          const end = close.exec(text);
          if (!end) {
            // 只留可能是半个结束标签的尾部，长思考不占内存。
            held = [text.slice(-12)];
            return [];
          }
          held = [text.slice(end.index + end[0].length)];
          inside = false;
          removed = true;
          continue;
        }
        const head = text.trimStart();
        const begin = open.exec(head);
        if (begin) {
          held = [head.slice(begin[0].length)];
          inside = true;
          continue;
        }
        // 标签可能跨片段到达，能排除之前先不交付。
        if (tags.some(tag => tag.startsWith(head.toLowerCase()))) return [];
        started = true;
        return removed ? [head] : held;
      }
    },
    // 正常结束时补出还在等待的文字。没有闭合的思考不算正文。
    finish(): string[] {
      if (started || inside) return [];
      return removed ? [held.join('').trimStart()] : held;
    },
  };
}

export function withoutThinking(text: string) {
  const filter = thinkingFilter();
  return [...filter.push(text), ...filter.finish()].join('');
}
