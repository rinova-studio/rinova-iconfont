<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AiDebugEvidence from './AiDebugEvidence.vue';
import type { AiDebugStep } from '@rinova/shared';
import type { AiRequestLog } from './use-ai-request';

const props = defineProps<{ logs: AiRequestLog[]; submitted: Map<number, string> }>();
const selected = ref(0);
watch(() => props.logs.map(row => row.sequence), ids => {
  if (!ids.includes(selected.value)) selected.value = 0;
});
const current = computed(() => props.logs.find(row => row.sequence === selected.value) ?? props.logs[0]);
function calls(...tasks: AiDebugStep['task'][]) {
  return current.value?.steps.filter(s => s.phase === 'request' && tasks.includes(s.task)).length ?? 0;
}
const last = computed(() => current.value?.steps.at(-1));
const phases = {
  summary: '整理旧对话', request: '请求模型', headers: '收到响应头', first_text: '首段文本', parse: '解析完成帧',
  recheck: '首次异常，丢弃并重新判断', decision: '动作校验', validate: '图形校验', result: '本轮结束',
};
const sources = {
  chat: '对话', 'edit-icon': '画布', 'edit-region': '选区', recover: '补缺',
  'choose-count': '点选枚数', replace: '确认替换',
};
const issues: Record<NonNullable<AiDebugStep['issue']>, string> = {
  frame: '渠道帧格式异常', empty: '正文为空', not_object: '缺少结构化对象开头',
  json_syntax: 'JSON 语法错误', unclosed_fence: '围栏不完整',
  duplicate_key: '重复字段', schema: '动作字段不合规', unsafe_text: '正文安全检查未通过',
  options: '选项不合规', scope: '动作超出允许范围', count_evidence: '用户未明确候选枚数，已追问',
  count_disagreement: '独立复核不一致，已追问',
  count_range: '枚数未定或越界，已追问', size: '输出过长', prefix: '正文增量不连续',
  candidate_shape: '候选结构不完整', candidate_duplicate: '候选重复', svg_check: 'SVG 校验失败',
  region: '选区外变化', unchanged: '图形无变化', network: '上游连接失败',
};
const results: Record<string, string> = {
  idle_timeout: '空闲超时', total_timeout: '总时限', empty_output: '候选正文为空', candidate_action: '候选动作错误', refused: '渠道拒绝',
  safety: '安全拒绝', first_text_timeout: '候选首段超时', pending: '进行中', success: '成功', cancelled: '已停止', format: '解析失败', network: '网络错误',
  interrupted: '连接中断', output_limit: '输出上限', context_limit: '上下文不足', timeout: '超时',
  invalid: '校验失败', region_violation: '超出选区', incomplete: '候选不足', service_error: '服务错误',
};
function outcome(row: AiRequestLog) {
  const step = row.steps.at(-1);
  if (row.outcome === 'incomplete' && step?.requested === 1 && step.accepted === 1)
    return '本次补齐 1 枚，整体未完成';
  return results[row.outcome] ?? row.outcome;
}
</script>

<template>
  <section class="debug-panel" aria-label="当前会话诊断">
    <p v-if="!current">Debug 已开启。从下一次发送开始保留输入、业务上下文及公开输出原文，关闭即清空。</p>
    <template v-else>
      <label>请求
        <select v-model="selected" aria-label="查看请求诊断">
          <option :value="0">跟随最新请求</option>
          <option v-for="row in logs" :key="row.sequence" :value="row.sequence">
            #{{ row.sequence }} · {{ row.time }} · {{ sources[row.source] }} · {{ outcome(row) }}
          </option>
        </select>
      </label>
      <details open :key="current.id">
        <summary>
          #{{ current.sequence }} · {{ current.time }} · {{ sources[current.source] }} ·
          <strong :class="{ failed: !['success', 'pending'].includes(current.outcome) }">
            {{ outcome(current) }}
          </strong> · {{ current.outcome === 'pending' ? '最近事件 +' : '' }}{{ current.elapsedMs || last?.at || 0 }} ms
        </summary>
        <p>{{ current.model }} · {{ current.effort }} · {{ last?.protocol ?? '—' }} · HTTP {{ current.http || '—' }}</p>
        <p class="mono">{{ current.id }}</p>
        <p>摘要 {{ calls('summary') }} · 判断 {{ calls('chat', 'edit', 'recheck') }} · 主题复核 {{ calls('topic') }} · 能力复核 {{ calls('scope') }} · 正文 {{ calls('reply') }} · 数量复核 {{ calls('verify') }} · 生成 {{ last?.generationCalls ?? '—' }}
          <template v-if="last?.task === 'edit'"> · {{ last.action === 'edit' ? (current.outcome === 'success' ? '提案通过' : '提案未确认通过') : '画布对话' }}</template>
          <template v-else> · 候选 {{ last?.accepted ?? '—' }}/{{ last?.requested ?? '—' }} · 拒收 {{ last?.rejected ?? '—' }}</template></p>
        <p v-if="last?.issue" class="issue">
          {{ last.recovery ? '首次异常，已安全恢复正文 · ' : '' }}{{ issues[last.issue] }} · {{ last.issue }}<template v-if="last.field"> · {{ last.field }}</template>
          <template v-if="last.index != null">[{{ last.index }}]</template>
          <template v-if="last.position != null"> · 偏移 {{ last.position }}</template>
        </p>
        <AiDebugEvidence :row="current" :submitted="submitted.get(current.sequence)" />
        <ol>
          <li v-for="(step, i) in current.steps" :key="i">
            <span class="mono">+{{ step.at }} ms</span>
            <span>{{ phases[step.phase] }}
              <template v-if="step.phase === 'summary'"> · {{ step.compression }} {{ step.summaryFailure }} · 至第 {{ step.through }} 轮</template>
              <template v-if="step.phase === 'result' && step.encoding"> · {{ step.encoding }}</template>
              <template v-if="step.phase === 'request'"> · {{ step.task }} · 预算 {{ step.budget ?? '—' }}</template>
              <template v-if="step.phase === 'request' && step.task === 'topic' && step.topicReview">
                · {{ step.topicReview === 'missing' ? '缺少主题关系' : '主题关系与分类或引用冲突' }}</template>
              <template v-if="step.phase === 'headers'"> · {{ step.upstreamStatus }}</template>
              <template v-if="step.phase === 'decision'"> · {{ step.task === 'verify' ? '数量复核' : step.task === 'topic' ? '主题复核' : step.action }} · {{ step.encoding }}
                <template v-if="step.topic"> · {{ ({ new: '新主题', continue: '仅改枚数', refine: '补充设计', unclear: '主题不明' })[step.topic] }}</template>
                <template v-if="step.quantity"> · {{ step.quantity }} {{ step.count }}</template></template>
              <template v-if="step.phase === 'parse' || step.phase === 'result'">
                · {{ step.stop ?? '—' }} · 本次 {{ step.task }} 入 {{ step.inputTokens ?? '—' }} / 出 {{ step.outputTokens ?? '—' }}
                / 推理 {{ step.reasoningTokens ?? '—' }}
              </template>
            </span>
          </li>
        </ol>
        <p>{{ current.outcome }} · {{ last?.frames ?? '—' }} 帧 · — 表示未知</p>
        <p>仅保留本会话最近 30 次请求。关闭 Debug 即清空。</p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.debug-panel {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px 14px;
  color: var(--ink-2);
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: 10px;
  margin: 4px;
  font-size: 12px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
label, li { display: flex; gap: 8px; }
label { align-items: center; }
select { flex: 1; min-width: 0; padding: 3px; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 5px; }
summary { cursor: pointer; margin-top: 5px; color: var(--ink); }
strong { color: var(--accent); }
.failed, .issue { color: var(--danger); }
p { margin: 2px 0; }
ol { padding: 4px 0; list-style: none; margin: 4px 0; border-block: 1px solid var(--line); }
li .mono { min-width: 74px; color: var(--ink-3); }
</style>
