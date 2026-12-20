<script setup lang="ts">
import type { FontConfig } from '@rinova/shared';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useToastStore } from '../../stores/toast';
import { writeClipboardText } from '../../utils/clipboard';
import { formatVersionLabel } from '../../utils/format';
import AppIcon from '../base/AppIcon.vue';
import { shouldCloseOverlayOnEscape } from '../base/escape-guard';
import ManualCopyModal from '../base/ManualCopyModal.vue';
import SvgGlyph from '../SvgGlyph.vue';

const props = defineProps<{
  open: boolean;
  projectName: string;
  projectSlug: string;
  version: string;
  iconCount: number;
  fontCount?: number;
  svgCount?: number;
  fontConfig?: FontConfig | null;
  sampleFontSlug?: string;
  sampleSvgSlug?: string;
  sampleGlyphSvg?: string;
  samplePreserveColor?: boolean;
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

const versionLabel = computed(() => formatVersionLabel(props.version));

const isPureSvg = computed(() => {
  if (typeof props.fontCount === 'number' && props.iconCount > 0) {
    return props.fontCount === 0;
  }
  return false;
});

const hasSvgOnlyIcons = computed(() => {
  if (isPureSvg.value) return true;
  if (typeof props.svgCount === 'number') return props.svgCount > 0;
  return Boolean(props.sampleSvgSlug);
});

const fileName = computed(() => props.fontConfig?.fileName || 'iconfont');
const baseClass = computed(() => props.fontConfig?.baseClass || 'iconfont');
const prefix = computed(() => props.fontConfig?.prefix || 'icon-');
const fontDir = computed(() => props.fontConfig?.fontDir ?? 'fonts/');
const formats = computed(() =>
  props.fontConfig?.formats?.length ? props.fontConfig.formats : ['woff2', 'woff', 'ttf'],
);
const fontSlug = computed(() => props.sampleFontSlug || 'home');
const svgSlug = computed(() => props.sampleSvgSlug || props.sampleFontSlug || 'badge');

const dirStructure = computed(() => {
  const root = `${props.projectSlug}-${versionLabel.value}/`;
  if (isPureSvg.value) {
    return `${root}
├── manifest.json            # 版本清单（名称、标识、来源、许可证）
├── demo.html                # 离线本地标本页（双击直接打开核对）
├── THIRD_PARTY_LICENSES.txt # 第三方开源许可汇总
└── svg/
    ├── ${svgSlug.value}.svg
    └── ...`;
  }
  const fontLines = formats.value.map((ext, idx, arr) => {
    const branch = idx === arr.length - 1 ? '└──' : '├──';
    return `│   ${branch} ${fileName.value}.${ext}`;
  });
  const dirBlock = fontDir.value
    ? `├── ${fontDir.value}\n${fontLines.join('\n')}`
    : formats.value.map((ext) => `├── ${fileName.value}.${ext}`).join('\n');
  return `${root}
${dirBlock}
├── ${fileName.value}.css    # @font-face 与 .${baseClass.value} 样式定义
├── manifest.json            # 版本元数据与 Unicode 码点映射
├── demo.html                # 离线本地标本页（双击直接打开核对）
├── THIRD_PARTY_LICENSES.txt # 第三方开源许可汇总
└── svg/                     # 全量图标独立 SVG 备份`;
});

const cssLinkSnippet = computed(
  () => `<link rel="stylesheet" href="./${fileName.value}.css" />`,
);

const fontHtmlSnippet = computed(
  () => `<i class="${baseClass.value} ${prefix.value}${fontSlug.value}" aria-hidden="true"></i>`,
);

const svgHtmlSnippet = computed(
  () => `<img src="./svg/${svgSlug.value}.svg" width="20" height="20" alt="${svgSlug.value}" />`,
);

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
      <aside class="drawer guide-drawer" role="dialog" :aria-label="`${projectName} ${versionLabel} 接入方式`">
        <div class="drawer-head">
          <div class="guide-title">
            <AppIcon name="book" :size="16" />
            <h3>{{ projectName }} · <span class="mono">{{ versionLabel }}</span> 接入方式</h3>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-flat btn-icon"
            aria-label="关闭"
            @click="emit('close')"
          >
            <AppIcon name="close" :size="15" />
          </button>
        </div>

        <div class="drawer-body guide-body">
          <section class="guide-section">
            <div class="guide-sec-head">
              <h4><span class="mono step-num">01</span> 下载并解压离线资源包</h4>
              <button
                type="button"
                class="btn btn-sm btn-blue"
                :disabled="downloading"
                @click="emit('download')"
              >
                <AppIcon name="download" :size="13" />
                <span>{{ downloading ? '下载中...' : '下载版本 ZIP' }}</span>
              </button>
            </div>
            <p class="field-hint">
              解压 <span class="mono">{{ projectSlug }}-{{ versionLabel }}.zip</span> 到业务项目的静态资源目录，全程零外部 CDN 依赖：
            </p>
            <pre class="code">{{ dirStructure }}</pre>
          </section>

          <template v-if="!isPureSvg">
            <section class="guide-section">
              <div class="guide-sec-head">
                <h4><span class="mono step-num">02</span> 在页面 &lt;head&gt; 中引入样式</h4>
                <button
                  type="button"
                  class="btn btn-xs btn-flat"
                  @click="copyCode('样式引用', cssLinkSnippet)"
                >
                  <AppIcon name="copy" :size="12" />
                  <span>复制样式引用</span>
                </button>
              </div>
              <pre class="code">{{ cssLinkSnippet }}</pre>
            </section>

            <section class="guide-section">
              <div class="guide-sec-head">
                <h4><span class="mono step-num">03</span> 在页面中插入字体图标</h4>
                <button
                  type="button"
                  class="btn btn-xs btn-flat"
                  @click="copyCode('HTML 示例', fontHtmlSnippet)"
                >
                  <AppIcon name="copy" :size="12" />
                  <span>复制 HTML</span>
                </button>
              </div>
              <pre class="code">{{ fontHtmlSnippet }}</pre>
            </section>
          </template>

          <section v-if="hasSvgOnlyIcons" class="guide-section">
            <div class="guide-sec-head">
              <h4>
                <span class="mono step-num">{{ isPureSvg ? '02' : 'SVG' }}</span>
                独立 SVG · 直接插入图片
              </h4>
              <button
                type="button"
                class="btn btn-xs btn-flat"
                @click="copyCode('独立 SVG 示例', svgHtmlSnippet)"
              >
                <AppIcon name="copy" :size="12" />
                <span>复制 HTML</span>
              </button>
            </div>
            <pre class="code">{{ svgHtmlSnippet }}</pre>
          </section>

          <section class="guide-section">
            <h4>核对显示效果</h4>
            <div class="verify-card">
              <div v-if="sampleGlyphSvg" class="verify-glyph">
                <SvgGlyph
                  :svg="sampleGlyphSvg"
                  :size="32"
                  :preserve-color="samplePreserveColor"
                />
              </div>
              <div class="verify-text">
                <strong class="mono">{{ isPureSvg ? svgSlug : `${prefix}${fontSlug}` }}</strong>
                <p class="field-hint">
                  解压后可直接离线打开包内 <span class="mono">demo.html</span> 核对全部 {{ iconCount }} 枚图标与码点；第三方许可声明位于 <span class="mono">THIRD_PARTY_LICENSES.txt</span>。
                </p>
              </div>
            </div>
          </section>
        </div>

        <div class="drawer-foot">
          <button type="button" class="btn" @click="emit('close')">关闭</button>
        </div>
      </aside>
    </div>
  </Teleport>

  <ManualCopyModal
    :open="Boolean(manualCopyText)"
    :title="manualCopyTitle"
    :content="manualCopyText"
    @close="manualCopyText = ''"
  />
</template>

<style scoped>
.guide-drawer {
  width: min(500px, 100vw);
}

.guide-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink);
  min-width: 0;
}

.guide-title h3 {
  font-size: 15px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guide-body {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.guide-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.guide-section h4 {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--ink);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.step-num {
  color: var(--accent);
  font-size: 12px;
}

.guide-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.verify-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  background: var(--bg-subtle);
}

.verify-glyph {
  width: 48px;
  height: 48px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.verify-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
</style>
