// 离线构建输入可由运维提前下载。应用启动及模型调用都不联网更新目录。
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const source = 'https://models.dev/api.json';
const path = new URL('../apps/server/src/modules/ai/model-specs.json', import.meta.url);
const input = process.argv[2];
async function download() {
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('models.dev HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}
const bytes = input ? await readFile(input) : await download();
const catalog = JSON.parse(bytes);
const defaults = { anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com' };
const rows = [];
let count = 0;
for (const provider of Object.keys(catalog).sort()) {
  const entry = catalog[provider];
  const url = entry.api ?? defaults[provider];
  if (entry.id !== provider || !/^[\w.-]+$/.test(provider) || !/^https:\/\/[\w.-]+(?:\/[\w./-]*)?$/.test(url)) continue;
  // 相同端点、额度及更新日期合并一行，数组只包含精确 ID。
  const groups = new Map();
  for (const id of Object.keys(entry.models).sort()) {
    const m = entry.models[id];
    const { context, output } = m.limit ?? {};
    if (id !== m.id || !id || id.length > 200 || !Number.isSafeInteger(context) || context < 1) continue;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(m.last_updated) ? m.last_updated : null;
    const key = JSON.stringify([context, Number.isSafeInteger(output) && output > 0 ? output : null, date]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
    count++;
  }
  if (groups.size) rows.push([provider, url, [...groups].map(([key, ids]) => [...JSON.parse(key), ids])]);
}
if (!rows.some(([id]) => id === 'deepseek') || count < 100) throw new Error('目录不完整，请核对原始数据');
const meta = { source, sha256: createHash('sha256').update(bytes).digest('hex'),
  license: await readFile(new URL('models.dev.LICENSE', import.meta.url), 'utf8') };
await writeFile(path, JSON.stringify(meta).slice(0, -1) + ',"providers":[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]}\n');
console.log(rows.length, 'providers,', count, 'models, sha256', meta.sha256);
