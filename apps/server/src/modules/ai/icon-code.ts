import { AI_ICON_CODE_MAX, type AiConversationIcon } from '@rinova/shared';

const batchPattern = /^([A-Z]+)(\d+)$/;

// 批次字母按 A…Z、AA…AZ 递增。
function batchLetters(index: number): string {
  let text = '';
  for (let rest = index; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    text = String.fromCharCode(65 + ((rest - 1) % 26)) + text;
  }
  return text;
}
const batchIndex = (letters: string) => [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);

function highest(codes: readonly string[], prefix: string): number {
  return codes.reduce((max, code) => {
    const rest = code.startsWith(prefix) ? code.slice(prefix.length) : '';
    return /^\d+$/.test(rest) ? Math.max(max, Number(rest)) : max;
  }, 0);
}

export function iconBatch(code: string): string | undefined {
  return batchPattern.exec(code)?.[1];
}

// 编号在对话内唯一，分配后不变。来源层级过深、编号超长时另起批次，直接来源仍由 parentId 记录。
export function nextIconCode(
  codes: readonly string[],
  kind: AiConversationIcon['kind'],
  { parent, batch }: { parent?: string; batch?: string } = {},
): string {
  if (kind !== 'original' && parent) {
    const prefix = parent + '-' + { derived: '', refined: 'R', tuned: 'T' }[kind];
    const code = prefix + (highest(codes, prefix) + 1);
    if (code.length <= AI_ICON_CODE_MAX) return code;
  }
  const letters = batch ?? batchLetters(codes.reduce((max, code) => {
    const used = iconBatch(code);
    return used ? Math.max(max, batchIndex(used)) : max;
  }, 0) + 1);
  return letters + (highest(codes, letters) + 1);
}
