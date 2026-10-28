<script setup lang="ts">
import {
  reactive, ref, shallowRef, computed, watch, onMounted, onBeforeUnmount,
  onActivated, nextTick, inject, type Ref
} from 'vue';
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router';
import { storeToRefs } from 'pinia';
import { useMessage } from 'naive-ui';
import { SearchOutline, ArrowUpOutline, ArrowDownOutline } from '@vicons/ionicons5';

import CatalogCard from '@/components/CatalogCard.vue';
import MetaPageDialog from '@/components/MetaPageDialog.vue';
import { buildQuery, getJson, postJson } from '@/api';

import { useJmLiveStore } from '@/stores/jmLive';
import { useBanStore } from '@/stores/ban';
import { useStarStore } from '@/stores/star';
import type { Comic } from '@/types';

const route = useRoute();
const router = useRouter();
const message = useMessage();

const live = useJmLiveStore();
const { syncLocalToDb, syncDbToLocal } = storeToRefs(live);
const banStore = useBanStore();
const starStore = useStarStore();

const tagsOptions = ref<string[]>([]);
const tagsLoading = ref(false);
let tagsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const worksOptions = ref<string[]>([]);
const worksLoading = ref(false);
let worksDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const actorsOptions = ref<string[]>([]);
const actorsLoading = ref(false);
let actorsDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const loading = ref(false);
const list = shallowRef<Comic[]>([]);
const total = ref(0);
const coverLoaded = reactive<Record<number, boolean>>({});

const currentPageComics = inject<Ref<Comic[]>>('currentPageComics', ref<Comic[]>([]));

const scrollTop = ref(0);
const mainScrollRef = ref<HTMLElement | null>(null);

const cachedList = shallowRef<Comic[]>([]);
const cachedTotal = ref(0);

const metaDialogNum = ref(0);
const metaDialogShow = ref(false);
const metaOpen = (id: number): void => {
  metaDialogNum.value = id;
  metaDialogShow.value = true;
};

const scope = ref<string>('title');
const keyword = ref('');
const showFetch = ref(false);
const keywordPlaceholder = computed(() => {
  if (scope.value === 'author') return '搜索作者，回车即可';
  if (scope.value === 'number') return '输入 JM 编码，回车即可';
  return '搜索标题，回车即可';
});
const orderTitle = computed(() =>
  filters.order === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'
);

const filters = reactive({
  title: '',
  author: '',
  number: '',
  tags: [] as string[],
  works: [] as string[],
  actors: [] as string[],
  kind: '',
  available: false,
  banned: false,
  starred: false,
  sort: 'update_time',
  order: 'desc',
  page: 1,
  pageSize: 10,
});

/* ===== 从 URL 读 ===== */
function readFiltersFromRoute(): void {
  const q = route.query;
  filters.title = String(q.title || '');
  filters.author = String(q.author || '');
  filters.number = String(q.number || '');
  filters.tags = q.tags ? String(q.tags).split(',').filter(Boolean) : [];
  filters.works = q.works ? String(q.works).split(',').filter(Boolean) : [];
  filters.actors = q.actors ? String(q.actors).split(',').filter(Boolean) : [];
  filters.kind = String(q.kind || '');
  filters.available = q.available === 'true';
  filters.banned = q.banned === 'true';
  filters.starred = q.starred === 'true';
  filters.sort = String(q.sort || 'update_time');
  filters.order = String(q.order || 'desc');
  filters.page = Math.max(1, Number(q.page) || 1);
  filters.pageSize = Number(q.pageSize) || 10;
  if (filters.number) {
    scope.value = 'number';
    keyword.value = filters.number;
  } else if (filters.author) {
    scope.value = 'author';
    keyword.value = filters.author;
  } else {
    scope.value = 'title';
    keyword.value = filters.title || '';
  }
}

/* ✅ 只有非默认值才进 URL */
function filtersToQuery(): Record<string, string> {
  const q: Record<string, string> = {};

  if (filters.title) q.title = filters.title;
  if (filters.author) q.author = filters.author;
  if (filters.number) q.number = filters.number;
  if (filters.tags.length) q.tags = filters.tags.join(',');
  if (filters.works.length) q.works = filters.works.join(',');
  if (filters.actors.length) q.actors = filters.actors.join(',');
  if (filters.kind) q.kind = filters.kind;
  if (filters.available) q.available = 'true';
  if (filters.banned) q.banned = 'true';
  if (filters.starred) q.starred = 'true';
  if (filters.sort !== 'update_time') q.sort = filters.sort;
  if (filters.order !== 'desc') q.order = filters.order;
  if (filters.page > 1) q.page = String(filters.page);
  if (filters.pageSize !== 10) q.pageSize = String(filters.pageSize);

  return q;
}

/* ✅ 分页参数永远包含所有字段 */
const requestParams = computed(() => ({
  page: filters.page,
  pageSize: filters.pageSize,
  sort: filters.sort,
  order: filters.order,
  title: filters.title || undefined,
  author: filters.author || undefined,
  number: filters.number || undefined,
  tags: filters.tags.length ? filters.tags.join(',') : undefined,
  works: filters.works.length ? filters.works.join(',') : undefined,
  actors: filters.actors.length ? filters.actors.join(',') : undefined,
  kind: filters.kind || undefined,
  available: filters.available ? 'true' : undefined,
  banned: filters.banned ? 'true' : undefined,
  starred: filters.starred ? 'true' : undefined,
}));

/* ===== 加载 ===== */
async function loadList(): Promise<void> {
  loading.value = true;
  for (const k of Object.keys(coverLoaded)) {
    coverLoaded[Number(k)] = false;
  }

  try {
    const j = await getJson(`/comics${buildQuery(requestParams.value)}`);
    if (!j.ok) throw new Error(j.msg || j.message || '加载失败');

    list.value = j.list || [];
    total.value = j.total ?? 0;
    currentPageComics.value = j.list || [];
    if (list.value.length) {
      banStore.checkBans(list.value.map((c) => c.id));
      starStore.checkStars(list.value.map((c) => c.id));
    }
  } catch (e: any) {
    message.error(String(e?.message || e));
  } finally {
    loading.value = false;
  }
}

/* ✅ 分页 / 搜索统一出口 */
function resetPage(): void {
  filters.page = 1;
  router.replace({ name: 'catalog', query: filtersToQuery() });
}

/* ===== 主搜索框 / 排序 / 重置 ===== */
function scopeKey(): 'title' | 'author' | 'number' {
  if (scope.value === 'author') return 'author';
  if (scope.value === 'number') return 'number';
  return 'title';
}

function onScopeChange(v: string): void {
  scope.value = v;
  keyword.value = String(filters[scopeKey()] || '');
}

function runKeywordSearch(): void {
  const kw = keyword.value.trim();
  filters.title = '';
  filters.author = '';
  filters.number = '';
  if (kw) filters[scopeKey()] = kw;
  resetPage();
}

function onKeywordClear(): void {
  keyword.value = '';
  filters.title = '';
  filters.author = '';
  filters.number = '';
  resetPage();
}

function toggleOrder(): void {
  filters.order = filters.order === 'asc' ? 'desc' : 'asc';
  resetPage();
}

function resetFilters(): void {
  filters.title = '';
  filters.author = '';
  filters.number = '';
  filters.tags = [];
  filters.works = [];
  filters.actors = [];
  filters.kind = '';
  filters.available = false;
  filters.banned = false;
  filters.starred = false;
  keyword.value = '';
  scope.value = 'title';
  resetPage();
}

/* ===== 条件标签（方案 B） ===== */
type ChipKind = 'blue' | 'flag' | 'mute';
interface FilterChip {
  key: string;
  label: string;
  kind: ChipKind;
  remove: () => void;
}

const addMenuShow = ref(false);

const sortLabel = computed(
    () => sortOptions.find((o) => o.value === filters.sort)?.label || String(filters.sort)
);

function clearKeywordField(field: 'title' | 'author' | 'number'): void {
  filters[field] = '';
  if (scope.value === field) keyword.value = '';
  resetPage();
}

const activeChips = computed<FilterChip[]>(() => {
  const chips: FilterChip[] = [];
  if (filters.available) {
    chips.push({ key: 'available', label: '可读', kind: 'flag', remove: () => { filters.available = false; resetPage(); } });
  }
  if (filters.banned) {
    chips.push({ key: 'banned', label: '黑名单', kind: 'flag', remove: () => { filters.banned = false; resetPage(); } });
  }
  if (filters.starred) {
    chips.push({ key: 'starred', label: '特别关注', kind: 'flag', remove: () => { filters.starred = false; resetPage(); } });
  }
  if (filters.kind) {
    chips.push({
      key: 'kind',
      label: filters.kind === 'series' ? '类型：多集' : '类型：单集',
      kind: 'mute',
      remove: () => { filters.kind = ''; resetPage(); },
    });
  }
  filters.tags.forEach((t) => chips.push({
    key: `tag:${t}`,
    label: `标签：${t}`,
    kind: 'blue',
    remove: () => { filters.tags = filters.tags.filter((x) => x !== t); resetPage(); },
  }));
  filters.works.forEach((w) => chips.push({
    key: `work:${w}`,
    label: `作品：${w}`,
    kind: 'blue',
    remove: () => { filters.works = filters.works.filter((x) => x !== w); resetPage(); },
  }));
  filters.actors.forEach((a) => chips.push({
    key: `actor:${a}`,
    label: `人物：${a}`,
    kind: 'blue',
    remove: () => { filters.actors = filters.actors.filter((x) => x !== a); resetPage(); },
  }));
  if (filters.title) {
    chips.push({ key: 'title', label: `标题：${filters.title}`, kind: 'blue', remove: () => clearKeywordField('title') });
  }
  if (filters.author) {
    chips.push({ key: 'author', label: `作者：${filters.author}`, kind: 'blue', remove: () => clearKeywordField('author') });
  }
  if (filters.number) {
    chips.push({ key: 'number', label: `编码：${filters.number}`, kind: 'blue', remove: () => clearKeywordField('number') });
  }
  return chips;
});

const addOptions = computed(() => {
  const opts: Array<{ key: string; label: string; icon: string }> = [];
  if (!filters.available) opts.push({ key: 'available', label: '可读', icon: '👁' });
  if (!filters.banned) opts.push({ key: 'banned', label: '黑名单', icon: '🚫' });
  if (!filters.starred) opts.push({ key: 'starred', label: '特别关注', icon: '⭐' });
  opts.push({ key: 'tag', label: '标签', icon: '🏷' });
  opts.push({ key: 'work', label: '作品', icon: '📚' });
  opts.push({ key: 'actor', label: '登场人物', icon: '👤' });
  if (!filters.kind) {
    opts.push({ key: 'kindSingle', label: '类型：单集', icon: '🗂' });
    opts.push({ key: 'kindSeries', label: '类型：多集', icon: '🗂' });
  }
  if (!filters.author) opts.push({ key: 'author', label: '作者', icon: '✍' });
  if (!filters.number) opts.push({ key: 'number', label: '编码', icon: '🔢' });
  return opts;
});

type AddMode = '' | 'tag' | 'work' | 'actor' | 'author' | 'number';
const addMode = ref<AddMode>('');
const pickValues = ref<string[]>([]);
const pickText = ref('');

const addTitle = computed(() => {
  switch (addMode.value) {
    case 'tag': return '添加标签筛选';
    case 'work': return '添加作品筛选';
    case 'actor': return '添加登场人物筛选';
    case 'author': return '添加作者筛选';
    case 'number': return '添加编码筛选';
    default: return '';
  }
});

const canConfirmAdd = computed(() => {
  if (addMode.value === 'tag' || addMode.value === 'work' || addMode.value === 'actor') {
    return pickValues.value.length > 0;
  }
  return pickText.value.trim().length > 0;
});

function onAddCondition(key: string): void {
  addMenuShow.value = false;
  if (key === 'available') { filters.available = true; resetPage(); return; }
  if (key === 'banned') { filters.banned = true; resetPage(); return; }
  if (key === 'starred') { filters.starred = true; resetPage(); return; }
  if (key === 'kindSingle') { filters.kind = 'single'; resetPage(); return; }
  if (key === 'kindSeries') { filters.kind = 'series'; resetPage(); return; }
  if (key === 'tag') { addMode.value = 'tag'; pickValues.value = [...filters.tags]; return; }
  if (key === 'work') { addMode.value = 'work'; pickValues.value = [...filters.works]; return; }
  if (key === 'actor') { addMode.value = 'actor'; pickValues.value = [...filters.actors]; return; }
  if (key === 'author') { addMode.value = 'author'; pickText.value = filters.author; return; }
  if (key === 'number') { addMode.value = 'number'; pickText.value = filters.number; }
}

function closeAdd(): void {
  addMode.value = '';
  pickValues.value = [];
  pickText.value = '';
}

function confirmAdd(): void {
  const mode = addMode.value;
  if (mode === 'tag') filters.tags = [...new Set(pickValues.value)];
  else if (mode === 'work') filters.works = [...new Set(pickValues.value)];
  else if (mode === 'actor') filters.actors = [...new Set(pickValues.value)];
  else if (mode === 'author') filters.author = pickText.value.trim();
  else if (mode === 'number') filters.number = pickText.value.trim();
  closeAdd();
  resetPage();
}

/* ✅ 分页变化（修好分页点击） */
function onPageChange(): void {
  router.replace({ name: 'catalog', query: filtersToQuery() });
  mainScrollRef.value?.scrollTo({ top: 0 });
}

onMounted(() => {
  readFiltersFromRoute();
  loadList();
});

watch(() => route.query, () => {
  readFiltersFromRoute();
  loadList();
});

/* ===== keep-alive 支持 ===== */
let _savedFilters: typeof filters | null = null;

onBeforeRouteLeave(() => {
  scrollTop.value = mainScrollRef.value?.scrollTop || 0;
  _savedFilters = JSON.parse(JSON.stringify(filters));
  cachedList.value = [...list.value];
  cachedTotal.value = total.value;
});

let _firstActivation = true;

onActivated(() => {
  if (_firstActivation) { _firstActivation = false; return; }
  if (Object.keys(route.query).length > 0) {
    readFiltersFromRoute();
    loadList();
  } else if (_savedFilters) {
    Object.assign(filters, _savedFilters);
    router.replace({ name: 'catalog', query: filtersToQuery() });
    _savedFilters = null;
    if (cachedList.value.length > 0) {
      list.value = cachedList.value;
      total.value = cachedTotal.value;
    } else {
      loadList();
    }
  }
  nextTick(() => {
    if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value;
  });
});

onBeforeUnmount(() => {
  scrollTop.value = mainScrollRef.value?.scrollTop || 0;
});

/* ===== 其余函数原样保留 ===== */
function onBanToggle(): void { loadList(); }

function searchTags(query: string): void {
  if (tagsDebounceTimer) clearTimeout(tagsDebounceTimer);
  if (!query?.trim()) return;
  tagsDebounceTimer = setTimeout(async () => {
    tagsLoading.value = true;
    try {
      const j = await getJson(`/tags${buildQuery({ query: query.trim() })}`);
      tagsOptions.value = j.tags || [];
    } finally {
      tagsLoading.value = false;
    }
  }, 300);
}

function searchWorks(query: string): void {
  if (worksDebounceTimer) clearTimeout(worksDebounceTimer);
  if (!query?.trim()) return;
  worksDebounceTimer = setTimeout(async () => {
    worksLoading.value = true;
    try {
      const j = await getJson(`/works${buildQuery({ query: query.trim() })}`);
      worksOptions.value = j.works || [];
    } finally {
      worksLoading.value = false;
    }
  }, 300);
}

function searchActors(query: string): void {
  if (actorsDebounceTimer) clearTimeout(actorsDebounceTimer);
  if (!query?.trim()) return;
  actorsDebounceTimer = setTimeout(async () => {
    actorsLoading.value = true;
    try {
      const j = await getJson(`/actors${buildQuery({ query: query.trim() })}`);
      actorsOptions.value = j.actors || [];
    } finally {
      actorsLoading.value = false;
    }
  }, 300);
}


function fmtTime(ts?: string): string {
  if (!ts) return '';
  const d = new Date(Number(ts) * 1000);
  return d.toLocaleString();
}

function filterByTag(t: string, ev?: Event): void {
  ev?.stopPropagation();
  t = t.trim();
  if (!t) return;
  const s = new Set(filters.tags);
  s.add(t);
  filters.tags = [...s];
  resetPage();
}

function filterByAuthor(name: string, ev?: Event): void {
  ev?.stopPropagation();
  const a = name?.trim();
  if (!a) return;
  filters.author = a;
  resetPage();
}

function filterByWork(w: string, ev?: Event): void {
  ev?.stopPropagation();
  w = w.trim();
  if (!w) return;
  const s = new Set(filters.works);
  s.add(w);
  filters.works = [...s];
  resetPage();
}

function tagsLine(c: Comic): string[] {
  return (c.tags || []).slice(0, 5);
}

function tagsMore(c: Comic): number {
  return Math.max(0, (c.tags || []).length - 5);
}

const syncL2dLabel = computed(() =>
    syncLocalToDb.value.busy
        ? `local→库：${syncLocalToDb.value.complete}/${syncLocalToDb.value.total}`
        : 'local→库'
);

const syncD2lLabel = computed(() =>
    syncDbToLocal.value.busy
        ? `库→local：${syncDbToLocal.value.complete}/${syncDbToLocal.value.total}`
        : '库→local'
);

async function syncLocal2Db(): Promise<void> {
  if (syncLocalToDb.value.busy) return;
  await postJson('/sync/local2db');
}

async function syncDb2Local(): Promise<void> {
  if (syncDbToLocal.value.busy) return;
  await postJson('/sync/db2local');
}

const fetchNum = ref('');
const fetchBusy = ref(false);

async function fetchByNumber(): Promise<void> {
  const n = Math.floor(Number(fetchNum.value));
  if (!n || n < 1) { message.warning('请输入有效 JM 编码'); return; }
  fetchBusy.value = true;
  try {
    const j = await postJson(`/comics/${n}/fetch-meta`);
    if (!j.ok) { message.warning(j.msg || j.message || '拉取失败'); return; }
    message.success('已更新');
    fetchNum.value = '';
    filters.number = String(n);
    showFetch.value = false;
    resetPage();
  } finally {
    fetchBusy.value = false;
  }
}

function onCoverLoad(n: number): void { if (n != null) coverLoaded[n] = true; }

function onCoverErr(ev: Event, n: number): void {
  const el = ev?.target as HTMLElement;
  if (el?.style) el.style.opacity = '0.25';
  onCoverLoad(n);
}

function onCoverImg(el: HTMLImageElement | null, n: number, coverUrl?: string): void {
  if (!el || n == null) return;
  if (!String(coverUrl || '').trim()) { onCoverLoad(n); return; }
  if (el.complete && el.naturalWidth > 0) onCoverLoad(n);
}

function coverReady(n: number, coverUrl?: string): boolean {
  return coverLoaded[n] || !String(coverUrl || '').trim();
}

function imgLazy(i: number): 'lazy' | 'eager' {
  return i > 6 ? 'lazy' : 'eager';
}

function coverFetchPriority(i: number): 'high' | 'low' {
  return i < 4 ? 'high' : 'low';
}

function cardToneClass(index: number): string {
  return `tone-${(index % 4) + 1}`;
}

const sortOptions = [
  { label: 'JM 编码', value: 'id' },
  { label: '标题', value: 'name' },
  { label: '浏览', value: 'total_views' },
  { label: '点赞', value: 'likes' },
  { label: '元数据更新时间', value: 'update_time' },
  { label: '元数据录入时间', value: 'create_time' },
];
</script>

<template>
  <div class="jmz-page jmz-catalog">
    <section class="jmz-panel jmz-filter-card">
      <div class="jmz-filter-row">
        <n-input
            v-model:value="keyword"
            class="jmz-filter-search"
            clearable
            :disabled="loading"
            :placeholder="keywordPlaceholder"
            @keyup.enter="runKeywordSearch"
            @clear="onKeywordClear"
        >
          <template #prefix><n-icon :component="SearchOutline" /></template>
        </n-input>
        <div class="jmz-filter-actions">
          <n-radio-group
              :value="scope"
              class="jmz-filter-scope"
              size="small"
              :disabled="loading"
              @update:value="onScopeChange"
          >
            <n-radio-button value="title">标题</n-radio-button>
            <n-radio-button value="author">作者</n-radio-button>
            <n-radio-button value="number">编码</n-radio-button>
          </n-radio-group>
          <n-button type="primary" :loading="loading" :disabled="loading" @click="runKeywordSearch">搜索</n-button>
          <n-button @click="showFetch = true">＋ 快捷拉取</n-button>
        </div>
      </div>

      <div class="jmz-filter-row jmz-cond-row">
        <n-popover
            trigger="click"
            placement="bottom-start"
            :show="addMenuShow"
            @update:show="addMenuShow = $event"
        >
          <template #trigger>
            <button type="button" class="jmz-add-filter" :class="{ 'is-open': addMenuShow }">＋ 添加筛选</button>
          </template>
          <div class="jmz-add-menu">
            <p class="jmz-add-menu-title">选择要添加的筛选条件</p>
            <div v-if="addOptions.length" class="jmz-add-opts">
              <button
                  v-for="o in addOptions"
                  :key="o.key"
                  type="button"
                  class="jmz-add-opt"
                  @click="onAddCondition(o.key)"
              >
                <span class="jmz-add-opt-ico">{{ o.icon }}</span>{{ o.label }}
              </button>
            </div>
            <p v-else class="jmz-add-menu-tip">已添加全部可用条件</p>
          </div>
        </n-popover>

        <div class="jmz-conds">
          <span
              v-for="c in activeChips"
              :key="c.key"
              class="jmz-cond"
              :class="'jmz-cond--' + c.kind"
          >{{ c.label }}<button type="button" class="jmz-cond-x" aria-label="移除" @click="c.remove">×</button></span>
          <span v-if="!activeChips.length" class="jmz-cond-empty">暂无筛选条件</span>
        </div>

        <div class="jmz-cond-sort">
          <n-select
              v-model:value="filters.sort"
              size="small"
              class="jmz-cond-sort-select"
              :options="sortOptions"
              @update:value="resetPage"
          />
          <n-button size="small" class="jmz-sort-dir" :title="orderTitle" @click="toggleOrder">
            <template #icon><n-icon :component="filters.order === 'asc' ? ArrowUpOutline : ArrowDownOutline" /></template>
          </n-button>
        </div>
      </div>
      <div v-if="loading" class="jmz-cat-bar-track"><div class="jmz-cat-bar-fill" /></div>
    </section>

    <div class="jmz-filter-summary">
      <span>共 <b>{{ total }}</b> 条</span>
      <span>· 已用 <b>{{ activeChips.length }}</b> 个条件</span>
      <span>· 排序：{{ sortLabel }} {{ filters.order === 'asc' ? '↑' : '↓' }}</span>
      <n-button text size="tiny" class="jmz-summary-clear" @click="resetFilters">清空全部条件</n-button>
    </div>

    <div class="jmz-catalog-main" ref="mainScrollRef">
      <n-empty v-if="!loading && !list.length" description="暂无数据" />
      <div v-else class="jmz-card-grid-wrap">
        <div v-if="loading" class="jmz-card-grid jmz-skel-grid" aria-hidden="true">
          <div
              v-for="i in filters.pageSize"
              :key="'sk' + i"
              :class="['jmz-card', 'jmz-skel-card', cardToneClass(i - 1)]"
          >
            <div class="jmz-skel-cover" />
            <div class="jmz-skel-lines" />
          </div>
        </div>
        <div v-else class="jmz-card-grid">
          <CatalogCard
              v-for="(c, i) in list"
              :key="c.id"
              :comic="c"
              :fetch-remote="false"
              :tone-class="cardToneClass(i)"
              :cover-ready="coverReady(c.id, c.cover)"
              :img-loading="imgLazy(i)"
              :cover-priority="coverFetchPriority(i)"
              :meta-open="metaOpen"
              :filter-by-author="filterByAuthor"
              :on-cover-img="onCoverImg"
              :on-cover-load="() => onCoverLoad(c.id)"
              :on-cover-err="(ev) => onCoverErr(ev, c.id)"
              :on-ban-toggle="onBanToggle"
          >
            <template #tags>
              <span
                  v-for="t in tagsLine(c)"
                  :key="t"
                  class="jmz-chip jmz-chip--click xxx-text"
                  role="link"
                  tabindex="0"
                  @click.stop="filterByTag(t, $event)"
                  @keyup.enter.stop="filterByTag(t, $event)"
              >{{ t }}</span>
              <span v-if="tagsMore(c)" class="jmz-chip jmz-chip--more">+{{ tagsMore(c) }}</span>
              <span v-if="!tagsLine(c).length && !tagsMore(c)" class="jmz-chip jmz-chip--ghost">无标签</span>
            </template>
            <template #dates>
              <span v-if="c.addtime" class="jmz-date"><b>添加</b> {{ fmtTime(c.addtime) }}</span>
              <span v-if="!c.addtime" class="jmz-date jmz-date--muted">日期未收录</span>
            </template>
          </CatalogCard>
        </div>
      </div>
    </div>
    <div v-if="total > 0" class="jmz-pager-footer">
      <div class="jmz-pager-pagination">
        <n-pagination
            v-model:page="filters.page"
            v-model:page-size="filters.pageSize"
            :page-count="Math.ceil(total / filters.pageSize)"
            :page-sizes="[10, 20, 30, 40, 50]"
            :show-size-picker="true"
            :simple="false"
            :disabled="loading"
            @update:page="onPageChange"
            @update:page-size="onPageChange"
        />
      </div>
      <div v-if="total > 0" class="jmz-pager-info">共 {{ total }} 条</div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" :fetch-remote="false" />

  <n-modal v-model:show="showFetch" preset="card" title="快捷拉取" style="width:420px" :bordered="false">
    <n-input
        v-model:value="fetchNum"
        placeholder="输入 JM 编码，例如 1443459"
        clearable
        :disabled="fetchBusy"
        @keyup.enter="fetchByNumber"
    />
    <template #footer>
      <n-space justify="end">
        <n-button @click="showFetch = false">取消</n-button>
        <n-button type="primary" :loading="fetchBusy" :disabled="!fetchNum.trim()" @click="fetchByNumber">拉取</n-button>
      </n-space>
    </template>
  </n-modal>

  <n-modal
      :show="!!addMode"
      preset="card"
      :title="addTitle"
      style="width:440px"
      :bordered="false"
      @update:show="(v: boolean) => { if (!v) closeAdd() }"
  >
    <n-select
        v-if="addMode === 'tag'"
        v-model:value="pickValues"
        multiple
        filterable
        tag
        clearable
        placeholder="搜索或输入标签"
        :options="tagsOptions.map(t => ({ label: t, value: t }))"
        :loading="tagsLoading"
        @search="searchTags"
    />
    <n-select
        v-else-if="addMode === 'work'"
        v-model:value="pickValues"
        multiple
        filterable
        tag
        clearable
        placeholder="搜索或输入作品"
        :options="worksOptions.map(w => ({ label: w, value: w }))"
        :loading="worksLoading"
        @search="searchWorks"
    />
    <n-select
        v-else-if="addMode === 'actor'"
        v-model:value="pickValues"
        multiple
        filterable
        tag
        clearable
        placeholder="搜索或输入人物"
        :options="actorsOptions.map(a => ({ label: a, value: a }))"
        :loading="actorsLoading"
        @search="searchActors"
    />
    <n-input
        v-else
        v-model:value="pickText"
        clearable
        :placeholder="addMode === 'number' ? '输入 JM 编码' : '输入作者名'"
        @keyup.enter="canConfirmAdd && confirmAdd()"
    />
    <template #footer>
      <n-space justify="end">
        <n-button @click="closeAdd">取消</n-button>
        <n-button type="primary" :disabled="!canConfirmAdd" @click="confirmAdd">添加</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<style scoped>
.jmz-catalog {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmz-filter-card {
  flex-shrink: 0;
  margin: 12px 12px 0;
  padding: 12px 14px;
  background: #1e1e22;
  display: flex;
  flex-direction: column;
  gap: 10px;
  position: relative;
}
.jmz-filter-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.jmz-filter-search { flex: 1; min-width: 200px; }
.jmz-filter-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.jmz-filter-scope { width: 190px; flex-shrink: 0; }
.jmz-filter-scope :deep(.n-radio-group) { display: flex; width: 100%; }
.jmz-filter-scope :deep(.n-radio-button) { flex: 1; }




.jmz-add-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: 15px;
  border: 1px dashed rgba(139, 139, 224, 0.5);
  background: rgba(139, 139, 224, 0.08);
  color: #a5a5ee;
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.jmz-add-filter:hover,
.jmz-add-filter.is-open {
  background: rgba(139, 139, 224, 0.16);
  border-style: solid;
  border-color: #8b8be0;
  color: #c8c8ff;
}
.jmz-conds {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  flex: 1;
  min-width: 120px;
}
.jmz-cond {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 6px 0 12px;
  border-radius: 15px;
  font-size: 12px;
  white-space: nowrap;
  background: rgba(37, 99, 235, 0.16);
  border: 1px solid rgba(59, 130, 246, 0.55);
  color: #93c5fd;
}
.jmz-cond--flag {
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.45);
  color: #6ee7b7;
}
.jmz-cond--mute {
  background: rgba(148, 163, 184, 0.1);
  border-color: rgba(148, 163, 184, 0.35);
  color: #cbd5e1;
}
.jmz-cond-x {
  border: 0;
  background: transparent;
  color: inherit;
  opacity: 0.6;
  font-size: 13px;
  line-height: 1;
  padding: 0 4px;
  cursor: pointer;
}
.jmz-cond-x:hover { opacity: 1; }
.jmz-cond-empty { font-size: 12px; color: #5f5f6d; }
.jmz-cond-sort {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.jmz-cond-sort-select { width: 170px; }
.jmz-add-menu { width: 420px; }
.jmz-add-menu-title {
  margin: 0 0 8px 2px;
  font-size: 11px;
  color: #7a7a8a;
}
.jmz-add-opts {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}
.jmz-add-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: #c4c4d6;
  font-size: 12px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.jmz-add-opt:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: #3a3a44;
}
.jmz-add-opt-ico { width: 18px; text-align: center; }
.jmz-add-menu-tip { margin: 2px; font-size: 11px; color: #6a6a7a; }


.jmz-cat-bar-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 3px;
  background: rgba(46, 46, 53, 0.4);
  border-radius: 2px;
  overflow: hidden;
}
.jmz-cat-bar-fill {
  height: 100%;
  width: 25%;
  background: linear-gradient(90deg, #3b82f6, #60a5fa, #3b82f6);
  background-size: 200% 100%;
  animation: jmz-cat-bar-slide 1s linear infinite;
}
@keyframes jmz-cat-bar-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(400%); }
}
.jmz-sort-dir {
  flex-shrink: 0;
  width: 30px;
}
.jmz-filter-summary {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 16px 0;
  font-size: 12px;
  color: #7a7a8a;
}
.jmz-filter-summary b {
  color: #c4c4d6;
  font-variant-numeric: tabular-nums;
}
.jmz-summary-clear { color: #7a7a8a; }
.jmz-catalog-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 0;
}
.jmz-card-grid-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 200px;
}
.jmz-card-grid,
.jmz-skel-grid {
  display: grid;
  gap: 14px;
  width: 100%;
  box-sizing: border-box;
  grid-template-columns: repeat(5, minmax(0, 1fr));
}
@media (max-width: 1400px) {
  .jmz-card-grid, .jmz-skel-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (max-width: 1000px) {
  .jmz-filter-scope { width: 150px; }
  .jmz-cond-sort-select { width: 140px; }
  .jmz-card-grid, .jmz-skel-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 820px) {
  .jmz-filter-actions { flex-wrap: wrap; }
  .jmz-filter-search { flex-basis: 100%; }
}
.jmz-skel-card {
  cursor: default;
  pointer-events: none;
}
.jmz-skel-cover {
  aspect-ratio: 3 / 4;
  background: linear-gradient(90deg, #2a2a30 0%, #35353d 50%, #2a2a30 100%);
  background-size: 200% 100%;
  animation: jmz-shimmer 1.1s ease-in-out infinite;
}
.jmz-skel-lines {
  height: 72px;
  margin: 12px 14px 14px;
  border-radius: 8px;
  background: #2a2a30;
}
@keyframes jmz-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
.jmz-card {
  width: 100%;
  min-width: 0;
  max-width: none;
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  background: linear-gradient(180deg, #22222a 0%, #1a1a20 100%);
  border: 1px solid #2e2e35;
  border-left: 4px solid #3b82f6;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2), 0 12px 28px rgba(0, 0, 0, 0.3);
  overflow: hidden;
  cursor: pointer;
  outline: none;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}
.jmz-card.tone-1 { border-left-color: #3b82f6; }
.jmz-card.tone-2 { border-left-color: #8b5cf6; }
.jmz-card.tone-3 { border-left-color: #10b981; }
.jmz-card.tone-4 { border-left-color: #f59e0b; }
.jmz-card:hover,
.jmz-card:focus-visible {
  transform: translateY(-3px);
  border-color: #3d3d4a;
  box-shadow: 0 2px 4px rgba(37, 99, 235, 0.15), 0 18px 40px rgba(0, 0, 0, 0.4);
}
.jmz-card-cover-wrap {
  position: relative;
  aspect-ratio: 3 / 4;
  background: linear-gradient(160deg, #2a2a30 0%, #1a1a20 55%, #1c1c3a 100%);
  flex-shrink: 0;
  overflow: hidden;
}
.jmz-cover-spinner {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  background: rgba(16, 16, 20, 0.72);
  color: #6b9fff;
}
.jmz-card-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  position: relative;
  z-index: 2;
  opacity: 0;
  transition: opacity 0.28s ease;
}
.jmz-card-cover--show {
  opacity: 1;
}
.jmz-card-ribbon {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 4;
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.95);
  color: #fff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
  pointer-events: none;
}
.jmz-card-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 9px 11px 11px;
  gap: 4px;
  min-height: 0;
}
.jmz-card-num {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #7a7a8a;
  letter-spacing: 0.02em;
}
.jmz-card-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.35;
  color: #e0e0e6;
  min-height: 2.7em;
  max-height: 2.7em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.jmz-card-author {
  font-size: 13px;
  color: #9b9bb4;
  font-weight: 600;
  min-height: 1.35em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmz-card-author--muted {
  color: #6a6a7a;
  font-weight: 500;
}
.jmz-author-link { color: inherit; }
.jmz-author-sep { color: inherit; text-decoration: none; white-space: pre; }
.jmz-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 24px;
  align-content: flex-start;
}
.jmz-card-dates {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: #7a7a8a;
  min-height: 2.2em;
}
.jmz-date b {
  color: #9b9bb4;
  font-weight: 700;
}
.jmz-date--muted {
  color: #6a6a7a;
}
.jmz-card-foot {
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid #2e2e35;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #7a7a8a;
}
.jmz-card-kind {
  font-weight: 700;
  color: #9b9bb4;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-card-pages {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: #6a6a7a;
}
</style>