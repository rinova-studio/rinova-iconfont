<script setup lang="ts">
import type { FontConfig } from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import AppIcon from '../base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import ManualCopyModal from '../base/ManualCopyModal.vue';

const props = defineProps<{
  open: boolean;
  projectName: string;
  projectSlug: string;
  version: string;
  iconCount: number;
  fontCount?: number;
  svgCount?: number;
  fontConfig?: FontConfig | null;
  downloading?: boolean;
}>();

const emit = defineEmits<{
  close: [];
  download: [];
}>();

const toast = useToastStore();
const manualCopyTitle = ref('');
const manualCopyText = ref('');

function onKeydown(event: KeyboardEvent): void {
  if (!props.open) {
    return;
  }
  if (shouldCloseOverlayOnEscape(event, 'drawer')) {
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
});

const isPureSvg = computed(() => {
  if (typeof props.fontCount === 'number' && props.iconCount > 0) {
    return props.fontCount === 0;
  }
  return false;
});

const fontFamily = computed(() => props.fontConfig?.fontName || props.projectSlug || 'iconfont');
const baseClass = computed(() => props.fontConfig?.baseClass || 'iconfont');
const prefix = computed(() => props.fontConfig?.prefix || 'icon-');

const dirStructure = computed(() => {
  if (isPureSvg.value) {
    return `${props.projectSlug}-${props.version}/
├── manifest.json       # 版本清单（名称、标识、来源、许可证）
├── preview.html        # 离线本地标本页
└── svg/
    ├── <slug>.svg      # 规范化单色 / 原彩 SVG 图标
    └── ...`;
  }
  return `${props.projectSlug}-${props.version}/
├── fonts/
│   ├── ${fontFamily.value}.woff2
│   ├── ${fontFamily.value}.ttf
│   └── ${fontFamily.value}.svg
├── iconfont.css        # @font-face 与 .${baseClass.value} 样式定义
├── manifest.json       # 版本元数据与 Unicode 码点映射
├── preview.html        # 离线打开即可查阅所有图标
└── svg/                # 全量图标 SVG 源备份`;
});

const usageSnippet = computed(() => {
  if (isPureSvg.value) {
    return `<!-- 本版本为纯 SVG 图标库，直接引用解压后的本地 SVG 文件 -->
<img src="./assets/icons/${props.projectSlug}/svg/home.svg" width="20" height="20" alt="首页" />`;
  }
  return `<!-- 1. 引入解压后的本地样式（无外网依赖） -->
<link rel="stylesheet" href="./assets/icons/${props.projectSlug}/iconfont.css" />

<!-- 2. 在页面中使用图标 -->
<i class="${baseClass.value} ${prefix.value}home" aria-hidden="true"></i>`;
});

async function copyCode(title: string, text: string): Promise<void> {
  const ok = await writeClipboardText(text);
  if (ok) {
    toast.show(`已复制${title}`);
  } else {
    manualCopyTitle.value = title;
    manualCopyText.value = text;
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="drawer-mask" @click.self="emit('close')">
      <aside class="drawer guide-drawer" role="dialog" aria-label="版本接入指南">
        <div class="drawer-head">
          <div class="guide-title">
            <AppIcon name="book" :size="16" />
            <h3>接入指南</h3>
            <span class="tag tag-accent mono">{{ version }}</span>
          </div>
          <button type="button" class="btn btn-sm btn-icon" aria-label="关闭接入指南" @click="emit('close')">
            <AppIcon name="close" :size="14" />
          </button>
        </div>

        <div class="drawer-body">
          <div class="guide-meta">
            <div>
              <strong>{{ projectName }}</strong>
              <span class="mono">{{ projectSlug }} · {{ version }}</span>
            </div>
            <span class="tag" :class="isPureSvg ? 'tag-warn' : 'tag-mint'">
              {{ isPureSvg ? '纯 SVG 库（无字体文件）' : '字体包 + SVG 双产物' }}
            </span>
          </div>

          <section class="guide-section">
            <div class="guide-section-head">
              <h4>1. 下载并解压版本包</h4>
              <button
                type="button"
                class="btn btn-sm btn-blue"
                :disabled="downloading"
                @click="emit('download')"
              >
                <AppIcon name="download" :size="13" />
                <span>{{ downloading ? '下载中...' : `下载 ${version} ZIP` }}</span>
              </button>
            </div>
            <p class="field-hint">
              每个版本 ZIP 均为完全自包含的静态目录，可直接放入项目静态资源目录，适合内网与离线环境长期锁版使用。
            </p>
            <pre class="code">{{ dirStructure }}</pre>
          </section>

          <section class="guide-section">
            <div class="guide-section-head">
              <h4>2. {{ isPureSvg ? '在页面中引用 SVG' : '引入样式并使用图标' }}</h4>
              <button
                type="button"
                class="btn btn-sm"
                @click="copyCode('接入示例代码', usageSnippet)"
              >
                <AppIcon name="copy" :size="13" />
                <span>复制代码</span>
              </button>
            </div>
            <pre class="code">{{ usageSnippet }}</pre>
          </section>

          <section class="guide-section">
            <h4>3. 离线升级与回滚说明</h4>
            <ul class="guide-list">
              <li>所有码点（Unicode）与标识（slug）在已发布版本中永久冻结，重新下载可获得与原始发布完全一致的产物。</li>
              <li>升级新版本时，整体替换版本目录即可；若需回滚，直接重新下载历史版本 ZIP 覆盖。</li>
              <li>搭配个人 MCP 只读访问令牌，AI 编码助手也可自动按当前版本检索并下载该 ZIP 包。</li>
            </ul>
          </section>
        </div>

        <div class="drawer-foot">
          <button type="button" class="btn" @click="emit('close')">关闭</button>
        </div>
      </aside>
    </div>

    <ManualCopyModal
      :open="Boolean(manualCopyText)"
      :title="manualCopyTitle"
      :content="manualCopyText"
      @close="manualCopyText = ''"
    />
  </Teleport>
</template>

<style scoped>
.guide-drawer {
  width: 520px;
}

.guide-title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.guide-meta {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.guide-meta > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.guide-meta .mono {
  font-size: 11px;
  color: var(--ink-3);
}

.guide-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.guide-section h4 {
  font-size: 13px;
  font-weight: 700;
}

.guide-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.guide-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-left: 16px;
  list-style: disc;
  font-size: 12px;
  color: var(--ink-2);
  line-height: 1.6;
}
</style>
