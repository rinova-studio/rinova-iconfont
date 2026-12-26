import type { AiProcess } from '@rinova/shared';

export function durationLabel(ms: number) {
  if (ms < 1000) return Math.round(ms) + 'ms';
  return (ms < 10_000 ? Number((ms / 1000).toFixed(1)) : Math.round(ms / 1000)) + 's';
}

// 折叠头右侧的状态。进行中只报已经过的时间或真实进度，不推断模型在想什么。
export function processStatus(item: AiProcess, live: number) {
  const time = item.elapsed == null ? '' : durationLabel(item.elapsed);
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
  switch (item.state) {
    case 'running': return join(item.kind === 'thinking' ? '思考中' : '进行中', item.note || Math.floor(live / 1000) + 's');
    case 'done': return join('已完成', item.note || time);
    case 'failed': return item.note || join('未完成', time);
    case 'stopped': return join('已停止', time) + '（未完成）';
  }
}
