import type { AiFetchFn } from '@src/server/modules/ai/provider.js';

// 后台检测在图标合格后会再聊一轮。这里替模拟渠道正常应答，各用例只处理自己的请求。
export function withChatCheck(fetchFn: AiFetchFn): AiFetchFn {
  return async (url, init) => {
    const body = String(init.body);
    if (!body.includes('用一句话说说图标留白的作用。')) return fetchFn(url, init);
    const text = body.includes('RINOVA_REPLY_V1') ? '留白让图形更清楚。' : '{"action":"respond"}';
    const parts = 'system' in JSON.parse(body)
      ? [{ type: 'content_block_delta', delta: { type: 'text_delta', text } }, { type: 'message_stop' }]
      : [{ choices: [{ delta: { content: text } }] }];
    return new Response(parts.map(part => 'data: ' + JSON.stringify(part) + '\n\n').join('') + 'data: [DONE]\n\n');
  };
}
