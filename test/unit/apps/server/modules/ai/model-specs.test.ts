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
