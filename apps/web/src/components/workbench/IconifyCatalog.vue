<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  ICONIFY_PREVIEW_PAGE_SIZE,
  type AdminIconifyCatalogItem as Library,
  type IconifyCompareResponse,
  type IconifyPreviewResponse,
} from '@rinova/shared';
import { sourcesApi } from '../../api/sources';
import { formatErrorMessage } from '../../utils/error-messages';
import { catalogAction, filterCatalog, orderCatalog } from './iconify-catalog';

const props = defineProps<{ items: Library[]; choosing: string }>();
const emit = defineEmits<{ choose: [item: Library, query: string] }>();
const mode = ref<'libraries' | 'compare'>('libraries');
const filter = ref('');
const keyword = ref('');
const comparison = ref<IconifyCompareResponse>();
const comparing = ref(false);
const compareError = ref('');
const page = ref(1);
const pageSize = 6;
const input = ref<HTMLInputElement>();
const panel = ref<HTMLElement>();
const detail = ref<Library>();
const detailQuery = ref('');
const detailPage = ref(1);
const detailResult = ref<IconifyPreviewResponse>();
const detailError = ref('');
const retry = ref(0);
const previews = ref<Record<string, IconifyPreviewResponse | null>>({});
const saved = new Map<string, IconifyPreviewResponse>();
const hits = computed(() => new Map(comparison.value?.groups.map(group => [group.prefix, group.names])));
const results = computed(() => {
  const items = mode.value === 'compare'
    ? props.items.filter(item => hits.value.has(item.prefix))
    : filterCatalog(props.items, filter.value);
  return orderCatalog(items);
});
const visible = computed(() => results.value.slice((page.value - 1) * pageSize, page.value * pageSize));
const pages = computed(() => Math.ceil(results.value.length / pageSize));
const detailPages = computed(() => Math.ceil((detailResult.value?.total ?? 0) / ICONIFY_PREVIEW_PAGE_SIZE));

function actionLabel(item: Library) {
  if (props.choosing === item.prefix) return '处理中…';
  const action = catalogAction(item);
  return action === 'select' ? '选择图库' : action === 'enable' ? '启用并选择' : '信息不全，暂不可用';
}

function imageUrl(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function focusInput() {
  void nextTick(() => input.value?.focus());
}

function switchMode(next: typeof mode.value) {
  mode.value = next;
  page.value = 1;
  focusInput();
}

async function compare() {
  const query = keyword.value.trim();
  if (!query || comparing.value) return;
  comparing.value = true;
  comparison.value = undefined;
  compareError.value = '';
  page.value = 1;
  try {
    comparison.value = await sourcesApi.compareIconify(query);
  } catch (error) {
    compareError.value = formatErrorMessage(error, '跨库搜索失败，请重试');
  } finally {
    comparing.value = false;
  }
}

function browse(item?: Library) {
  detail.value = item;
  detailQuery.value = mode.value === 'compare' ? comparison.value?.query ?? '' : '';
  detailPage.value = 1;
  focusInput();
  panel.value?.scrollIntoView({ block: 'start' });
}

function turnPage(delta: number) {
  if (detail.value) detailPage.value += delta;
  else page.value += delta;
  panel.value?.scrollIntoView({ block: 'start' });
}

watch(filter, () => { page.value = 1; });
watch(detailQuery, () => { detailPage.value = 1; });
onMounted(focusInput);

watch([visible, detail, retry], ([items, current], _, cleanup) => {
  if (current) return;
  let stale = false;
  previews.value = {};
  const queue = [...items];
  async function worker() {
    while (!stale) {
      const item = queue.shift();
      if (!item) return;
      const prefix = item.prefix;
      const names = mode.value === 'compare' ? hits.value.get(prefix) : undefined;
      const key = [prefix, ...(names ?? [])].join(':');
      const cached = saved.get(key);
      if (cached) {
        previews.value[prefix] = cached;
        continue;
      }
      try {
        const result = await sourcesApi.previewIconify(names
          ? { mode: 'matches', prefix, names }
          : { mode: 'samples', prefix, samples: item.samples.filter(name => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && name.length <= 128).slice(0, 8) });
        if (saved.size >= 24) saved.delete(saved.keys().next().value!);
        saved.set(key, result);
        if (!stale) previews.value[prefix] = result;
      } catch {
        if (!stale) previews.value[prefix] = null;
      }
    }
  }
  const timer = setTimeout(() => {
    for (let i = 0; i < Math.min(3, items.length); i++) void worker();
  }, 200);
  cleanup(() => { stale = true; clearTimeout(timer); });
}, { immediate: true });

watch([detail, detailPage, detailQuery, retry], ([item, pageNumber, query], _, cleanup) => {
  if (!item) return;
  detailResult.value = undefined;
  detailError.value = '';
  let stale = false;
  const timer = setTimeout(async () => {
    try {
      const data = await sourcesApi.previewIconify({ mode: 'browse', prefix: item.prefix, query, page: pageNumber });
      if (!stale) detailResult.value = data;
    } catch (error) {
      if (!stale) detailError.value = formatErrorMessage(error, '图库预览失败，请重试');
    }
  }, query ? 300 : 0);
  cleanup(() => { stale = true; clearTimeout(timer); });
});
</script>

<template>
  <div ref="panel" class="catalog">
    <template v-if="!detail">
      <div class="toolbar">
        <div class="modes">
          <button type="button" class="btn" :aria-pressed="mode === 'libraries'" @click="switchMode('libraries')">找图库</button>
          <button type="button" class="btn" :aria-pressed="mode === 'compare'" @click="switchMode('compare')">跨库比图标</button>
        </div>
        <input v-if="mode === 'libraries'" ref="input" v-model="filter" class="input" type="search"
          aria-label="搜索图标库名称或前缀" placeholder="搜索图库名称或前缀，如 Lucide、Ant Design" />
        <template v-else>
          <input ref="input" v-model="keyword" type="search" class="input" maxlength="100" aria-label="跨库搜索图标"
            placeholder="输入图标关键词，如购物车、cart" :disabled="comparing" @keydown.enter.prevent="compare" />
          <button type="button" class="btn btn-blue" :disabled="!keyword.trim() || comparing" @click="compare">
            {{ comparing ? '搜索中…' : '搜索对比' }}
          </button>
        </template>
      </div>
      <div class="summary">
        <strong>Iconify 在线目录</strong>
        <span v-if="mode === 'libraries'">{{ results.length }} 个图库 · 优先展示首页、搜索、用户、设置，缺少时展示本库其他图标</span>
        <span v-else-if="comparison">“{{ comparison.query }}” 命中 {{ results.length }} 个图库{{ comparison.limited ? ' · 仅对比前 999 个搜索结果' : '' }}</span>
        <span v-else>按图标用途比较不同图库的画法，无需启用。</span>
      </div>
      <div v-if="mode === 'compare' && comparing" class="notice" role="status">正在跨库搜索…</div>
      <div v-else-if="mode === 'compare' && compareError" class="notice" role="alert">{{ compareError }}</div>
      <div v-else-if="mode === 'compare' && !comparison" class="summary">
        试试
        <button v-for="word in ['购物车', '首页', '用户', '设置']" :key="word" type="button" class="btn btn-sm"
          @click="keyword = word; compare()">{{ word }}</button>
      </div>
      <div v-else-if="!results.length" class="notice" role="status">
        {{ mode === 'compare' ? '未找到图标，请换用英文关键词。' : '未找到匹配的图库，请换个名称或前缀。' }}
      </div>
      <div v-else class="cards">
        <article v-for="item in visible" :key="item.prefix" class="library">
          <button type="button" class="open" :aria-label="'浏览 ' + item.name" @click="browse(item)">
            <span class="heading"><strong>{{ item.name }}</strong><span v-if="item.enabled" class="badge">已启用</span></span>
            <span class="meta"><code>{{ item.prefix }}</code> · {{ item.total.toLocaleString() }} 枚 · {{ item.licenseSpdx || item.licenseTitle || '许可未知' }}</span>
            <span class="strip">
              <template v-if="previews[item.prefix]?.icons.length">
                <template v-for="icon in previews[item.prefix]?.icons" :key="icon.name">
                  <img v-if="icon.svg" :src="imageUrl(icon.svg)" :alt="icon.name" :title="icon.name" />
                  <span v-else :title="icon.name + ' 暂不可预览'">—</span>
                </template>
              </template>
              <span v-else-if="previews[item.prefix] === undefined" class="loading">加载样例…</span>
              <span v-else>暂无样例，点击浏览图库</span>
            </span>
          </button>
          <div class="foot">
            <button type="button" class="link" @click="browse(item)">浏览图标 →</button>
            <button type="button" class="btn btn-sm" :disabled="!!choosing || catalogAction(item) === 'unavailable'"
              @click="emit('choose', item, mode === 'compare' ? comparison?.query ?? '' : '')">{{ actionLabel(item) }}</button>
          </div>
        </article>
      </div>
      <div v-if="visible.some(item => previews[item.prefix] === null)" class="summary" role="status">
        部分样例加载失败。<button type="button" class="link" @click="retry++">重试</button>
      </div>
    </template>
    <template v-else>
      <div class="toolbar">
        <button class="btn" type="button" @click="browse()">← 返回目录</button>
        <strong>{{ detail.name }}</strong>
        <span class="meta">{{ detail.total.toLocaleString() }} 枚 · {{ detail.licenseSpdx || detail.licenseTitle || '许可未知' }}</span>
        <button type="button" class="btn btn-blue choose" :disabled="!!choosing || catalogAction(detail) === 'unavailable'"
          @click="emit('choose', detail, detailResult?.query ?? '')">{{ actionLabel(detail) }}</button>
      </div>
      <div class="toolbar">
        <input ref="input" v-model="detailQuery" class="input" type="search" maxlength="100"
          placeholder="搜索本库图标，如购物车、shopping-cart" aria-label="搜索本库图标" />
        <button v-if="detailQuery" type="button" class="btn" @click="detailQuery = ''">浏览全部</button>
      </div>
      <div v-if="detailError" class="notice" role="alert">
        {{ detailError }} <button type="button" class="link" @click="retry++">重试</button>
      </div>
      <div v-else-if="!detailResult" class="notice" role="status">正在加载图标…</div>
      <div v-else-if="!detailResult.total" class="notice" role="status">没有匹配的图标，试试其他英文名称。</div>
      <template v-else>
        <div class="summary">
          <span v-if="detailResult.query">“{{ detailResult.query }}”</span>
          {{ detailResult.total.toLocaleString() }} 枚 · 点击图标可用其名称筛选
        </div>
        <div class="icons">
          <button v-for="icon in detailResult.icons" :key="icon.name" type="button" class="tile" :title="icon.name"
            @click="detailQuery = icon.name">
            <img v-if="icon.svg" :src="imageUrl(icon.svg)" :alt="icon.name" />
            <span v-else>暂不可预览</span>
            <code>{{ icon.name }}</code>
          </button>
        </div>
      </template>
    </template>
    <div v-if="(detail ? detailPages : pages) > 1" class="pager">
      <button type="button" class="btn btn-sm" :disabled="(detail ? detailPage : page) <= 1" @click="turnPage(-1)">上一页</button>
      <span>{{ detail ? detailPage : page }} / {{ detail ? detailPages : pages }}</span>
      <button type="button" class="btn btn-sm" :disabled="(detail ? detailPage : page) >= (detail ? detailPages : pages)" @click="turnPage(1)">下一页</button>
    </div>
  </div>
</template>

<style scoped>
.catalog { container-type: inline-size; display: grid; grid-template-columns: minmax(0,1fr); gap: 14px; color: var(--ink); }
.toolbar, .summary, .pager, .heading, .foot, .strip, .modes { display: flex; align-items: center; }
.toolbar, .summary, .foot { flex-wrap: wrap; gap: 10px; }
.toolbar .input { flex: 1 1 210px; min-width: 0; }
.modes .btn + .btn { margin-left: -1px; }
.modes [aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); border-color: var(--accent); z-index: 1; }
.summary, .meta, .notice, .pager { color: var(--ink-2); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.summary strong { color: var(--ink); font-size: 13px; }
.notice { text-align: center; padding: 28px; background: var(--bg-subtle); }
.cards { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,270px),1fr)); gap: 12px; }
.library { min-width: 0; display: flex; flex-direction: column; border: 1px solid var(--line); background: var(--bg); transition: border-color .15s; }
.library:hover, .library:focus-within { border-color: var(--accent); }
.open { padding: 16px 16px 0; flex: 1; display: flex; flex-direction: column; text-align: left; gap: 5px; }
.open, .link, .tile { font-family: inherit; background: transparent; color: inherit; border: 0; cursor: pointer; }
.heading, .foot { justify-content: space-between; gap: 8px; }
.heading { width: 100%; font-size: 15px; overflow-wrap: anywhere; }
.badge { font-size: 11px; padding: 3px 6px; white-space: nowrap; background: var(--accent-soft); color: var(--accent); }
.meta { padding-bottom: 7px; }
.strip, .tile { background: #f6f7fa; color: #323947; }
.strip { width: 100%; min-height: 72px; justify-content: space-evenly; font-size: 12px; margin-top: auto; }
.strip img, .tile img { width: 30px; height: 30px; object-fit: contain; }
.foot { padding: 12px 16px; }
.link { padding: 4px 0; color: var(--accent); font-size: 13px; }
.link:hover { text-decoration: underline; }
.choose { margin-left: auto; }
.icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%,110px),1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); }
.tile { display: grid; grid-template-columns: minmax(0,1fr); place-items: center; gap: 12px; min-height: 98px; font-size: 11px; padding: 12px 6px; }
.tile:hover { background: #fff; box-shadow: inset 0 0 0 1px var(--accent); }
.tile code { width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pager { gap: 14px; justify-content: center; font-variant-numeric: tabular-nums; }
@container (max-width: 330px) {
  .open { padding: 10px 8px 0; }
  .foot { padding: 10px 8px; }
  .modes { flex-wrap: wrap; }
  .modes .btn, .pager .btn { padding-inline: 7px; font-size: 12px; }
  .pager { gap: 6px; flex-wrap: wrap; }
  .strip img { width: min(22%, 26px); height: 26px; }
  .heading { flex-wrap: wrap; }
  .choose { margin-left: 0; }
}
</style>
