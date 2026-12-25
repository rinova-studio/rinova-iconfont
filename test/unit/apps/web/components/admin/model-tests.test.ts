import { expect, it, vi } from 'vitest';
import { modelTests } from '@src/web/components/admin/model-tests';

it('目录写入串行执行，重复点击不重发，失败只影响对应行，复测清除旧错误', async () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const run = vi.fn(async (_key: string) => {}).mockImplementationOnce(async () => {
    await wait;
    throw new Error('测试超时');
  });
  const checks = modelTests(run);
  const first = checks.test('a');
  checks.test('a');
  const second = checks.test('b');
  expect(checks.label('a')).toBe('测试中');
  expect(checks.label('b')).toBe('排队中');
  await Promise.resolve();
  expect([...checks.pending]).toEqual(['a', 'b']);
  expect(run).toHaveBeenCalledTimes(1);
  release();
  await first;
  expect(checks.pending.has('a')).toBe(false);
  expect(checks.pending.has('b')).toBe(true);
  await second;
  expect(checks.label('b')).toBe('测试连接');
  expect(run.mock.calls).toEqual([['a'], ['b']]);
  expect([...checks.failures]).toEqual([['a', '测试超时']]);
  await checks.test('a');
  expect(checks.failures.size).toBe(0);
  expect(checks.pending.size).toBe(0);
});
