<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AiDebugStep } from '@rinova/shared';
import RSelect from '../base/RSelect.vue';
import { tokenLabel, type ContextMeter } from './ai-context';
import AiDebugEvidence from './AiDebugEvidence.vue';
import type { AiRequestLog } from './use-ai-request';

const props = defineProps<{
  logs: AiRequestLog[];
  submitted: Map<number, string>;
  model?: string;
  effort: string;
  meter: ContextMeter;
}>();
// 关闭即清空，由请求状态统一处理。
const enabled = defineModel<boolean>({ required: true });
defineEmits<{ clear: [] }>();

const selected = ref('');
watch(() => props.logs.map(row => String(row.sequence)), ids => {
  if (!ids.includes(selected.value)) selected.value = '';
});
const current = computed(() => props.logs.find(row => String(row.sequence) === selected.value) ?? props.logs[0]);
const last = computed(() => current.value?.steps.at(-1));
const failed = computed(() => !!current.value && !['success', 'pending'].includes(current.value.outcome));
const options = computed(() => [{ value: '', label: '跟随最新请求' }, ...props.logs.map(row => ({
  value: String(row.sequence), label: ['#' + row.sequence, row.time.slice(0, 5), sources[row.source], outcome(row)].join(' · '),
}))]);
function calls(...tasks: AiDebugStep['task'][]) {
  return current.value?.steps.filter(s => s.phase === 'request' && tasks.includes(s.task)).length ?? 0;
}
const phases = {
  summary: '整理旧对话', request: '请求模型', headers: '收到响应头', first_text: '首段文本', parse: '解析完成帧',
  recheck: '首次异常，丢弃并重新判断', decision: '动作校验', validate: '图形校验', result: '本轮结束',
};
const sources: Record<AiRequestLog['source'], string> = {
  chat: '对话', answer: '回答', recover: '补缺', 'edit-icon': '画布', 'edit-region': '选区',
};
const reviews = {
  missing: '没有写明目标', namesake: '有同名图标', answer: '核对用户的回答',
};
const issues: Record<NonNullable<AiDebugStep['issue']>, string> = {
  frame: '渠道帧格式异常', empty: '正文为空', not_object: '缺少结构化对象开头',
  json_syntax: 'JSON 语法错误', unclosed_fence: '围栏不完整',
  duplicate_key: '重复字段', schema: '动作字段不合规', unsafe_text: '正文安全检查未通过',
  options: '选项不合规', scope: '动作超出允许范围', count_evidence: '用户没有说明数量，已追问',
  count_disagreement: '独立复核不一致，已追问',
  count_range: '数量未定或越界，已追问', size: '输出过长', prefix: '正文增量不连续',
  candidate_shape: '候选结构不完整', candidate_duplicate: '候选重复', svg_check: 'SVG 校验失败',
  region: '选区外变化', unchanged: '图形无变化', network: '上游连接失败',
};
const results: Record<string, string> = {
  idle_timeout: '空闲超时', empty_output: '正文为空', candidate_action: '候选动作错误', refused: '渠道拒绝',
  safety: '安全拒绝', first_text_timeout: '候选首段超时', pending: '进行中', success: '成功', cancelled: '已停止', format: '解析失败', network: '网络错误',
  interrupted: '连接中断', output_limit: '输出上限', context_limit: '上下文不足', timeout: '超时',
  invalid: '校验失败', region_violation: '超出选区', incomplete: '数量不足', service_error: '服务错误',
};
function outcome(row: AiRequestLog) {
  return results[row.outcome] ?? row.outcome;
}
const names = { verify: '数量复核', topic: '主题复核', source: '目标复核' };
const topics = { new: '新主题', continue: '仅改数量', refine: '补充设计', unclear: '主题不明' };
// 每一步只列已记录的事实，没有的项不占位。
function detail(step: AiDebugStep) {
  const usage = '入 ' + (step.inputTokens ?? '—') + ' / 出 ' + (step.outputTokens ?? '—') + ' / 推理 ' + (step.reasoningTokens ?? '—');
  switch (step.phase) {
    case 'summary': return [step.compression, step.summaryFailure, '至第 ' + step.through + ' 轮'];
    case 'request': return [step.task, '预算 ' + (step.budget ?? '—'),
      step.task === 'topic' && step.topicReview && (step.topicReview === 'missing' ? '缺少主题关系' : '主题关系与分类或引用冲突'),
      step.task === 'source' && step.sourceReview && reviews[step.sourceReview]];
    case 'headers': return [step.upstreamStatus];
    case 'decision': return [names[step.task as keyof typeof names] ?? step.action, step.encoding,
      step.topic && topics[step.topic], step.quantity && [step.quantity, step.count].filter(value => value != null).join(' ')];
    case 'parse': case 'result': return [step.phase === 'result' && step.encoding, step.stop, step.task, usage];
    default: return [];
  }
}
const line = (step: AiDebugStep) => [phases[step.phase], ...detail(step).filter(Boolean)].join(' · ');
</script>

<template>
  <section class="debug-panel" aria-label="请求诊断">
    <div v-if="!enabled" class="off">
      <p>Debug 记录已关闭。开启后将从下一次发送起保留请求链路、耗时步骤与公开输出结构，关闭即清空。</p>
      <button type="button" class="btn btn-blue" @click="enabled = true">开启 Debug 记录</button>
    </div>
    <template v-else>
      <div class="bar">
        <span class="state"><i aria-hidden="true" />记录中（{{ logs.length }}/30）</span>
        <button type="button" class="btn btn-xs" :disabled="!logs.length" @click="$emit('clear')">清空</button>
        <button type="button" class="btn btn-xs" title="关闭并清空全部记录" @click="enabled = false">关闭</button>
      </div>
      <div class="env">
        <span :title="model">{{ model || '暂无可用模型' }}</span>
        <span>推理：{{ effort }}</span>
        <span>上下文 {{ tokenLabel(meter.used) }}/{{ tokenLabel(meter.total) }}</span>
      </div>
      <p v-if="!current" class="blank">从下一次发送开始记录请求、步骤和公开输出。</p>
      <template v-else>
        <div class="pick"><RSelect v-model="selected" :options="options" size="sm" mono aria-label="查看请求诊断" /></div>
        <div class="card" :key="current.id">
          <div class="card-head">
            <strong :class="{ failed }">#{{ current.sequence }} · {{ outcome(current) }}</strong>
            <span class="mono">{{ current.outcome === 'pending' ? '最近事件 ' : '' }}+{{ current.elapsedMs || last?.at || 0 }} ms · HTTP {{ current.http || '—' }}</span>
          </div>
          <p class="mono id">{{ current.id }}</p>
          <dl>
            <dt>时间</dt><dd class="mono">{{ current.time }} · {{ sources[current.source] }}</dd>
            <dt>模型</dt><dd>{{ current.model }}</dd>
            <dt>推理档位</dt><dd class="mono">{{ current.effort }} · {{ last?.protocol ?? '—' }}</dd>
            <template v-if="last?.task === 'edit'">
              <dt>画布</dt><dd>{{ last.action === 'edit' ? (current.outcome === 'success' ? '提案通过' : '提案未确认通过') : '画布对话' }}</dd>
            </template>
            <template v-else>
              <dt>候选</dt><dd class="mono">通过 {{ last?.accepted ?? '—' }}/{{ last?.requested ?? '—' }} · 拒收 {{ last?.rejected ?? '—' }}</dd>
            </template>
            <dt>Token</dt><dd class="mono">输入 {{ last?.inputTokens ?? '—' }} / 输出 {{ last?.outputTokens ?? '—' }}</dd>
            <dt>调用</dt><dd class="mono">摘要 {{ calls('summary') }} · 判断 {{ calls('chat', 'edit', 'recheck') }} · 主题复核 {{ calls('topic') }}
              · 目标复核 {{ calls('source') }} · 能力复核 {{ calls('scope') }} · 正文 {{ calls('reply') }} · 数量复核 {{ calls('verify') }}
              · 生成 {{ last?.generationCalls ?? '—' }}</dd>
          </dl>
          <p v-if="last?.issue" class="reason">
            {{ last.recovery ? '首次异常，已安全恢复正文 · ' : '' }}{{ issues[last.issue] }} · {{ last.issue }}<template v-if="last.field"> · {{ last.field }}</template>
            <template v-if="last.index != null">[{{ last.index }}]</template>
            <template v-if="last.position != null"> · 偏移 {{ last.position }}</template>
          </p>
          <p v-else-if="failed" class="reason">{{ outcome(current) }}<template v-if="current.cause"> · {{ current.cause }}</template></p>
        </div>
        <ol v-if="current.steps.length" class="steps">
          <li v-for="(step, i) in current.steps" :key="i"><span class="mono">+{{ step.at }}</span><span>{{ line(step) }}</span></li>
        </ol>
        <details class="payload" :key="current.id + '-evidence'">
          <summary>提交内容与结构化输出</summary>
          <AiDebugEvidence :row="current" :submitted="submitted.get(current.sequence)" />
        </details>
        <p class="foot">{{ last?.frames ?? '—' }} 帧 · — 表示未知 · 仅保留最近 30 次请求</p>
      </template>
    </template>
  </section>
</template>

<style scoped>
.debug-panel {
  min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin;
  display: flex; flex-direction: column; gap: 10px; padding: 10px 14px 14px;
  background: var(--bg-subtle); color: var(--ink-2); font-size: 12px; line-height: 1.6;
  overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
}
.debug-panel > * { flex: none; }
p, dl, ol { margin: 0; }
.off { display: grid; gap: 12px; justify-items: start; padding: 14px; border: 1px dashed var(--line-strong); background: var(--bg); }
.bar { display: flex; align-items: center; gap: 6px; }
.state { flex: 1; display: inline-flex; align-items: center; gap: 6px; color: var(--mint); font-weight: 600; }
.state i { width: 7px; height: 7px; background: currentColor; }
.env { display: flex; flex-wrap: wrap; gap: 5px; }
.env span { max-width: 100%; padding: 1px 6px; border: 1px solid var(--line); background: var(--bg); font: 11px/1.6 var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.blank { padding: 14px; border: 1px dashed var(--line-strong); background: var(--bg); }
.pick :deep(.r-select-trigger) { height: 28px; min-height: 28px; font-size: 11.5px; }
.card { display: grid; gap: 7px; padding: 10px 11px; border: 1px solid var(--line); background: var(--bg); }
.card-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 8px; }
.card-head strong { color: var(--accent); }
.card-head strong.failed { color: var(--danger); }
.card-head span, .id { font-size: 11px; }
.id { color: var(--ink-3); }
dl { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 3px 8px; }
dt { color: var(--ink-3); font-size: 11px; line-height: 1.75; }
dd { margin: 0; color: var(--ink); }
dd.mono { font-size: 11px; line-height: 1.75; }
.reason { padding: 6px 9px; border-left: 3px solid var(--warn); background: var(--warn-soft); color: var(--ink); font-size: 11.5px; }
.steps { padding: 0; list-style: none; border-block: 1px solid var(--line); background: var(--bg); }
.steps li { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 9px; padding: 4px 8px 4px 0; }
.steps li + li { border-top: 1px solid var(--line); }
.steps .mono { text-align: right; font-size: 11px; line-height: 1.75; color: var(--ink-3); }
.payload { border: 1px solid var(--line); background: var(--bg); }
.payload > summary { cursor: pointer; padding: 7px 10px; color: var(--ink); font-weight: 600; }
.payload > :deep(.evidence) { padding: 0 10px 8px; }
.foot { font-size: 11px; color: var(--ink-3); }
</style>
