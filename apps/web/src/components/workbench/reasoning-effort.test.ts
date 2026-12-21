import type { AiStatusResponse } from '@rinova/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { effortOptions, restoreEffort, saveEffort } from './reasoning-effort';

const deepseek: AiStatusResponse = {
  enabled: true, mode: 'cloud', provider: 'openai', model: 'deepseek-flash',
  reasoningEfforts: ['low', 'high'],
};

afterEach(() => { vi.unstubAllGlobals(); });

it('只展示服务端支持的档位，旧服务只显示默认', () => {
  expect(effortOptions(deepseek).map(item => item.label)).toEqual(['默认', '低', '高']);
  expect(effortOptions({ ...deepseek, reasoningEfforts: undefined })).toEqual([{ value: '', label: '默认' }]);
});

it('按用户和模型记忆，能力改变或选择默认时不回传旧档位', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: data.get.bind(data), setItem: data.set.bind(data), removeItem: data.delete.bind(data),
  });
  saveEffort('a', deepseek, 'high');
  expect(restoreEffort('a', deepseek)).toBe('high');
  expect(restoreEffort('b', deepseek)).toBeUndefined();
  expect(restoreEffort('a', { ...deepseek, model: 'deepseek-v4-pro' })).toBeUndefined();
  expect(restoreEffort('a', { ...deepseek, reasoningEfforts: ['low'] })).toBeUndefined();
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
