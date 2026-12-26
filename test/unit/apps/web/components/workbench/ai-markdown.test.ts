import { h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it } from 'vitest';
import AiMarkdown from '@src/web/components/workbench/ai-markdown';

const render = (text: string, streaming = false) => renderToString(h(AiMarkdown, { text, streaming }));

it('渲染段落、加粗、列表和代码，在未闭合流中保留可读正文', async () => {
  const text = '**先用暖色**\n\n1. 亮窗\n2. `对勾`\n\n```js\nconst a = 1';
  for (const html of [await render(text, true), await render(text + '\n```')]) {
    expect(html).toContain('<p><strong>先用暖色</strong></p>');
    expect(html).toContain('<ol><li>');
    expect(html).toContain('<code>对勾</code>');
    expect(html).toContain('<pre><code>const a = 1');
  }
  expect(await render('**尚在输入', true)).toContain('尚在输入');
});

it('表格按行列显示，未写完的行先显示已有内容', async () => {
  const text = '| 部位 | 24px | 16px |\n|---|:-:|--:|\n| **线宽** | `1.5` | 1.25';
  for (const html of [await render(text, true), await render(text + ' |\n')]) {
    expect(html).toContain('<thead><tr><th>部位</th><th class="at-center">24px</th><th class="at-right">16px</th></tr></thead>');
    expect(html).toContain('<td><strong>线宽</strong></td><td class="at-center"><code>1.5</code></td><td class="at-right">1.25</td>');
    expect(html).not.toContain('|');
  }
  // 只写到分隔行时先显示表头，不出现空的表体。
  expect(await render('| 部位 | 现值 |\n|---|---|', true)).not.toContain('<tbody>');
});

it.each([true, false])('不可信节点不会变成可执行 HTML、链接或资源，流式 = %s', async streaming => {
  const html = await render([
    '<img src="https://example.invalid/pixel" onerror="alert(1)">',
    '<script>alert(1)</script><iframe src="https://example.invalid"></iframe>',
    '![外部图片](https://example.invalid/img) [链接](https://example.invalid) [X](javascript:alert(1))',
    '<video poster="https://example.invalid"><source src="data:text/html,hi"></video>',
    '| 甲 |\n|---|\n| <img src="https://example.invalid"> ![图](https://example.invalid) [链接](https://example.invalid) |',
    '```mermaid\nflowchart LR\n A-->B\n```',
    '```html\n<img src="https://example.invalid">\n```',
  ].join('\n\n'), streaming);
  expect(html).not.toMatch(/<(?:img|iframe|a|style|link|script|video|source|svg|object|embed)\b/i);
  expect(html).not.toMatch(/<[^>]*\s(?:href|src|onerror|style)=/i);
  expect(html).toContain('&lt;img');
  expect(html).toContain('链接');
});
