import { reasoningEffortSchema, type AiStatusResponse, type ReasoningEffort } from '@rinova/shared';

const labels = { off: '关闭', low: '低', medium: '中', high: '高' };

export function effortOptions() {
  return [
    { value: '', label: '默认' },
    ...reasoningEffortSchema.options.map((value) => ({ value, label: labels[value] })),
  ];
}

type EffortContext = Pick<
  AiStatusResponse,
  'model' | 'mode' | 'provider' | 'reasoningEfforts' | 'connectionId'
>;
function key(user: string, status: EffortContext) {
  return (
    'rinova:ai:effort:' +
    JSON.stringify([
      user,
      status.mode,
      status.provider,
      status.model,
      ...(status.connectionId && status.connectionId !== 'legacy' ? [status.connectionId] : []),
    ])
  );
}

export function validEffort(value: string | null) {
  return reasoningEffortSchema.options.find((option) => option === value);
}

export function restoreEffort(user: string, status: EffortContext): ReasoningEffort | undefined {
  if (!user || !status.model) return;
  try {
    return validEffort(localStorage.getItem(key(user, status)));
  } catch {
    return undefined;
  }
}

export function saveEffort(user: string, status: EffortContext, value: string) {
  if (!user || !status.model) return;
  try {
    const effort = validEffort(value);
    if (effort) localStorage.setItem(key(user, status), effort);
    else localStorage.removeItem(key(user, status));
  } catch {
    // 存储不可用时仍保留本次页面选择。
  }
}
