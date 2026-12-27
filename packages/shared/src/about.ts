import { z } from 'zod';

export type PlatformChangeCategory = 'added' | 'improved' | 'fixed';

export const PLATFORM_CHANGE_CATEGORY_ORDER: readonly PlatformChangeCategory[] = [
  'added',
  'improved',
  'fixed',
];

export const PLATFORM_CHANGE_CATEGORY_LABELS: Record<PlatformChangeCategory, string> = {
  added: '新增功能',
  improved: '体验优化',
  fixed: '问题修复',
};

export interface PlatformReleaseNote {
  version: string;
  /** 实际发布日期（YYYY-MM-DD），固定记录各版本发布当天，不随安装或升级时间变化。 */
  releasedAt: string;
  summary: string;
  added: string[];
  improved: string[];
  fixed: string[];
}

export interface AboutStatusResponse {
  appName: string;
  currentVersion: string;
  releasedAt: string;
  hasUnreadUpdate: boolean;
  lastReadVersion: string | null;
}

export interface AboutInfoResponse extends AboutStatusResponse {
  releases: PlatformReleaseNote[];
}

export const markReleaseReadSchema = z.object({
  version: z
    .string()
    .trim()
    .min(1, '请提供版本号')
    .max(32, '版本号过长'),
});

export type MarkReleaseReadInput = z.infer<typeof markReleaseReadSchema>;

export interface MarkReleaseReadResponse {
  readVersion: string;
  hasUnreadUpdate: boolean;
  lastReadVersion: string | null;
}

/**
 * 各正式版本面向普通使用者的更新日志（按发布时间从新到旧排列）。
 */
export const PLATFORM_RELEASES: readonly PlatformReleaseNote[] = [
  {
    version: '1.5.2',
    releasedAt: '2026-12-27',
    summary: '管理员可以统一控制 AI 创作和图标编辑器中的 Debug 模式。',
    added: [
      '在「平台管理 → 平台配置」中开启 Debug 模式后，成员可手动记录请求内容和模型公开输出。新安装和升级时默认关闭。',
    ],
    improved: [],
    fixed: [],
  },
  {
    version: '1.5.1',
    releasedAt: '2026-12-27',
    summary: '修复了使用 Docker 从源码安装或升级时因缺少文件而无法构建的问题。',
    added: [],
    improved: [],
    fixed: [
      '源码部署和离线制包现在会带上内置头像、站点图标、字体、服务商标志和模型规格文件。',
      '修复了部分 Mac 在制作离线安装包时因脚本无法识别变量名而中断的问题。',
    ],
  },
  {
    version: '1.5.0',
    releasedAt: '2026-12-27',
    summary: 'AI 创作可以随时换题，也能回到之前的图标继续修改。选图、导入和管理登录设备也更方便了。',
    added: [
      '每个项目都能保存自己的创作对话。输入 @ 可找回之前的图标，查看它从哪张图改来、又衍生了哪些版本。',
      '可以跨轮次比较方案，分别勾选要加入草稿的图标。对话可归档、恢复或删除，删除对话不会移除已加入草稿的图标。',
      '导入时可以直接选择或拖入整个文件夹。还没同步到本地的图库也能按需预览。',
      '个人资料支持裁剪头像、选用内置头像和退出其他设备。管理员可筛选登录日志。',
      '在「关于」里可以查看历次更新，有新版本内容时会显示未读提醒。',
    ],
    improved: [
      '可以先讨论再画图，支持单色和多色。没说数量时会先询问，每轮最多四枚。停止后保留合格结果，可以只补缺少的部分。',
      '创作时可查看预计剩余的上下文容量，展开查看模型返回的思考内容和工具记录。',
      '添加服务商时可搜索目录、查看兼容情况、修改或恢复默认地址。模型名称可以搜索选择，也可以手动输入。',
      '工作台支持分别修改图标名称和英文标识，图标篮和详情面板可在选图时随时查看。',
    ],
    fixed: [
      '修复了部分图标在外部图库中预览时原色和透明背景显示不正确的问题。',
      '修复了模型列表在窄栏中操作按钮换行，以及长回复中的表格无法正常显示的问题。',
    ],
  },
  {
    version: '1.1.0',
    releasedAt: '2026-12-23',
    summary: '简化了外部图标库挑图、跨项目复用和 AI 创作流程，找图和整理草稿都更顺手。',
    added: [
      '打开外部图标库后，不用先输入关键词就能直接浏览图标，向下滚动会自动加载更多，还能跨多个图库一起选好后直接加入当前项目草稿。',
      '现在可以从其他项目直接浏览并挑选图标复制到当前项目，支持选择已发布版本或草稿中的图标。',
      '外部图标库支持按当前项目筛选全部、已加入或未加入的图标，方便区分哪些图标已经用过。',
      '在 AI 创作中可以一次选择生成 1 到 4 个方案，选好满意的版本后可以直接加入项目草稿。',
      '批量选中多个图标后，页面底部会出现操作栏，可以一次性移动分组、加入图标篮、批量删除或复制到其他项目。',
    ],
    improved: [
      '在首页点击项目卡片的标题、图标预览或空白区域，都能直接进入同一个图标库；卡片上的下载按钮仍可单独点击。',
      '外部图标库搜索支持购物车、设置、首页、查找等常用中文词，并且将「管理图标库」与「新增图标库」分开展示，查找和停用图库更清晰。',
      '外部图标库的选图区域铺满可用宽度，打开新增图库时会按当前可视范围展示样例，某个图库加载失败时可以单独重试。',
      '在 AI 创作中点击整张方案卡片就能同时预览并选中，开启多选后可以一次勾选多个方案；右上角的深浅背景开关会同步切换画布和实际尺寸预览。',
      '工作台里的「新建分组」移到了更顺手的位置，AI 配置页也会按模型清晰显示排队、检测中和结果状态，避免重复点击。',
    ],
    fixed: [
      '修复了部分图标在鼠标悬停时外框边缘被裁切的问题。',
      '修复了图标数量较少时，深色预览背景无法铺满整个图标面板空白区域的问题。',
      '修复了关闭图库管理弹窗时误清空已选图标的问题，现在关闭弹窗后会保留原有选择。',
      '修复了项目工作台顶部标签栏下方出现多余留白的问题。',
      '修复了在「已加入」视图下切换筛选后，刚加入的新图标未能及时显示在列表中的问题。',
    ],
  },
  {
    version: '1.0.0',
    releasedAt: '2026-12-22',
    summary: 'Rinova Iconfont 首个正式版本，团队可以在自有服务器内完成从图标收集、创作到版本发布的全流程。',
    added: [
      '支持按项目共享维护图标草稿，团队成员可以导入本地图标文件、复用其他项目的图标，或从外部和本地图标库挑选图标；同步后的图库在离线环境下也能正常浏览。',
      '支持在 AI 创作中通过连续对话生成和修改图标，可以随时对比不同历史版本，不满意时回退到任意版本继续调整。',
      '支持手动发布固定版本，并一键下载包含字体文件、独立图标文件和使用示例的完整压缩包。',
      '支持创建只读访问令牌，方便在外部工具中直接检索已发布的图标并下载对应版本包。',
      '支持管理员统一管理团队账号，并支持单个项目和整站数据的备份与恢复。',
    ],
    improved: [],
    fixed: [],
  },
];

export function normalizeVersionTag(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/^v/i, '');
}

export function findReleaseNote(
  version: string,
  releases: readonly PlatformReleaseNote[] = PLATFORM_RELEASES,
): PlatformReleaseNote | undefined {
  const normalized = normalizeVersionTag(version);
  if (!normalized) {
    return undefined;
  }
  return releases.find((item) => normalizeVersionTag(item.version) === normalized);
}

export function hasReleaseEntries(note: PlatformReleaseNote | null | undefined): boolean {
  if (!note) {
    return false;
  }
  return note.added.length > 0 || note.improved.length > 0 || note.fixed.length > 0;
}

export function resolveInitialAboutVersion(
  requestedVersion: string | null | undefined,
  currentVersion: string,
  releases: readonly PlatformReleaseNote[],
): string {
  const requested = findReleaseNote(requestedVersion ?? '', releases);
  if (requested) {
    return requested.version;
  }
  const current = findReleaseNote(currentVersion, releases);
  if (current) {
    return current.version;
  }
  return releases[0]?.version ?? currentVersion;
}

export function canMarkCurrentVersionRead(
  info: AboutInfoResponse | null,
  selectedVersion: string | null | undefined,
): boolean {
  if (!info || !info.hasUnreadUpdate) {
    return false;
  }
  const normalizedSelected = normalizeVersionTag(selectedVersion);
  const normalizedCurrent = normalizeVersionTag(info.currentVersion);
  if (!normalizedSelected || normalizedSelected !== normalizedCurrent) {
    return false;
  }
  const currentRelease = findReleaseNote(info.currentVersion, info.releases);
  return hasReleaseEntries(currentRelease);
}
