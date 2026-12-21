import type { AiStatusResponse, ReasoningEffort } from '@rinova/shared';

const labels = { low: '低', medium: '中', high: '高' };

export function effortOptions(status: AiStatusResponse) {
  return [
    { value: '', label: '默认' },
    ...(status.reasoningEfforts ?? []).map(value => ({ value, label: labels[value] })),
  ];
}

function key(user: string, status: AiStatusResponse) {
  return 'rinova:ai:effort:' + JSON.stringify([user, status.mode, status.provider, status.model]);
}

export function validEffort(status: AiStatusResponse, value: string | null) {
  return status.reasoningEfforts?.find(option => option === value);
}

export function restoreEffort(user: string, status: AiStatusResponse): ReasoningEffort | undefined {
  if (!user || !status.model) return;
  try {
    return validEffort(status, localStorage.getItem(key(user, status)));
  } catch {
    return undefined;
  }
}

export function saveEffort(user: string, status: AiStatusResponse, value: string) {
  if (!user || !status.model) return;
  try {
    const effort = validEffort(status, value);
    if (effort) localStorage.setItem(key(user, status), effort);
    else localStorage.removeItem(key(user, status));
  } catch {
    // 存储不可用时仍保留本次页面选择。
  }
}
