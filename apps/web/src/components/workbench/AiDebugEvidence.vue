<script setup lang="ts">
import { cacheLabel } from './ai-context';
import { computed } from 'vue';
import type { AiDebugStep, SvgRule } from '@rinova/shared';
import type { AiRequestLog } from './use-ai-request';
import AiDebugOutput from './AiDebugOutput.vue';

const props = defineProps<{ row: AiRequestLog; submitted?: string }>();
const calls = computed(() => props.row.requests.map(request => {
  const steps = props.row.steps.filter(step => step.modelCalls === request.call && step.task === request.task);
  return { request, step: steps.at(-1), output: props.row.outputs.find(value => value.call === request.call) };
}));
const incomplete = computed(() => props.row.outputs.filter(output =>
  !props.row.requests.some(request => request.call === output.call)));
const last = computed(() => props.row.steps.at(-1));
const tasks = { topic: '待画主题复核', scope: '能力边界复核', reply: '公开正文', summary: '历史摘要', chat: '动作判断', recheck: '异常后重新判断', verify: '独立枚数复核', edit: '画布', generate: '出图' };
const recoveries = {
  plain_reply: '判断直接返回文章，整段校验后仅交付文字',
  reply_lines: '仅规范正文换行',
  reply_tail: '仅合并尾随纯正文',
};
const limits = {
  idle: '正文中途空闲超时', total: '本次模型调用达到总等待上限',
  context_plan: '发送前上下文不足', output_plan: '发送前单次输出额度不足', provider: '渠道拒绝额度',
  finish: '渠道结束原因指示输出耗尽', first_text: '正文开始前等待超时',
};
const evidence: Record<NonNullable<AiDebugStep['evidence']>, string> = {
  trailing: '完整对象之后还有内容', mixed_candidates: '判断中夹带候选', markup: '受限图形或网页标记',
  private: '非公开内容标记', embedded: '内嵌协议字段', empty: '无可展示内容',
};
const rules: Record<SvgRule, string> = {
  accepted: '通过', missing_svg: '缺少 SVG 或不是 SVG', missing_name: '缺少名称', unclosed: '没有闭合 SVG',
  secret: '包含受保护内容', bytes: 'UTF-8 字节数超限', unsafe: '含危险标记或外部引用',
  SVG_PARSE_ERROR: 'XML 或根节点无效', MULTIPLE_SVGS_NOT_ALLOWED: '多个 SVG 根节点',
  UNSAFE_SVG_CONTENT: '净化器拒绝不安全元素、属性或引用', EMPTY_SVG_CANVAS: '画布为空或缺少有效尺寸',
  viewbox: '画板必须为 0 0 24 24', empty_geometry: '无有效图元', primitives: '图元数量超限',
  path_length: '合并路径字符数超限', outline: '轮廓处理异常，原因未知',
  outline_element: '严格校验不支持该元素', outline_attribute: '属性未允许或值含反斜杠',
  outline_style: '样式含不支持的声明或引用', outline_reference: '不允许的图形引用',
  outline_dimension: '要求有限数值或允许的渐变百分比', outline_transform: '非等比变换或斜切未展开',
  outline_path: '原始图元路径解析失败', outline_stroke: '描边展开失败，实际值为变换后线宽',
  outline_empty: '可见轮廓数为零', path: '轮廓路径无效',
  bounds: '展开后端点或控制点越界', non_finite: '坐标非有限数', empty_outline: '没有有效轮廓',
  duplicate: '图形指纹重复', unchanged: '图形及色彩无变化', region: '选区外不一致或选区内无有效变化',
  unknown: '校验异常，具体规则未知',
};
const sources = { candidate: '候选', retained: '保留项', canvas: '原画布', edit: '修改提案' };
const points = { status: '服务状态检查', submitted: '已发往平台', stream: '已建立工作台流' };
</script>
<template>
  <div class="evidence">
    <p>{{ row.retry ? '用户重试' : row.source === 'recover' ? '手动补缺' : '本次提交' }} · {{ points[row.point] }}
      <template v-if="row.cause"> · {{ row.cause }}</template>
    </p>
    <details>
      <summary>{{ row.source === 'recover' ? '补缺原要求' : '本次输入或点选' }}</summary>
      <pre v-text="submitted ?? '已隔离或未提供'"></pre>
    </details>
    <p v-if="last?.target || row.target">目标 {{ last?.target ?? row.target }} 枚 · 原有 {{ last?.retained ?? row.kept ?? '—' }}
      · 本次新增 {{ last?.accepted ?? '—' }}</p>
    <p v-if="last?.limitSource" class="issue">{{ limits[last.limitSource] }} · {{ row.outcome }}</p>
    <p v-if="last?.limitSource === 'context_plan' || last?.limitSource === 'output_plan'">
      {{ last.task }} 未发送 · 预计输入 {{ last.estimatedInput }} / 正文及收尾 {{ last.estimatedBody }} / 推理 {{ last.estimatedReasoning }}
      · 配置上下文 {{ last.contextLimit ?? '—' }} / 单次输出 {{ last.outputLimit ?? '—' }}
    </p>
    <p v-if="row.steps.some(s => s.phase === 'recheck')" class="issue">
      首次判断失败，异常内容已丢弃。仅重新判断一次，本轮终态包含恢复结果。
    </p>
    <p v-if="row.steps.some(s => s.task === 'scope')">
      首次判断不支持，已单独复核最新消息。
      <template v-if="row.steps.some(s => s.task === 'scope' && s.action === 'respond')">复核允许文字回答，正文结果单列。</template>
      <template v-else-if="row.steps.some(s => s.task === 'scope' && s.action === 'unsupported')">复核维持能力限制。</template>
      <template v-else>尚无有效复核结论。</template>
    </p>
    <template v-for="{ request, step, output } in calls" :key="request.call">
      <details class="call">
        <summary>调用 {{ request.call }} · {{ tasks[request.task] }} · 请求和结果</summary>
        <p>{{ request.model }} · stream=true · {{ request.outputField }}={{ request.budget }}
          · {{ request.effortField ? request.effortField + '=' + request.effort : '未指定推理参数' }}
          <template v-if="request.includeUsage"> · stream_options.include_usage=true</template>
          <template v-if="request.format"> · format={{ request.format }}</template></p>
        <p v-if="step">输入估算 {{ step.estimatedInput ?? '—' }} · 正文及收尾 {{ step.estimatedBody ?? '—' }}
          · 推理预留 {{ step.estimatedReasoning ?? '—' }} · {{ step.sharedBudget == null ? '—' : step.sharedBudget ? '共享' : '分开' }}{{ step.sharedAssumed ? '（估算）' : '' }}<br>
          部署上限 · 上下文 {{ step.contextLimit ?? '—' }} / 输出 {{ step.outputLimit ?? '—' }}<br>
          最近阶段 +{{ step.duration ?? '—' }} ms · 首段 {{ step.firstTextMs ?? '—' }} ms
          <template v-if="step.idleLimit"><br>空闲上限 {{ step.idleLimit }} ms · 总保护 {{ step.totalLimit }} ms
            · 有效进展 {{ step.progressCount ?? '—' }} 次 · 最近 +{{ step.lastProgress ?? '—' }} ms</template>
          <template v-if="step.firstTextLimit"> · 首段等待上限 {{ step.firstTextLimit }} ms</template><br>
          本次渠道帧 {{ step.callFrames ?? '—' }} · 公开文本 {{ step.publicFrames ?? '—' }} 帧 / {{ step.publicChars ?? '—' }} UTF-16 单元<br>
          协议终止 {{ step.terminal == null ? '—' : step.terminal ? '已确认' : '未确认' }} · HTTP {{ step.upstreamStatus ?? '—' }} · 结束 {{ step.stop ?? '—' }}
          · {{ step.terminal ? '实际' : '最近上报' }}输入 {{ step.inputTokens ?? '—' }} / 输出 {{ step.outputTokens ?? '—' }} / 推理 {{ step.reasoningTokens ?? '—' }}
        </p>
        <p>{{ cacheLabel(step, step?.inputTokens) }}</p>
        <p>渠道上报费用 {{ step?.cost ?? '未知' }} {{ step?.cost != null ? step.currency ?? '币种未知' : '' }}</p>
        <p v-if="step?.compression">第 1–{{ step.through }} 轮 · {{ step.compression === 'summary' ? '摘要已更新' : '摘要失败，回退原话' }}
          {{ step.summaryFailure }} {{ step.limitSource ? limits[step.limitSource] : '' }}</p>
        <p v-if="step?.recovery">首次解析异常 {{ step.firstIssue }} · {{ recoveries[step.recovery] }}，未执行动作</p>
        <p v-if="step?.action || step?.quantity">{{ step.action }} {{ step.quantity }} {{ step.count }}</p>
        <p v-if="step?.issue" class="issue">{{ step.issue }} · {{ step.field ?? '—' }}
          <template v-if="step.evidence"> · {{ evidence[step.evidence] }}</template>
          <template v-if="step.textOffset != null"> · 正文字段内偏移 {{ step.textOffset }}</template>
          <template v-if="step.position != null"> · 偏移 {{ step.position }}</template></p>
        <p>实际业务消息 · {{ request.messages?.length ?? '已隔离' }}</p>
        <template v-for="(message, i) in request.messages" :key="i">
          <b>{{ i + 1 }} · {{ message.role }}</b>
          <pre v-text="message.content"></pre>
        </template>
      </details>
      <AiDebugOutput v-if="output" :output="output" />
      <p v-else>未收到该次输出终帧</p>
    </template>
    <AiDebugOutput v-for="output in incomplete" :key="output.call" :output="output" />
    <div v-for="(item, index) in row.checks" :key="index" class="check">
      <b :class="{ issue: item.rule !== 'accepted' }">{{ sources[item.source] }}[{{ item.index }}] · {{ rules[item.rule] }}</b>
      <p>{{ item.call ? '调用 ' + item.call : '发送前' }} · {{ item.rule }}{{ item.repaired ? ' · 已修复' : '' }}</p>
      <p v-if="item.actual !== undefined || item.min !== undefined || item.max !== undefined">
        实际 {{ Array.isArray(item.actual) ? item.actual.join(' ') : item.actual ?? '—' }}
        <template v-if="item.min !== undefined"> · 最小 {{ item.min }}</template>
        <template v-if="item.max !== undefined"> · 最大 {{ item.max }}</template>
      </p>
      <p v-if="item.element !== undefined">净化后元素[{{ item.element }}] · {{ item.tag }}
        <template v-if="item.attribute"> · {{ item.attribute }}</template>
        <template v-if="item.pathOffset != null"> · 图元路径偏移 {{ item.pathOffset }}</template></p>
      <p v-if="item.path !== undefined">轮廓[{{ item.path }}]
        <template v-if="item.point !== undefined"> · 点[{{ item.point }}].{{ item.axis }}</template></p>
      <p v-if="item.offset !== undefined">SVG 偏移 {{ item.offset }}</p>
      <p v-if="item.rule !== 'accepted'">{{ item.source === 'candidate' ? '未计入成果。手动补缺只请求缺项并附本次拒收规则。' : '未覆盖原图，请检查后重试。' }}</p>
    </div>
  </div>
</template>
<style scoped>
summary { cursor: pointer; color: var(--ink); }
.call, .check { border-top: 1px solid var(--line); padding: 6px 0; }
.issue { color: var(--danger); }
p { margin: 3px 0; }
pre { max-height: 32vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  font: 12px/1.6 var(--mono); background: var(--bg); margin: 4px 0; padding: 6px; unicode-bidi: plaintext; }
</style>
