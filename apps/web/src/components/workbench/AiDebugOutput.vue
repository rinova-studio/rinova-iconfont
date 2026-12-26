<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AiDebugOutput } from '@rinova/shared';
import { inspectOutput, syntaxReasons } from './ai-debug-output';

const props = defineProps<{ output: AiDebugOutput }>();
const tasks = { topic: '待画主题复核', source: '创作目标复核', scope: '能力边界复核', reply: '公开正文', summary: '历史摘要', recheck: '异常后重判', chat: '动作判断', verify: '数量复核', generate: '候选生成', edit: '画布判断与编辑' };
const inputs = { text: '只读正文（整段安全校验）', json: 'JSON', fenced_json: '去围栏 JSON', markdown: '去首行 Markdown 正文', wrapper: '外层格式检查' };
const details = computed(() => props.output.state === 'available' ? inspectOutput(props.output) : undefined);
const fault = computed(() => details.value?.error);
const mode = ref<'raw' | 'input' | 'chunk'>('raw');
const selected = ref<number>();
const chunk = computed(() => selected.value ?? fault.value?.chunk ?? 0);
const text = computed(() => props.output.state !== 'available' ? '' :
  mode.value === 'input' ? details.value?.body :
  mode.value === 'chunk' ? props.output.chunks[chunk.value] : details.value?.raw);
</script>

<template>
  <details class="output" :open="output.state === 'available' && !!output.syntax">
    <summary>调用 {{ output.call }} · {{ tasks[output.task] }} · 公开输出
      <template v-if="output.state === 'available'">（{{ output.chunks.length }} 片）</template>
    </summary>
    <p v-if="output.state === 'protected'">检测到受保护内容，整次输出已隔离。</p>
    <p v-else-if="output.state === 'oversize'">超过诊断容量，未保留片段。</p>
    <template v-else-if="output.state === 'available' && details">
      <p v-if="output.syntax" class="fault">{{ syntaxReasons[output.syntax] }}</p>
      <p v-if="fault" class="fault">
        {{ fault.estimated ? '推算位置，解析器未给出偏移' : '解析器定位' }}<br>
        解析输入第 {{ fault.body.line }} 行第 {{ fault.body.column }} 列 · 偏移 {{ fault.body.offset }} · {{ fault.symbol }}<br>
        原文第 {{ fault.raw.line }} 行第 {{ fault.raw.column }} 列 · 偏移 {{ fault.raw.offset }}<br>
        第 {{ fault.chunk + 1 }} 片 · 片内偏移 {{ fault.within }}
      </p>
      <p v-if="fault">附近内容（转义显示）<code>{{ fault.context }}</code></p>
      <p v-if="output.input">
        {{ inputs[output.input.kind] }} · 原文 {{ details.raw.length }} → 输入 {{ details.body?.length }}<br>
        去掉前 {{ output.input.start }}、后 {{ details.raw.length - output.input.end }} 个 UTF-16 单元
      </p>
      <p v-else>未进入完整解析，显示已收到的公开分片。</p>
      <div class="tabs">
        <button type="button" :aria-pressed="mode === 'raw'" @click="mode = 'raw'">原文</button>
        <button v-if="output.input" type="button" :aria-pressed="mode === 'input'" @click="mode = 'input'">解析输入</button>
        <button v-if="output.chunks.length" type="button" :aria-pressed="mode === 'chunk'" @click="mode = 'chunk'">分片</button>
      </div>
      <div v-if="mode === 'chunk'" class="tabs">
        <button type="button" :disabled="!chunk" @click="selected = chunk - 1">上一片</button>
        <input aria-label="分片序号" type="number" min="1" :max="output.chunks.length" :value="chunk + 1"
          @change="selected = Math.max(0, Math.min(output.chunks.length - 1, Math.floor(($event.target as HTMLInputElement).valueAsNumber || 1) - 1))">
        <button type="button" :disabled="chunk + 1 >= output.chunks.length" @click="selected = chunk + 1">下一片</button>
      </div>
      <pre tabindex="0" aria-label="模型公开文本" v-text="text"></pre>
    </template>
  </details>
</template>

<style scoped>
.output { padding-block: 7px; border-top: 1px solid var(--line); }
summary { cursor: pointer; color: var(--ink); font-weight: 600; }
p { margin: 4px 0; }
.fault { color: var(--danger); }
.tabs { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
button, input {
  min-width: 0;
  padding: 4px 8px;
  background: var(--bg);
  color: var(--ink-2);
  border: 1px solid var(--line);
  font: inherit;
}
input { width: 6em; }
button[aria-pressed="true"] { color: var(--accent); border-color: currentColor; }
button:disabled { opacity: .45; }
pre, code {
  display: block;
  margin: 6px 0 0;
  padding: 8px;
  border: 1px solid var(--line);
  background: var(--code-bg);
  color: var(--code-ink);
  font: 11px/1.6 var(--mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  unicode-bidi: plaintext;
  user-select: text;
}
pre { max-height: 220px; overflow: auto; }
</style>
