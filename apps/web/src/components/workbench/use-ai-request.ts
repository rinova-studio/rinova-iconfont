import { computed, onScopeDispose, ref, watch } from 'vue';
import type {
  AiChatMessage,
  AiChoice,
  AiGenerationEvent,
  AiRegionSelection,
  AiStatusResponse,
} from '@rinova/shared';
import { aiApi } from '../../api/ai';
import { ApiError } from '../../api/client';
import { useAuthStore } from '../../stores/auth';
import { formatErrorMessage } from '../../utils/error-messages';
import { restoreEffort, saveEffort, validEffort } from './reasoning-effort';

type Request =
  | {
      kind: 'create';
      count: number;
      prompt: string;
      style?: string;
      projectId: string;
      referenceIconId?: string;
      messages?: AiChatMessage[];
    }
  | {
      kind: 'patch';
      prompt: string;
      selection?: AiRegionSelection;
      svg: string;
      messages?: AiChatMessage[];
    };
export function useAiRequest(
  receive: (event: AiGenerationEvent) => void,
  propose: (svg: string, summary: string) => void,
  onReply?: (reply: string, reasoning?: string) => void,
) {
  const auth = useAuthStore();
  const status = ref<AiStatusResponse>();
  const models = computed(() => status.value?.models ?? []);
  const key = ref('');
  const model = computed(() => models.value.find((m) => m.key === key.value));
  const effort = ref('');
  const account = computed(() => auth.user?.id ?? '');
  const running = ref<Request['kind']>();
  const message = ref(''),
    error = ref(''),
    elapsed = ref(0),
    loading = ref(false);
  let active: AbortController | undefined;
  let refresh: AbortController | undefined;
  let timer: number | undefined;
  let count = 0,
    rejected = 0;
  let explicit = false;
  function choose(value: string) {
    key.value = value;
    const m = model.value;
    const saved = m && restoreEffort(account.value, m);
    explicit = !!saved;
    effort.value = saved ?? (m && validEffort(m.initial)) ?? '';
  }
  function setEffort(value: string) {
    if (!model.value) return;
    explicit = true;
    effort.value = value;
    saveEffort(account.value, model.value, value);
  }
  function update(next: AiStatusResponse, previous?: AiChoice) {
    status.value = next;
    const m = model.value;
    if (!previous || !m) {
      choose(m?.key ?? next.defaultKey ?? '');
      if (previous) throw new Error('当前模型已停用，请确认模型和强度后重新提交。');
    } else if (!explicit && previous.initial !== m.initial) {
      choose(m.key);
      throw new Error('默认强度已变更，请确认后重新提交。');
    }
  }
  async function load() {
    if (active) return;
    refresh?.abort();
    const token = (refresh = new AbortController());
    loading.value = true;
    error.value = '';
    try {
      const next = await aiApi.getStatus(token.signal);
      if (refresh === token) update(next, model.value);
    } catch (e) {
      if (refresh === token) error.value = formatErrorMessage(e, '无法读取可用模型');
    } finally {
      if (refresh === token) {
        loading.value = false;
        refresh = undefined;
      }
    }
  }
  function finish() {
    active = undefined;
    running.value = undefined;
    window.clearInterval(timer);
  }
  function stop() {
    if (!active) return;
    active.abort();
    message.value =
      running.value === 'patch'
        ? '已停止重绘，原图已保留。'
        : count
          ? '已停止生成，保留了 ' + count + ' 枚可用方案。'
          : '已停止请求。';
    finish();
  }
  async function submit(input: Request) {
    const previous = model.value;
    if (active || loading.value || !previous) return;
    const token = (active = new AbortController());
    const { signal } = token;
    const started = performance.now();
    elapsed.value = 0;
    timer = window.setInterval(() => {
      if (active === token) elapsed.value = Math.floor((performance.now() - started) / 1000);
    }, 500);
    running.value = input.kind;
    count = rejected = 0;
    error.value = '';
    message.value = '';
    const reasoningEffort = validEffort(effort.value);
    try {
      const next = await aiApi.getStatus(signal);
      if (active !== token) return;
      update(next, previous);
      const params = {
        modelKey: previous.key,
        ...(reasoningEffort ? { reasoningEffort } : {}),
        ...(input.messages && input.messages.length > 0 ? { messages: input.messages } : {}),
      };
      if (input.kind === 'patch') {
        const edit = { svg: input.svg, prompt: input.prompt, ...params };
        let streamedReasoning = '';
        const handleEvent = (event: AiGenerationEvent) => {
          if (active !== token) return;
          if (event.type === 'reasoning') streamedReasoning = event.text;
          receive(event);
        };
        const result = input.selection
          ? await aiApi.editRegion({ ...edit, selection: input.selection }, signal, handleEvent)
          : await aiApi.editIcon(edit, signal, handleEvent);
        if (active !== token) return;
        if ((result?.mode === 'reply' || result?.mode === undefined) && !result?.svg && result?.reply?.trim()) {
          onReply?.(result.reply, result.reasoning ?? (streamedReasoning || undefined));
          message.value = '';
          return;
        }
        if (!result?.svg || typeof result.svg !== 'string') throw new Error('未收到可用的图形');
        propose(result.svg, result.summary);
        message.value = '';
        return;
      }
      const { kind, messages: _messages, ...body } = input;
      let streamedReply = '';
      let streamedReasoning = '';
      await aiApi.streamGeneration({ ...body, ...params }, signal, (event) => {
        if (active !== token) return;
        switch (event.type) {
          case 'reasoning':
            streamedReasoning = event.text;
            break;
          case 'reply':
            streamedReply = event.text;
            break;
          case 'candidate':
            count++;
            break;
          case 'rejected':
            rejected++;
            break;
          case 'done': {
            if (
              (event.mode === 'reply' || event.mode === undefined) &&
              !count && !rejected && !event.rejectedCount && streamedReply.trim()
            ) {
              message.value = '';
              onReply?.(streamedReply, streamedReasoning || undefined);
              break;
            }
            const missing = Math.max(0, event.rejectedCount - rejected);
            message.value =
              rejected || missing
                ? [
                    '已生成 ' + count + ' 枚',
                    rejected ? rejected + ' 枚未通过校验' : '',
                    missing ? missing + ' 枚未返回' : '',
                  ]
                    .filter(Boolean)
                    .join('，')
                : '';
            break;
          }
        }
        receive(event);
      });
    } catch (e) {
      if (active !== token) return;
      message.value = count
        ? '已保留 ' + count + ' 枚可用方案。'
        : input.kind === 'patch'
          ? '原图已保留。'
          : '';
      error.value = formatErrorMessage(e, '连接中断，请重试。');
      if (
        e instanceof ApiError &&
        ['AI_DISABLED', 'AI_INVALID_CONFIG', 'AI_INVALID_REQUEST'].includes(e.code)
      ) {
        try {
          const next = await aiApi.getStatus(signal);
          if (active === token) update(next, previous);
        } catch {
          /* 保留原始操作的脱敏提示 */
        }
      }
    } finally {
      if (active === token) finish();
    }
  }
  watch(account, () => {
    stop();
    choose(status.value?.defaultKey ?? '');
  });
  function cancel() {
    refresh?.abort();
    refresh = undefined;
    loading.value = false;
    stop();
  }

  onScopeDispose(cancel);
  return {
    status,
    models,
    model,
    key,
    effort,
    running,
    message,
    error,
    elapsed,
    loading,
    load,
    choose,
    setEffort,
    submit,
    stop,
    cancel,
  };
}
