<script setup lang="ts">
import {
  PLATFORM_CHANGE_CATEGORY_LABELS,
  PLATFORM_CHANGE_CATEGORY_ORDER,
  canMarkCurrentVersionRead,
  findReleaseNote,
  normalizeVersionTag,
  resolveInitialAboutVersion,
  type PlatformChangeCategory,
  type PlatformReleaseNote,
} from '@rinova/shared';
import { computed, onMounted, ref, watch } from 'vue';
import { useAboutStore } from '../../stores/about';
import BrandLogo from '../base/BrandLogo.vue';
import RButton from '../base/RButton.vue';

const props = withDefaults(
  defineProps<{
    requestedVersion?: string;
  }>(),
  {
    requestedVersion: '',
  },
);

const emit = defineEmits<{
  'update:requestedVersion': [version: string];
}>();

const about = useAboutStore();
const selectedVersion = ref('');

const releases = computed<readonly PlatformReleaseNote[]>(() => about.info?.releases ?? []);

const displayCurrentVersion = computed(
  () => about.info?.currentVersion || about.currentVersion,
);

const displayReleasedAt = computed(
  () => about.info?.releasedAt || about.releasedAt || '—',
);

const activeRelease = computed<PlatformReleaseNote | null>(() => {
  if (releases.value.length === 0) {
    return null;
  }
  return findReleaseNote(selectedVersion.value, releases.value) ?? releases.value[0] ?? null;
});

function categoryItems(
  note: PlatformReleaseNote,
  category: PlatformChangeCategory,
): string[] {
  return note[category];
}

function categoryTagClass(category: PlatformChangeCategory): string {
  if (category === 'added') {
    return 'tag-accent';
  }
  if (category === 'improved') {
    return 'tag-mint';
  }
  return 'tag-warn';
}

function isCurrentRelease(version: string): boolean {
  return normalizeVersionTag(version) === normalizeVersionTag(displayCurrentVersion.value);
}

function syncSelectedVersion(): void {
  if (!about.info) {
    return;
  }
  selectedVersion.value = resolveInitialAboutVersion(
    props.requestedVersion || selectedVersion.value,
    about.info.currentVersion,
    about.info.releases,
  );
}

function tryMarkCurrentRead(): void {
  if (about.loading || about.error) {
    return;
  }
  if (canMarkCurrentVersionRead(about.info, selectedVersion.value) && about.info) {
    void about.markVersionRead(about.info.currentVersion);
  }
}

function selectVersion(version: string): void {
  selectedVersion.value = version;
  emit('update:requestedVersion', version);
}

async function loadChangelog(): Promise<void> {
  const loaded = await about.loadAbout();
  if (loaded) {
    syncSelectedVersion();
    tryMarkCurrentRead();
  }
}

watch(
  () => props.requestedVersion,
  (next) => {
    if (!about.info) {
      return;
    }
    const matched = findReleaseNote(next, about.info.releases);
    if (matched) {
      selectedVersion.value = matched.version;
    }
  },
);

watch(
  [() => about.info, selectedVersion],
  () => {
    tryMarkCurrentRead();
  },
);

onMounted(() => {
  void loadChangelog();
});
</script>

<template>
  <div class="pane-stack about-panel" data-testid="profile-about-panel">
    <!-- Top Brand & Current Version Card -->
    <section class="about-hero" aria-label="当前版本信息">
      <div class="about-brand">
        <span class="about-brand-mark">
          <BrandLogo variant="dot-r" />
        </span>
        <div class="about-brand-copy">
          <div class="about-title-row">
            <h3>{{ about.appName }}</h3>
            <span class="tag tag-accent mono" data-testid="about-current-version">
              v{{ displayCurrentVersion }}
            </span>
          </div>
          <p class="field-hint">
            团队共享的私有化图标管理与字体发布平台
          </p>
        </div>
      </div>

      <dl class="about-meta">
        <div class="about-meta-item">
          <dt>当前版本号</dt>
          <dd class="mono" data-testid="about-version-value">v{{ displayCurrentVersion }}</dd>
        </div>
        <div class="about-meta-item">
          <dt>发布日期</dt>
          <dd class="mono" data-testid="about-release-date">{{ displayReleasedAt }}</dd>
        </div>
      </dl>
    </section>

    <!-- Changelog Section -->
    <section class="pane-stack" aria-label="版本更新日志">
      <div class="about-log-head">
        <h3>更新日志</h3>
        <span v-if="releases.length > 0" class="field-hint">
          共 {{ releases.length }} 个版本，点击版本号可切换查看
        </span>
      </div>

      <div v-if="about.loading && !about.info" class="card-box field-hint">
        正在加载更新日志…
      </div>

      <div v-else-if="about.error" class="about-error-box">
        <div class="form-error" role="alert">{{ about.error }}</div>
        <div>
          <RButton
            type="button"
            :disabled="about.loading"
            data-testid="about-retry-btn"
            @click="loadChangelog"
          >
            {{ about.loading ? '重试中…' : '重新加载' }}
          </RButton>
        </div>
      </div>

      <div v-else-if="releases.length === 0" class="card-box field-hint">
        暂无可展示的更新日志。
      </div>

      <template v-else-if="activeRelease">
        <div class="about-version-tabs" role="tablist" aria-label="选择平台版本">
          <button
            v-for="item in releases"
            :key="item.version"
            type="button"
            role="tab"
            class="about-version-tab"
            :class="{ on: activeRelease.version === item.version }"
            :aria-selected="activeRelease.version === item.version"
            :data-testid="`about-version-tab-${item.version}`"
            @click="selectVersion(item.version)"
          >
            <span class="about-tab-ver mono">v{{ item.version }}</span>
            <span class="about-tab-date mono">{{ item.releasedAt }}</span>
            <span v-if="isCurrentRelease(item.version)" class="tag tag-accent about-tab-tag">
              当前版本
            </span>
            <span
              v-if="isCurrentRelease(item.version) && about.hasUnreadUpdate"
              class="about-inline-dot"
              aria-label="未读更新"
              data-testid="about-version-unread-dot"
            />
          </button>
        </div>

        <article
          class="card-box about-release-card"
          role="tabpanel"
          :aria-label="`v${activeRelease.version} 更新日志`"
          data-testid="about-release-detail"
          :data-release-version="activeRelease.version"
        >
          <header class="about-release-head">
            <div class="about-release-title">
              <strong class="mono">v{{ activeRelease.version }}</strong>
              <span v-if="isCurrentRelease(activeRelease.version)" class="tag tag-accent">
                当前使用
              </span>
            </div>
            <span class="mono field-hint">发布日期：{{ activeRelease.releasedAt }}</span>
          </header>

          <p v-if="activeRelease.summary" class="about-release-summary">
            {{ activeRelease.summary }}
          </p>

          <div class="about-categories">
            <template v-for="category in PLATFORM_CHANGE_CATEGORY_ORDER" :key="category">
              <section
                v-if="categoryItems(activeRelease, category).length > 0"
                class="about-category"
                :data-testid="`about-category-${category}`"
              >
                <div class="about-category-head">
                  <span class="tag" :class="categoryTagClass(category)">
                    {{ PLATFORM_CHANGE_CATEGORY_LABELS[category] }}
                  </span>
                </div>
                <ul class="about-change-list">
                  <li
                    v-for="(entry, idx) in categoryItems(activeRelease, category)"
                    :key="`${category}-${idx}`"
                  >
                    {{ entry }}
                  </li>
                </ul>
              </section>
            </template>
          </div>
        </article>
      </template>
    </section>
  </div>
</template>

<style scoped>
.about-hero {
  border: 1px solid var(--line);
  background: var(--bg-subtle);
  padding: 18px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
}

.about-brand {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.about-brand-mark {
  width: 44px;
  height: 44px;
  border: 1px solid var(--line);
  background: var(--bg);
  display: grid;
  place-items: center;
  font-size: 24px;
  flex-shrink: 0;
}

.about-brand-mark :deep(.dot-r) {
  margin-right: 0;
}

.about-brand-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.about-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.about-title-row h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.about-meta {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
}

.about-meta-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.about-meta-item dt {
  font-size: 11.5px;
  color: var(--ink-3);
}

.about-meta-item dd {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}

.about-log-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.about-error-box {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.about-version-tabs {
  display: flex;
  align-items: stretch;
  gap: 8px;
  flex-wrap: wrap;
}

.about-version-tab {
  min-height: var(--ctrl-h);
  padding: 6px 12px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--ink-2);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  transition: background-color 120ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
}

.about-version-tab:hover {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--ink);
}

.about-version-tab.on {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--accent);
}

.about-tab-ver {
  font-weight: 650;
}

.about-tab-date {
  font-size: 11.5px;
  color: var(--ink-3);
}

.about-version-tab.on .about-tab-date {
  color: var(--accent);
  opacity: 0.85;
}

.about-tab-tag {
  font-size: 11px;
  padding: 1px 5px;
}

.about-inline-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
  display: inline-block;
  flex-shrink: 0;
}

.about-release-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.about-release-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.about-release-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
}

.about-release-summary {
  font-size: 13.5px;
  color: var(--ink-2);
  line-height: 1.65;
}

.about-categories {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.about-category {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.about-category-head {
  display: flex;
  align-items: center;
}

.about-change-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-left: 2px;
}

.about-change-list li {
  position: relative;
  padding-left: 16px;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--ink);
}

.about-change-list li::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0.62em;
  width: 5px;
  height: 5px;
  background: var(--ink-3);
}

@media (max-width: 640px) {
  .about-hero {
    padding: 14px 16px;
  }

  .about-release-card {
    padding: 16px;
  }
}
</style>
