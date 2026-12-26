import { expect, it } from 'vitest';
import type { AiProcess } from '@rinova/shared';
import { durationLabel, processStatus } from '@src/web/components/workbench/ai-process';

const item = (change: Partial<AiProcess>): AiProcess => ({ id: 'p1', kind: 'tool', state: 'running', title: '候选生成与图形校验', ...change });

it('耗时按大小换单位', () => {
  expect([0, 120, 999, 1000, 3240, 9960, 12400].map(durationLabel)).toEqual(['0ms', '120ms', '999ms', '1s', '3.2s', '10s', '12s']);
});

it('折叠头只报真实状态、进度和耗时', () => {
  expect(processStatus(item({ kind: 'thinking' }), 3900)).toBe('思考中 · 3s');
  expect(processStatus(item({ note: '已通过 2/4' }), 3900)).toBe('进行中 · 已通过 2/4');
  expect(processStatus(item({}), 0)).toBe('进行中 · 0s');
  expect(processStatus(item({ state: 'done', elapsed: 120 }), 0)).toBe('已完成 · 120ms');
  expect(processStatus(item({ state: 'done', elapsed: 9000, note: '4/4 通过' }), 0)).toBe('已完成 · 4/4 通过');
  expect(processStatus(item({ state: 'failed', note: '1 项未通过 · 已拦截' }), 0)).toBe('1 项未通过 · 已拦截');
  expect(processStatus(item({ state: 'failed', elapsed: 2000 }), 0)).toBe('未完成 · 2s');
  expect(processStatus(item({ kind: 'thinking', state: 'stopped', elapsed: 4000 }), 0)).toBe('已停止 · 4s（未完成）');
  expect(processStatus(item({ state: 'stopped' }), 0)).toBe('已停止（未完成）');
});
