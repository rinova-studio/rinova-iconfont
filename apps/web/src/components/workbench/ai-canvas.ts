import {
  AI_REPLY_MESSAGE_MAX,
  AI_USER_MESSAGE_MAX,
  DEFAULT_TRANSFORM,
  composeTransformMatrix,
  isIdentityMatrix,
  matrixToSvgString,
  multiplyMatrices,
  parseViewBox,
  type AiCandidate,
  type AiChatMessage,
  type IconTransform,
  type Matrix2D,
} from '@rinova/shared';
import type { TurnBlock } from '../../api/ai';
import { collectAiPreviewColors } from '../../utils/svg';

export interface Revision {
  id: number;
  changes?: string[];
  parent?: number;
  prompt: string;
  summary: string;
  blocks?: TurnBlock[];
  choice?: boolean;
  reply?: string;
  base: Snapshot;
  working: Snapshot;
}
export interface ChatTurn {
  incomplete?: boolean;
  id: string;
  kind: 'chat';
  prompt: string;
  // 提问来自点选的选项，不是用户自己输入的话。
  choice?: boolean;
  blocks?: TurnBlock[];
  // 本轮没有生效的原因。没有正文时只供用户回看，不进入后续上下文。
  outcome?: 'failed' | 'stopped';
  reply: string;
}
export type TimelineEntry =
  | ChatTurn
  | {
      id: string;
      kind: 'revision';
      versionId: number;
    };
export interface Snapshot {
  version?: number;
  svg: string;
  transform: IconTransform;
}
interface TurnExtra { reply?: string; blocks?: TurnBlock[]; choice?: boolean }
function turnExtra({ reply, blocks, choice }: TurnExtra = {}) {
  return { ...(reply ? { reply } : {}), ...(blocks?.length ? { blocks } : {}), ...(choice ? { choice } : {}) };
}
export function workspace(
  candidate: AiCandidate,
  transform = DEFAULT_TRANSFORM,
  prompt = '',
  extra?: TurnExtra,
) {
  const initial = { svg: candidate.svg, transform: { ...transform } };
  const versions: Revision[] = [
    {
      id: 1,
      prompt,
      summary: prompt ? candidate.feature || '初稿' : '已载入草稿副本',
      ...turnExtra(extra),
      base: initial,
      working: initial,
    },
  ];
  const entries: TimelineEntry[] = [{ id: 'rev-1', kind: 'revision', versionId: 1 }];
  return {
    candidate: { ...candidate },
    initialName: candidate.name,
    initialSlug: candidate.suggestedSlug,
    slugTouched: false,
    initial,
    current: initial as Snapshot,
    versions,
    entries,
    draft: '',
    undo: [] as Snapshot[],
    redo: [] as Snapshot[],
  };
}
export type Workspace = ReturnType<typeof workspace>;
export function appendChatTurn(
  w: Workspace,
  turn: TurnExtra & { prompt: string; reply: string },
): ChatTurn {
  const entry: ChatTurn = {
    id: `chat-${w.entries.length + 1}`,
    kind: 'chat',
    prompt: turn.prompt,
    ...turnExtra(turn),
    reply: turn.reply,
  };
  w.entries.push(entry);
  return entry;
}

export interface EditPreview {
  svg: string;
  summary: string;
  turn: ChatTurn;
  changes: string[];
}

// 待确认图形只参与下一轮预览。聊天记录与待确认修改分别保存，避免后续回复改写版本信息。
export function previewEdit(w: Workspace, svg: string, prompt: string, summary: string, extra?: TurnExtra, previous?: EditPreview): EditPreview {
  const turn = appendChatTurn(w, { ...extra, prompt, reply: extra?.reply || summary });
  return { svg, summary, turn, changes: [...(previous?.changes ?? []), summary.trim() || prompt] };
}

export function resolvePreview(w: Workspace, preview: EditPreview, accept: boolean) {
  const index = w.entries.findIndex(entry => entry.id === preview.turn.id);
  if (index < 0) return;
  const { prompt, reply, blocks, choice } = preview.turn;
  if (!accept) {
    const note = '（已放弃）';
    preview.turn.reply = reply + note;
    const last = blocks?.map(block => block.type).lastIndexOf('text') ?? -1;
    if (last >= 0) preview.turn.blocks = blocks!.map((block, i) => i === last && block.type === 'text' ? { ...block, text: block.text + note } : block);
    return;
  }
  const length = w.entries.length;
  revise(w, prompt, preview.summary, preview.svg, { reply, blocks, choice, changes: preview.changes });
  // 用版本卡替换对应的预览回复，保留随后交流的时间顺序。
  if (w.entries.length > length) w.entries[index] = w.entries.pop()!;
}

export function revisionTitle(revision: Revision) {
  return revision.changes?.join(' · ') || revision.prompt;
}

// 初稿的名称和特征只描述 V1。后续版本从当前 SVG 读取实际色值，不回写显示名或标识。
export function versionFeature(w: Workspace) {
  const version = w.current.version ?? 1;
  if (version === 1) return w.candidate.feature;
  const { colors } = collectAiPreviewColors(w.current.svg);
  if (colors.size) return '当前配色 ' + [...colors].map(color => color.toUpperCase()).join(' · ');
  return w.versions[version - 1]?.summary || '已修改';
}

export function recoveryPrompt(count: number, retained: number) {
  return '继续生成剩余 ' + (count - retained) + ' 枚（本轮共 ' + count + ' 枚）';
}

// 选项、重试和替换确认有自己的发送内容，不借用输入框暂存。
export function composeMessage(draft: string, supplied?: string) {
  const source = supplied ?? draft;
  const prompt = source.trim();
  if (!prompt || source.length > 400) return;
  return { prompt, remaining: draft.trim() === prompt ? '' : draft };
}
// 没说完或过长的回复要注明，避免模型把断开的地方当成原话的结尾。
function contextReply(text: string, incomplete?: boolean) {
  if (!incomplete && text.length <= AI_REPLY_MESSAGE_MAX) return text;
  const note = incomplete ? '\n\n（这条回复中途停止，没有说完）' : '\n\n（后文较长，已省略）';
  return text.slice(0, AI_REPLY_MESSAGE_MAX - note.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + note;
}
// 已中断的轮次同样进入上下文，用户看得到的内容模型也应知道。重新生成时跳过正在重写的那一轮，避免同一问题出现两次。
export function buildConversationMessages(
  preTurns: readonly ChatTurn[],
  subject?: Workspace,
  maxMessages = 16,
  rewriting?: string,
): AiChatMessage[] {
  const list: AiChatMessage[] = [];
  const pushPair = (userText: string, assistantText: string, incomplete?: boolean) => {
    const u = userText.trim().slice(0, AI_USER_MESSAGE_MAX);
    const a = assistantText.trim();
    if (!u || !a) return;
    list.push({ role: 'user', content: u }, { role: 'assistant', content: contextReply(a, incomplete) });
  };
  const pushTurn = (turn: ChatTurn) => {
    if (turn.id !== rewriting) pushPair(turn.prompt, turn.reply, turn.incomplete);
  };
  for (const turn of preTurns) pushTurn(turn);
  if (subject) {
    for (const entry of subject.entries) {
      if (entry.kind === 'chat') pushTurn(entry);
      else {
        const rev = subject.versions[entry.versionId - 1];
        if (rev && rev.prompt) {
          pushPair(rev.prompt, rev.reply || rev.summary);
        }
      }
    }
  }
  return list.slice(-maxMessages);
}
export function same(a: Snapshot, b: Snapshot) {
  return (
    a.svg === b.svg &&
    (Object.keys(a.transform) as (keyof IconTransform)[]).every(
      (k) => a.transform[k] === b.transform[k],
    )
  );
}
export function commit(w: Workspace, next: Snapshot) {
  if (same(w.current, next)) return;
  w.undo.push(w.current);
  if (w.undo.length > 80) w.undo.shift();
  w.redo = [];
  setCurrent(w, next);
}
function setCurrent(w: Workspace, next: Snapshot) {
  w.current = next;
  w.versions[(next.version ?? 1) - 1]!.working = next;
}
export function revise(
  w: Workspace,
  prompt: string,
  summary: string,
  svg: string,
  extra?: TurnExtra & { changes?: string[] },
) {
  const id = w.versions.length + 1;
  const next = { ...acceptPatch(svg, w.current.transform), version: id };
  if (same(w.current, next)) return;
  w.versions.push({
    id,
    parent: w.current.version ?? 1,
    changes: extra?.changes,
    prompt,
    summary,
    ...turnExtra(extra),
    base: next,
    working: next,
  });
  w.entries.push({ id: `rev-${id}`, kind: 'revision', versionId: id });
  commit(w, next);
}
export function restoreVersion(w: Workspace, id: number) {
  const target = w.versions[id - 1];
  if (!target || id === (w.current.version ?? 1)) return;
  // 切换分支不覆盖任一版本的手调副本，也不沿用另一条分支的撤销栈。
  setCurrent(w, target.working);
  w.undo = [];
  w.redo = [];
}
type ConversationViewport = Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>;
export function atLatest(el: ConversationViewport) {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
}

// 高度变化和程序定位也会触发 scroll。只有用户主动离开底部才暂停跟随。
export function conversationScroll() {
  let reading = false;
  let interacting = false;
  let top = 0;
  return {
    interact() { interacting = true; },
    endInteraction() { interacting = false; },
    // 还没有对话时只有引导和设置，follow 为 false，保持从头显示。
    update(el?: ConversationViewport, latest = false, follow = true) {
      if (latest || !follow) reading = interacting = false;
      if (!el?.clientHeight) return reading;
      if (!follow) {
        if (latest) el.scrollTop = 0;
        top = el.scrollTop;
        return false;
      }
      if (atLatest(el)) reading = false;
      else if (interacting && el.scrollTop < top) reading = true;
      if (!reading && !atLatest(el)) el.scrollTop = el.scrollHeight - el.clientHeight;
      top = el.scrollTop;
      return reading;
    },
  };
}
export function sendsMessage(
  e: Pick<KeyboardEvent, 'key' | 'isComposing' | 'keyCode' | 'shiftKey'>,
) {
  return e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229;
}
export function travel(w: Workspace, back: boolean) {
  const target = (back ? w.undo : w.redo).pop();
  if (!target) return;
  (back ? w.redo : w.undo).push(w.current);
  setCurrent(w, target);
}
export function inverse(t: Matrix2D): Matrix2D {
  const { a, b, c, d, e, f } = t,
    det = a * d - b * c;
  return {
    a: d / det,
    b: -b / det,
    c: -c / det,
    d: a / det,
    e: (c * f - d * e) / det,
    f: (b * e - a * f) / det,
  };
}
export const board = '0 0 24 24';
function wrap(svg: string, matrix: Matrix2D) {
  if (isIdentityMatrix(matrix)) return svg;
  return svg.replace(
    /(<svg\b[^>]*>)([\s\S]*)(<\/svg>)/i,
    (_, start, body, end) =>
      start + '<g transform="' + matrixToSvgString(matrix) + '">' + body + '</g>' + end,
  );
}
// 将用户看到的 24 格坐标直接交给模型。接受后逆变换到工作副本，以便复位只去掉手动变换。
export function acceptPatch(svg: string, transform: IconTransform): Snapshot {
  return { svg: wrap(svg, inverse(composeTransformMatrix(board, transform))), transform };
}
export function render(snapshot: Snapshot) {
  const raw = snapshot.svg;
  const vb = parseViewBox(/\bviewBox="([^"]+)"/.exec(raw)?.[1] ?? board)!;
  const k = 24 / Math.max(vb.width, vb.height);
  const matrix = multiplyMatrices(composeTransformMatrix(board, snapshot.transform), {
    a: k,
    b: 0,
    c: 0,
    d: k,
    e: 12 - (vb.x + vb.width / 2) * k,
    f: 12 - (vb.y + vb.height / 2) * k,
  });
  const svg = raw.replace(
    /<svg\b([^>]*)>/,
    (_, attrs: string) =>
      '<svg' +
      attrs.replace(/\s(?:width|height|viewBox)="[^"]*"/g, '') +
      ' viewBox="' +
      board +
      '">',
  );
  return wrap(svg, matrix);
}
