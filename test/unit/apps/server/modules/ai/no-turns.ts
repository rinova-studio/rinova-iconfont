import type { TurnRunner } from '@src/server/modules/ai/turns.js';

const unexpected = async (): Promise<never> => {
  throw new Error('不带对话编号的请求不应进入对话模式');
};

// 供只验证无对话接口的用例注册路由。对话模式见 conversations.test.ts。
export const noTurns: TurnRunner = { send: unexpected, refine: unexpected };
