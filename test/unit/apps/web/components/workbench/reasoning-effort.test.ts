import type { AiStatusResponse } from '@rinova/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { effortOptions, restoreEffort, saveEffort } from '@src/web/components/workbench/reasoning-effort';

const deepseek: AiStatusResponse = {
  enabled: true, mode: 'cloud', provider: 'openai', model: 'deepseek-flash',
  reasoningEfforts: ['low', 'high'],
};

afterEach(() => { vi.unstubAllGlobals(); });

it('统一展示默认、关闭与三档强度', () => {
  expect(effortOptions().map(item => item.label)).toEqual(['默认', '关闭', '低', '中', '高']);
});

it('按用户和模型记忆，关闭与默认独立', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: data.get.bind(data), setItem: data.set.bind(data), removeItem: data.delete.bind(data),
  });
  saveEffort('a', deepseek, 'high');
  expect(restoreEffort('a', deepseek)).toBe('high');
  expect(restoreEffort('b', deepseek)).toBeUndefined();
  expect(restoreEffort('a', { ...deepseek, model: 'deepseek-v4-pro' })).toBeUndefined();
  saveEffort('a', deepseek, 'off');
  expect(restoreEffort('a', deepseek)).toBe('off');
  saveEffort('a', deepseek, '');
  expect(restoreEffort('a', deepseek)).toBeUndefined();
});

it('同协议同模型的不同连接不能共享偏好，旧连接沿用原偏好', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: data.get.bind(data), setItem: data.set.bind(data), removeItem: data.delete.bind(data),
  });
  saveEffort('a', deepseek, 'high');
  const legacy = { ...deepseek, connectionId: 'legacy' };
  const other = { ...deepseek, connectionId: 'other' };
  expect(restoreEffort('a', legacy)).toBe('high');
  expect(restoreEffort('a', other)).toBeUndefined();
  saveEffort('a', other, 'low');
  saveEffort('a', legacy, '');
  expect(restoreEffort('a', other)).toBe('low');
  expect(restoreEffort('a', legacy)).toBeUndefined();
});
