import { getMarkdown, parseMarkdownToStructure, type BaseNode } from 'markstream-vue';
import { defineComponent, h, onBeforeUnmount, shallowRef, watch, type VNodeChild } from 'vue';

// 只消费 Markstream 的语法树。模型提供的标签、属性、URL 和代码都不能成为 DOM 指令。
interface ReplyNode extends BaseNode {
  children?: ReplyNode[];
  items?: ReplyNode[];
  content?: string;
  ordered?: boolean;
  alt?: string;
  header?: ReplyNode | boolean;
  rows?: ReplyNode[];
  cells?: ReplyNode[];
  align?: string;
}
// 对齐方式只接受固定的两种，写成类名，不传递模型给出的值。
function renderRow(row: ReplyNode, tag: 'th' | 'td', depth: number) {
  return h('tr', row.cells?.map(cell => h(tag,
    cell.align === 'center' || cell.align === 'right' ? { class: 'at-' + cell.align } : null,
    cell.children?.map(child => renderNode(child, depth + 2)))));
}
function renderNode(node: ReplyNode, depth = 0): VNodeChild {
  if (depth > 24) return node.raw;
  const children = () => node.children?.map(child => renderNode(child, depth + 1)) ?? [node.raw];
  switch (node.type) {
    case 'paragraph': return h('p', children());
    case 'heading': return h('p', [h('strong', children())]);
    case 'strong': return h('strong', children());
    case 'emphasis': return h('em', children());
    case 'blockquote': return h('blockquote', children());
    case 'list': return h(node.ordered ? 'ol' : 'ul', node.items?.map(item => renderNode(item, depth + 1)));
    case 'list_item': return h('li', children());
    case 'hardbreak': case 'hard_break': return h('br');
    case 'inline_code': return h('code', node.code ?? node.raw);
    case 'code_block': return h('pre', [h('code', node.code ?? node.raw)]);
    case 'table': return h('div', { class: 'reply-table' }, [h('table', [
      typeof node.header === 'object' ? h('thead', [renderRow(node.header, 'th', depth)]) : undefined,
      node.rows?.length ? h('tbody', node.rows.map(row => renderRow(row, 'td', depth))) : undefined,
    ])]);
    case 'text': return node.content ?? node.raw;
    case 'link': return children();
    case 'image': return node.alt || '（图片）';
    default: return node.raw;
  }
}

const markdown = getMarkdown('rinova-reply', {
  enableMath: false, enableContainers: false, markdownItOptions: { html: false, linkify: false },
});
export function renderReply(source: string, final: boolean) {
  try {
    // 共享解析器不在会话间保留增量缓存，未结束时仍启用残缺语法处理。
    const nodes = parseMarkdownToStructure(source, markdown, { final, streamParse: false });
    return nodes.map(node => renderNode(node));
  } catch {
    return [source];
  }
}

export default defineComponent({
  props: { text: { type: String, required: true }, streaming: Boolean },
  setup(props) {
    const content = shallowRef(renderReply(props.text, !props.streaming));
    let frame: number | undefined;
    function flush() {
      frame = undefined;
      content.value = renderReply(props.text, !props.streaming);
    }
    watch(() => [props.text, props.streaming], () => {
      if (props.streaming) frame ??= requestAnimationFrame(flush);
      else {
        if (frame !== undefined) cancelAnimationFrame(frame);
        flush();
      }
    });
    onBeforeUnmount(() => { if (frame !== undefined) cancelAnimationFrame(frame); });
    return () => h('div', { class: 'reply-markdown' }, content.value);
  },
});
