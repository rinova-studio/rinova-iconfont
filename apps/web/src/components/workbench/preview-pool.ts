import type { IconifyPreviewInput, IconifyPreviewResponse } from '@rinova/shared';
import { sourcesApi } from '../../api/sources';

type Result = IconifyPreviewResponse;
type Job = {
  input: IconifyPreviewInput;
  listeners: Set<(result?: Result, error?: unknown) => void>;
  running: boolean;
};

export function createPreviewPool(fetch: (input: IconifyPreviewInput) => Promise<Result>) {
  const cache = new Map<string, { data: Result; expires: number; size: number }>();
  const jobs = new Map<string, Job>();
  let active = 0;
  let size = 0;
  function evict(key: string) {
    size -= cache.get(key)?.size ?? 0;
    cache.delete(key);
  }
  function drain() {
    for (const [key, job] of jobs) {
      if (active >= 3) break;
      if (job.running) continue;
      active++;
      job.running = true;
      void fetch(job.input).then(data => {
        const weight = data.icons.reduce((n, icon) => n + (icon.svg?.length ?? 0), 0);
        cache.set(key, { data, expires: Date.now() + 300_000, size: weight });
        size += weight;
        while (cache.size > 96 || size > 4_000_000) evict(cache.keys().next().value!);
        for (const listener of job.listeners) listener(data);
      }, error => {
        for (const listener of job.listeners) listener(undefined, error);
      }).finally(() => {
        active--;
        jobs.delete(key);
        drain();
      });
    }
  }
  return (input: IconifyPreviewInput, notify: (result?: Result, error?: unknown) => void) => {
    const key = JSON.stringify(input);
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) {
      notify(hit.data);
      return () => {};
    }
    if (hit) evict(key);
    const job = jobs.get(key) ?? { input, listeners: new Set<typeof notify>(), running: false };
    jobs.set(key, job);
    job.listeners.add(notify);
    drain();
    return () => {
      job.listeners.delete(notify);
      if (!job.running && !job.listeners.size) jobs.delete(key);
    };
  };
}

export const requestPreview = createPreviewPool(input => sourcesApi.previewIconify(input));
