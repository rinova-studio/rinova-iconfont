import { AI_CHAT_TEST_FAILED, type AiManagedModel } from '@rinova/shared';
import { reactive } from 'vue';
import { formatErrorMessage } from '../../utils/error-messages';

// 没连上、图标不合格和对话不可用要分开说明。
export function testSummary(m: Pick<AiManagedModel, 'lastTestStatus' | 'lastTestMessage'>) {
  const passed = m.lastTestStatus === 'passed';
  const message = m.lastTestMessage ?? '';
  if (message.startsWith(AI_CHAT_TEST_FAILED)) {
    return { label: '连接成功，对话检测失败', detail: message.slice(AI_CHAT_TEST_FAILED.length) };
  }
  if (message.startsWith('已连接')) return { label: passed ? '连接成功' : '连接成功，图标校验失败', detail: '' };
  return { label: passed ? '连接成功' : '连接失败', detail: message.replace(/^连接(成功|失败)，/, '') };
}

// 同一目录的写操作共享 revision。按点击顺序执行，每次使用上一轮返回的版本。
export function modelTests(run: (key: string) => Promise<void>) {
  const pending = reactive(new Set<string>());
  const running = reactive(new Set<string>());
  const failures = reactive(new Map<string, string>());
  let queue = Promise.resolve();
  function test(key: string) {
    if (pending.has(key)) return queue;
    if (!pending.size) running.add(key);
    pending.add(key);
    failures.delete(key);
    queue = queue.then(async () => {
      try {
        running.add(key);
        await run(key);
      } catch (error) {
        failures.set(key, formatErrorMessage(error, '请求失败，请重试'));
      } finally {
        running.delete(key);
        pending.delete(key);
      }
    });
    return queue;
  }
  function label(key: string) {
    return running.has(key) ? '测试中' : pending.has(key) ? '排队中' : '测试连接';
  }
  return { pending, failures, test, label };
}
