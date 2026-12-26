import { expect, it, vi } from 'vitest';
import { contextSpec } from '@src/server/modules/ai/model-specs.js';
import { planBudget } from '@src/server/modules/ai/budget.js';

const req = { provider: 'anthropic' as const, model: 'deepseek-flash', baseUrl: 'https://relay.invalid/anthropic' };

it('私有中转只标注原厂同名参考，不联网、不推断渠道硬限制或推理设置', () => {
  const fetch = vi.spyOn(globalThis, 'fetch');
  try {
    const reference = contextSpec(req, '{}');
    expect(reference.contextLimit).toBeUndefined();
    expect(reference.contextReference).toMatchObject({ provider: 'deepseek', match: 'publisher', context: 1048576,
      output: 393216, updated: '2026-12-14', version: expect.stringMatching(/^[0-9a-f]{12}$/) });
    expect(planBudget({ ...req, systemPrompt: '', userPrompt: '' }, '{}').capacity).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

it('同名不同额度按实际端点优先，域名后缀不能冒充渠道', () => {
  const lookup = (baseUrl: string) => contextSpec({ ...req, baseUrl }, '{}').contextReference;
  expect(lookup('https://api.deepseek.com/v1/chat/completions')).toMatchObject({ match: 'endpoint', context: 1048576 });
  expect(lookup('https://api.302.ai/v1/')).toMatchObject({ match: 'endpoint', provider: '302ai', context: 1000000, output: 384000 });
  expect(lookup('https://api.302.ai.evil.invalid/v1')).toMatchObject({ match: 'publisher' });
  expect(lookup('https://api.openai.com/v1')).toBeUndefined();
});

it('部署限额优先，端点覆盖协议通用设置；未知名称、大小写、版本和别名不推断', () => {
  const rule = 'anthropic:deepseek-flash';
  const address = JSON.stringify([req.provider, req.baseUrl, req.model]);
  expect(contextSpec(req, JSON.stringify({ [rule]: { context: 9000 } }))).toEqual({ contextLimit: 9000 });
  expect(contextSpec(req, JSON.stringify({ [rule]: { context: 9000 }, [address]: { context: 4000 } })))
    .toEqual({ contextLimit: 4000 });
  for (const model of ['DeepSeek-Flash', 'deepseek-flash:latest', 'my-deepseek-flash', 'flash', 'deepseek/flash']) {
    expect(contextSpec({ ...req, model }, '{}')).toEqual({});
  }
});

it('同一端点重复登记同一模型，容量一致时正常取值，部署配置仍优先，大小写不同仍留空', () => {
  for (const [host, provider] of [['api.minimax.cn', 'minimax-cn'], ['api.minimax.io', 'minimax']]) {
    for (const path of ['/anthropic', '/anthropic/', '/anthropic/v1/messages']) {
      const minimax = { ...req, model: 'MiniMax-M4', baseUrl: 'https://' + host + path };
      expect(contextSpec(minimax, '{}')).toEqual({ contextReference: { provider, match: 'endpoint', context: 1000000,
        output: 262144, updated: '2026-12-03', version: expect.stringMatching(/^[0-9a-f]{12}$/) } });
      expect(contextSpec(minimax, JSON.stringify({ 'anthropic:MiniMax-M4': { context: 9000 } }))).toEqual({ contextLimit: 9000 });
      expect(contextSpec({ ...minimax, model: 'minimax-m4' }, '{}')).toEqual({});
    }
  }
});

it('重复登记的容量冲突时留空，不受次数和顺序影响，也不改用原厂同名记录', async () => {
  const plan = (provider: string, sizes: Record<string, number>) =>
    [provider, 'https://plan.invalid/v1', Object.entries(sizes).map(([id, size]) => [size, null, null, [id]])];
  vi.resetModules();
  vi.doMock('@src/server/modules/ai/model-specs.json', () => ({ default: { sha256: '0'.repeat(64), providers: [
    ['minimax', 'https://origin.invalid', [[1000, null, null, ['MiniMax-M4']]]],
    plan('a', { same: 1000, last: 1000, middle: 1000, first: 2000, 'MiniMax-M4': 1000 }),
    plan('b', { same: 1000, last: 1000, middle: 2000, first: 1000, 'MiniMax-M4': 2000 }),
    plan('c', { same: 1000, last: 2000, middle: 1000, first: 1000 }),
  ] } }));
  try {
    const { contextSpec: lookup } = await import('@src/server/modules/ai/model-specs.js');
    const find = (model: string, baseUrl = 'https://plan.invalid', config = '{}') => lookup({ ...req, model, baseUrl }, config);
    expect(find('same').contextReference).toMatchObject({ provider: 'a', match: 'endpoint', context: 1000 });
    for (const model of ['last', 'middle', 'first', 'MiniMax-M4']) {
      expect(find(model)).toEqual({});
      expect(find(model, undefined, JSON.stringify({ ['anthropic:' + model]: { context: 9000 } }))).toEqual({ contextLimit: 9000 });
    }
    expect(find('MiniMax-M4', 'https://relay.invalid').contextReference).toMatchObject({ match: 'publisher', context: 1000 });
  } finally {
    vi.doUnmock('@src/server/modules/ai/model-specs.json');
    vi.resetModules();
  }
});
