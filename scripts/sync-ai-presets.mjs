// 发版前只读比对。只输出 JSON，不访问候选地址，不改应用配置。
import { readFile } from 'node:fs/promises';
import { AI_CLOUD_PRESETS } from '../packages/shared/dist/index.js';

const input = process.argv[2];
async function download() {
  const res = await fetch('https://models.dev/api.json', {
    redirect: 'error', signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw new Error('Models.dev HTTP ' + res.status);
  return res.json();
}
const catalog = input ? JSON.parse(await readFile(input, 'utf8')) : await download();
const sources = new Map([
  ['deepseek', ['deepseek', '@ai-sdk/openai-compatible', 'https://api.deepseek.com']],
  ['openai', ['openai', '@ai-sdk/openai', null]],
  ['anthropic', ['anthropic', '@ai-sdk/anthropic', null]],
  ['moonshot', ['moonshotai-cn', '@ai-sdk/openai-compatible']],
  ['siliconflow', ['siliconflow-cn', '@ai-sdk/openai-compatible']],
  ['openrouter', ['openrouter', '@openrouter/ai-sdk-provider']],
]);
const reviewed = new Set();
const changes = [];
for (const preset of AI_CLOUD_PRESETS) {
  const [id, npm, api = preset.baseUrl] = sources.get(preset.id);
  reviewed.add(id);
  const entry = catalog[id];
  if (entry?.id !== id || entry.npm !== npm || (entry.api ?? null) !== api) {
    changes.push({ id, expected: { npm, api }, actual: entry
      ? { id: entry.id, npm: entry.npm, api: entry.api } : null, preset });
  }
}
const candidates = Object.keys(catalog).sort().filter(id =>
  !reviewed.has(id) && catalog[id]?.npm === '@ai-sdk/openai-compatible'
  && typeof catalog[id].api === 'string' && catalog[id].api.startsWith('https://'),
).map(id => ({ id, api: catalog[id].api }));
console.log(JSON.stringify({ changes, candidates }, null, 2));
if (changes.length) process.exitCode = 1;
