import {
  aiMemorySchema,
  baseTune,
  createUlid,
  ERROR_CODES,
  sameTune,
  tuneSvg,
  type AiCommitInput,
  type AiCommitResponse,
  type AiCommitResultItem,
  type AiConversationDetail,
  type AiConversationIcon,
  type AiConversationMessage,
  type AiConversationSummary,
  type AiConversationSync,
  type AiMemory,
  type AiRegionSelection,
  type AiTuneInput,
  type AiTuneResponse,
  type AuthUser,
  type IconTune,
  type SvgRule,
} from '@rinova/shared';
import { initStrokeOutline } from '@rinova/svg-engine';
import { and, asc, count, desc, eq, inArray, max, ne } from 'drizzle-orm';
import type { OrmDatabase, SqliteDatabase } from '../../db/client.js';
import { aiConversationIcons, aiConversations, aiMessages, projectIcons } from '../../db/schema.js';
import { withImmediateTransaction } from '../../db/transaction.js';
import { AppError } from '../../errors.js';
import type { IconsService } from '../icons/service.js';
import { assertProjectActive, requireProjectRow } from '../projects/service.js';
import { iconBatch, nextIconCode } from './icon-code.js';
import { validateAndRepairAiSvg } from './validator.js';

// 一次发送的原始要求，补缺、重试和回答提问都从这里继续。只在服务端使用，不随接口返回。
export interface TurnRequest {
  prompt: string;
  refs?: string[];
  // 正在回答的提问，以及用户的原话和其中的引用。
  answer?: string;
  answerRefs?: string[];
  question?: { kind: 'count' | 'source' | 'missing'; targets?: string[] };
  // 只参考这一轮之前的对话，turns 是要带的轮数。
  before: number;
  turns?: number;
  // null 表示独立创作，还没确定时省略。
  source?: string | null;
  count?: number;
  style?: string;
  reference?: { id: string; name: string; svg: string };
  // 发送时正在看和正在对照的图标。
  focus?: string;
  compare?: string[];
  chatOnly?: boolean;
  selection?: AiRegionSelection;
  // 上次没有通过的规则，以及是否改为逐枚补齐。
  rules?: SvgRule[];
  single?: boolean;
}
type ShownPayload = Omit<AiConversationMessage, 'id' | 'seq' | 'turn' | 'role' | 'status' | 'content' | 'createdAt' | 'resumable'>;
export type MessagePayload = ShownPayload & { request?: TurnRequest };
export type StoredMessage = Pick<AiConversationMessage, 'id' | 'seq' | 'turn' | 'role' | 'status' | 'content' | 'createdAt'> & { payload: MessagePayload };
export interface ConversationTarget { projectId: string; ownerId: string; id: string }
export interface ConversationState {
  messages: StoredMessage[];
  icons: AiConversationIcon[];
  memory: AiMemory;
}
export type NewIcon = Pick<AiConversationIcon, 'messageId' | 'kind' | 'name' | 'slug' | 'svg'> &
  Partial<Pick<AiConversationIcon, 'parentId' | 'note' | 'topic' | 'tune'>>;

type ConversationRow = typeof aiConversations.$inferSelect;

export interface ConversationsServiceDeps {
  sqlite: SqliteDatabase;
  orm: OrmDatabase;
  iconsService: Pick<IconsService, 'commitImportBatch'>;
}
export type ConversationsService = ReturnType<typeof createConversationsService>;

const missingIcon = () => new AppError(404, ERROR_CODES.ICON_NOT_FOUND, '图标不在当前对话中，请刷新后重试');

export function createConversationsService({ sqlite, orm, iconsService }: ConversationsServiceDeps) {
  // 正在处理的发送只登记在内存。重启后遗留的「进行中」没有登记，读取时按已停止处理。
  const runs = new Map<string, { signal: AbortSignal; finished: Promise<void> }>();
  const isRunning = (id: string) => runs.has(id);

  // 上一次发送已被中断时等它写完，仍在正常处理就拒绝。
  async function settle(id: string) {
    for (let run = runs.get(id); run; run = runs.get(id)) {
      if (!run.signal.aborted) {
        throw new AppError(409, ERROR_CODES.AI_CONVERSATION_BUSY, '这段对话正在处理上一条消息，请先停止或稍后再试');
      }
      await run.finished;
    }
  }
  function claim(id: string, signal: AbortSignal) {
    let done!: () => void;
    const run = { signal, finished: new Promise<void>((resolve) => { done = resolve; }) };
    runs.set(id, run);
    return () => {
      if (runs.get(id) === run) runs.delete(id);
      done();
    };
  }

  // 对话只对创建者开放。其他人和其他项目一律按不存在处理。
  function requireRow({ projectId, ownerId, id }: ConversationTarget): ConversationRow {
    requireProjectRow(orm, projectId);
    const row = orm.select().from(aiConversations).where(eq(aiConversations.id, id)).get();
    if (!row || row.projectId !== projectId || row.ownerId !== ownerId) {
      throw new AppError(404, ERROR_CODES.AI_CONVERSATION_NOT_FOUND, '对话不存在或已被删除');
    }
    return row;
  }
  function assertWritable(row: ConversationRow) {
    if (row.status === 'archived') {
      throw new AppError(409, ERROR_CODES.AI_CONVERSATION_ARCHIVED, '对话已归档，恢复后才能继续');
    }
  }

  function summarize(row: ConversationRow, iconCount: number): AiConversationSummary {
    return {
      id: row.id, projectId: row.projectId, title: row.title, status: row.status, iconCount,
      running: isRunning(row.id), createdAt: row.createdAt, updatedAt: row.updatedAt,
    };
  }
  function countIcons(id: string) {
    return orm.select({ value: count() }).from(aiConversationIcons)
      .where(eq(aiConversationIcons.conversationId, id)).get()?.value ?? 0;
  }
  function readMemory(row: ConversationRow): AiMemory {
    try {
      const saved = aiMemorySchema.safeParse(JSON.parse(row.memoryJson ?? 'null'));
      if (saved.success) return saved.data;
    } catch {
      // 整理结果损坏时重新从原话开始，消息和图标不受影响。
    }
    return { through: 0, pins: [] };
  }

  function readMessages(id: string, ids?: readonly string[]): StoredMessage[] {
    if (ids && !ids.length) return [];
    return orm.select().from(aiMessages)
      .where(and(eq(aiMessages.conversationId, id), ids ? inArray(aiMessages.id, [...ids]) : undefined))
      .orderBy(asc(aiMessages.seq)).all()
      .map(({ payloadJson, conversationId: _, ...row }) => ({ ...row, payload: JSON.parse(payloadJson) as MessagePayload }));
  }
  // 已入稿以草稿图标仍然存在为准，删除后可以重新加入。
  function readIcons(id: string, ids?: readonly string[]): AiConversationIcon[] {
    if (ids && !ids.length) return [];
    return orm.select({ icon: aiConversationIcons, turn: aiMessages.turn, draft: projectIcons.id })
      .from(aiConversationIcons)
      .innerJoin(aiMessages, eq(aiMessages.id, aiConversationIcons.messageId))
      .leftJoin(projectIcons, eq(projectIcons.id, aiConversationIcons.committedIconId))
      .where(and(eq(aiConversationIcons.conversationId, id), ids ? inArray(aiConversationIcons.id, [...ids]) : undefined))
      .orderBy(asc(aiConversationIcons.createdAt)).all()
      .map(({ icon, turn, draft }) => ({
        id: icon.id, messageId: icon.messageId, code: icon.code, kind: icon.kind, parentId: icon.parentId,
        name: icon.name, slug: icon.slug, note: icon.note, topic: icon.topic, svg: icon.svg,
        tune: icon.tuneJson ? JSON.parse(icon.tuneJson) as IconTune : null,
        locked: icon.locked, turn, committedIconId: draft, createdAt: icon.createdAt,
      }));
  }

  // 补缺按本轮已有的合格图标计算，手调副本不占名额。
  function publish(id: string, messages: readonly StoredMessage[]): AiConversationMessage[] {
    const made = new Map(orm.select({ id: aiConversationIcons.messageId, value: count() }).from(aiConversationIcons)
      .where(and(eq(aiConversationIcons.conversationId, id), ne(aiConversationIcons.kind, 'tuned')))
      .groupBy(aiConversationIcons.messageId).all().map((row) => [row.id, row.value]));
    return messages.map(({ payload: { request, ...shown }, ...message }) => {
      const status = message.status === 'running' && !isRunning(id) ? 'stopped' : message.status;
      const unfinished = status === 'stopped' || status === 'failed';
      const resumable = !!request && unfinished && (!shown.target || (made.get(message.id) ?? 0) < shown.target);
      return { ...message, status, ...shown, ...(resumable ? { resumable } : {}) };
    });
  }

  function sync(id: string, change: { messages?: readonly string[]; icons?: readonly string[]; memory?: boolean } = {}): AiConversationSync {
    const row = orm.select().from(aiConversations).where(eq(aiConversations.id, id)).get()!;
    return {
      conversation: summarize(row, countIcons(id)),
      ...(change.messages?.length ? { messages: publish(id, readMessages(id, change.messages)) } : {}),
      ...(change.icons?.length ? { icons: readIcons(id, change.icons) } : {}),
      ...(change.memory ? { memory: readMemory(row) } : {}),
    };
  }

  function touch(id: string, now = Date.now()) {
    orm.update(aiConversations).set({ updatedAt: now }).where(eq(aiConversations.id, id)).run();
  }
  function addMessage(id: string, message: Omit<StoredMessage, 'id' | 'seq' | 'createdAt'>, now: number) {
    const last = orm.select({ value: max(aiMessages.seq) }).from(aiMessages).where(eq(aiMessages.conversationId, id)).get()?.value ?? 0;
    const messageId = createUlid(now);
    orm.insert(aiMessages).values({
      id: messageId, conversationId: id, seq: last + 1, turn: message.turn, role: message.role, status: message.status,
      content: message.content, payloadJson: JSON.stringify(message.payload), createdAt: now,
    }).run();
    return messageId;
  }

  function lockIcons(id: string, ids: readonly string[]) {
    if (!ids.length) return;
    orm.update(aiConversationIcons).set({ locked: true })
      .where(and(eq(aiConversationIcons.conversationId, id), inArray(aiConversationIcons.id, [...ids]))).run();
  }
  function insertIcon(id: string, icon: NewIcon): string {
    const rows = orm.select({
      id: aiConversationIcons.id, code: aiConversationIcons.code,
      messageId: aiConversationIcons.messageId, createdAt: aiConversationIcons.createdAt,
    }).from(aiConversationIcons).where(eq(aiConversationIcons.conversationId, id)).all();
    // 手调副本相对原图编号，冻结的副本继续手调时与它并列，不再加深一层。
    const base = icon.kind === 'tuned' ? tuneBase(readIcons(id), icon.parentId) : undefined;
    const parent = base?.code ?? rows.find((row) => row.id === icon.parentId)?.code;
    const batch = rows.filter((row) => row.messageId === icon.messageId).map((row) => iconBatch(row.code)).find(Boolean);
    const iconId = createUlid();
    orm.insert(aiConversationIcons).values({
      id: iconId, conversationId: id, messageId: icon.messageId,
      code: nextIconCode(rows.map((row) => row.code), icon.kind, { parent, batch }),
      kind: icon.kind, parentId: icon.parentId ?? null, name: icon.name, slug: icon.slug,
      note: icon.note ?? '', topic: icon.topic ?? '', svg: icon.svg,
      tuneJson: icon.tune ? JSON.stringify(icon.tune) : null,
      // 同一毫秒内连续落库时仍保持先后。
      createdAt: Math.max(Date.now(), ...rows.map((row) => row.createdAt + 1)),
    }).run();
    return iconId;
  }
  function tuneBase(icons: readonly AiConversationIcon[], id: string | null | undefined) {
    let icon = icons.find((item) => item.id === id);
    while (icon?.kind === 'tuned') {
      const { parentId } = icon;
      icon = icons.find((item) => item.id === parentId);
    }
    return icon;
  }

  return {
    settle,
    claim,
    sync,

    list(projectId: string, ownerId: string): AiConversationSummary[] {
      requireProjectRow(orm, projectId);
      const mine = and(eq(aiConversations.projectId, projectId), eq(aiConversations.ownerId, ownerId));
      const counts = new Map(orm.select({ id: aiConversationIcons.conversationId, value: count() }).from(aiConversationIcons)
        .innerJoin(aiConversations, eq(aiConversations.id, aiConversationIcons.conversationId))
        .where(mine).groupBy(aiConversationIcons.conversationId).all().map((row) => [row.id, row.value]));
      return orm.select().from(aiConversations).where(mine)
        .orderBy(desc(aiConversations.updatedAt), desc(aiConversations.id)).all()
        .map((row) => summarize(row, counts.get(row.id) ?? 0));
    },

    async detail(target: ConversationTarget): Promise<AiConversationDetail> {
      requireRow(target);
      // 用户刚点停止就重新读取时，等中断的发送写完，避免先看到旧状态。
      const run = runs.get(target.id);
      if (run?.signal.aborted) await run.finished;
      const row = requireRow(target);
      return {
        conversation: summarize(row, countIcons(row.id)),
        messages: publish(row.id, readMessages(row.id)),
        icons: readIcons(row.id),
        memory: readMemory(row),
      };
    },

    async setArchived(target: ConversationTarget, archived: boolean): Promise<AiConversationSummary> {
      requireRow(target);
      await settle(target.id);
      const row = requireRow(target);
      const status = archived ? 'archived' : 'active';
      if (row.status !== status) {
        orm.update(aiConversations).set({ status, archivedAt: archived ? Date.now() : null })
          .where(eq(aiConversations.id, row.id)).run();
      }
      return summarize({ ...row, status }, countIcons(row.id));
    },

    // 消息和图标随对话删除。已经加入草稿的图标属于项目，不受影响。
    async remove(target: ConversationTarget): Promise<void> {
      requireRow(target);
      await settle(target.id);
      requireRow(target);
      orm.delete(aiConversations).where(eq(aiConversations.id, target.id)).run();
    },

    // 首条消息之前对话还不存在，返回空内容，由 begin 建立。
    load(target: ConversationTarget): ConversationState | undefined {
      requireProjectRow(orm, target.projectId);
      if (!orm.select({ id: aiConversations.id }).from(aiConversations).where(eq(aiConversations.id, target.id)).get()) return undefined;
      const row = requireRow(target);
      assertWritable(row);
      return { messages: readMessages(row.id), icons: readIcons(row.id), memory: readMemory(row) };
    },

    // 用户消息、进行中的回复和已回答的提问在同一事务写入，不会留下只有一半的轮次。
    begin(target: ConversationTarget, input: {
      title: string;
      turn: number;
      user?: { content: string; payload: MessagePayload };
      assistant: MessagePayload;
      // 补缺和重试写回原来的回复。
      assistantId?: string;
      answered?: { id: string; payload: MessagePayload };
      lock?: readonly string[];
    }): { userId?: string; assistantId: string } {
      return withImmediateTransaction(sqlite, () => {
        const now = Date.now();
        orm.insert(aiConversations).values({
          id: target.id, projectId: target.projectId, ownerId: target.ownerId, title: input.title, createdAt: now, updatedAt: now,
        }).onConflictDoNothing().run();
        if (input.answered) {
          orm.update(aiMessages).set({ payloadJson: JSON.stringify(input.answered.payload) }).where(eq(aiMessages.id, input.answered.id)).run();
        }
        lockIcons(target.id, input.lock ?? []);
        touch(target.id, now);
        const userId = input.user && addMessage(target.id, { turn: input.turn, role: 'user', status: 'done', ...input.user }, now);
        if (input.assistantId) {
          orm.update(aiMessages).set({ status: 'running', payloadJson: JSON.stringify(input.assistant) })
            .where(eq(aiMessages.id, input.assistantId)).run();
          return { userId, assistantId: input.assistantId };
        }
        return { userId, assistantId: addMessage(target.id, {
          turn: input.turn, role: 'assistant', status: 'running', content: '', payload: input.assistant,
        }, now) };
      });
    },

    saveMessage(messageId: string, status: AiConversationMessage['status'], payload: MessagePayload) {
      orm.update(aiMessages).set({ status, payloadJson: JSON.stringify(payload) }).where(eq(aiMessages.id, messageId)).run();
    },
    saveMemory(id: string, memory: AiMemory) {
      orm.update(aiConversations).set({ memoryJson: JSON.stringify(memory) }).where(eq(aiConversations.id, id)).run();
    },
    touch,
    lockIcons,
    addIcon(id: string, icon: NewIcon): string {
      return withImmediateTransaction(sqlite, () => insertIcon(id, icon));
    },

    // 参数都相对原图计算。副本还没被使用时直接更新，已被引用、衍生或入稿的保持原样，另存一份新副本。
    async tune(target: ConversationTarget, iconId: string, { tune }: AiTuneInput): Promise<AiTuneResponse> {
      const engine = await initStrokeOutline();
      return withImmediateTransaction(sqlite, () => {
        assertWritable(requireRow(target));
        const icons = readIcons(target.id);
        const icon = icons.find((item) => item.id === iconId);
        const base = tuneBase(icons, iconId);
        if (!icon || !base) throw missingIcon();
        const editing = icon.kind === 'tuned' && !icon.locked;
        if (!editing && sameTune(icon.tune ?? baseTune(base.svg), tune)) {
          throw new AppError(400, ERROR_CODES.AI_INVALID_REQUEST, '没有需要保存的微调');
        }
        let svg: string;
        try {
          svg = validateAndRepairAiSvg(tuneSvg(base.svg, tune), engine).svg;
        } catch {
          throw new AppError(422, ERROR_CODES.AI_SVG_INVALID, '调整后的图形超出 24×24 画板，已保留上一步');
        }
        let changed = iconId;
        if (editing) {
          orm.update(aiConversationIcons).set({ svg, tuneJson: JSON.stringify(tune) }).where(eq(aiConversationIcons.id, iconId)).run();
        } else {
          changed = insertIcon(target.id, {
            messageId: icon.messageId, kind: 'tuned', parentId: icon.id, name: icon.name, slug: icon.slug,
            note: '手调', topic: icon.topic, svg, tune,
          });
          lockIcons(target.id, [icon.id]);
        }
        touch(target.id);
        return { iconId: changed, sync: sync(target.id, { icons: [...new Set([changed, iconId])] }) };
      });
    },

    // 图形只从对话中读取。写入草稿、标记已入稿和系统记录一起提交，重复确认不会再写一次。
    commit(projectId: string, actor: AuthUser, id: string, input: AiCommitInput): AiCommitResponse {
      return withImmediateTransaction(sqlite, () => {
        assertWritable(requireRow({ projectId, ownerId: actor.id, id }));
        assertProjectActive(requireProjectRow(orm, projectId));
        const icons = new Map(readIcons(id, input.items.map((item) => item.iconId)).map((icon) => [icon.id, icon]));
        const rows = input.items.map((item) => {
          const icon = icons.get(item.iconId);
          if (!icon) throw missingIcon();
          return { item, icon };
        });
        const pending = rows.filter(({ icon }) => !icon.committedIconId);
        const written = pending.length ? iconsService.commitImportBatch(projectId, actor, pending.map(({ item, icon }) => ({
          svg: icon.svg, displayName: item.displayName, slug: item.slug, groupId: input.groupId,
          confirmHistoryReuse: item.confirmHistoryReuse,
          sourceMeta: { kind: 'ai' as const, sourceName: 'AI 创作', license: 'Team-Owned (AI Generated)' },
        }))).results : [];
        const now = Date.now();
        const results = new Map<string, AiCommitResultItem>();
        const added: AiConversationIcon[] = [];
        for (const row of written) {
          const { item, icon } = pending[row.index]!;
          if (row.status === 'created' && row.icon) {
            orm.update(aiConversationIcons).set({ committedIconId: row.icon.id, committedAt: now, locked: true })
              .where(eq(aiConversationIcons.id, icon.id)).run();
            added.push({ ...icon, name: item.displayName });
            results.set(icon.id, { iconId: icon.id, status: 'created' });
          } else {
            results.set(icon.id, {
              iconId: icon.id, status: 'failed', reason: row.reason as AiCommitResultItem['reason'],
              message: row.reason === 'DUPLICATE_GRAPHIC' ? '草稿中已有相同图形' : row.message ?? '没有加入，请检查图形和标识',
              ...(row.history ? { history: row.history } : {}),
            });
          }
        }
        const messages: string[] = [];
        if (added.length) {
          const turn = orm.select({ value: max(aiMessages.turn) }).from(aiMessages).where(eq(aiMessages.conversationId, id)).get()?.value ?? 0;
          messages.push(addMessage(id, {
            turn, role: 'system', status: 'done', payload: {},
            content: '已加入草稿：' + added.map((icon) => '#' + icon.code + ' ' + icon.name).join('、'),
          }, now));
          touch(id, now);
        }
        return {
          results: rows.map(({ icon }) => results.get(icon.id) ?? { iconId: icon.id, status: 'existing' }),
          sync: sync(id, { messages, icons: rows.map(({ icon }) => icon.id) }),
        };
      });
    },
  };
}
