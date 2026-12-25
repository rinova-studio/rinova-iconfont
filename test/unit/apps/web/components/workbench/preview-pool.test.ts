import { expect, it, vi } from 'vitest';
import { createPreviewPool } from '@src/web/components/workbench/preview-pool';

const input = (prefix: string) => ({ mode: 'samples' as const, prefix, samples: [] });
const result = { query: '', icons: [], total: 0 };

it('跨挂载共享请求，峰值不超过三，移出预取区的排队项不发起请求', async () => {
  let peak = 0, active = 0;
  const fetch = vi.fn(async () => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return result;
  });
  const notify = vi.fn();
  const request = createPreviewPool(fetch);
  const stop = request(input('a'), notify);
  request(input('a'), notify.bind(null));
  stop();
  for (const id of ['b','c','d','e','f']) request(input(id), notify);
  request(input('unused'), notify)();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(6));
  request(input('a'), notify);
  expect(notify).toHaveBeenCalledTimes(7);
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(peak).toBe(3);
});

it('失败不缓存，允许单项重试，成功五分钟后失效', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('429')).mockResolvedValue(result);
  const request = createPreviewPool(fetch);
  const notify = vi.fn();
  request(input('a'), notify);
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(undefined, expect.any(Error)));
  request(input('a'), notify);
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(result));
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300001);
  try {
    request(input('a'), notify);
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally { now.mockRestore(); }
});
