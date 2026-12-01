<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onActivated, inject, type Ref } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { getJson, postJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'

interface BlockItem {
  title: string
  content: string[]
}
interface CatItem {
  id: string | number
  name: string
  slug: string
}

const router = useRouter()
const route = useRoute()

const categories = shallowRef<CatItem[]>([])
const blocks = shallowRef<BlockItem[]>([])
const activeTab = ref('')
const loading = ref(false)
const infoLoading = ref(false)
const infoError = ref('')
const pageError = ref('')
const fetching = ref<Record<number, boolean>>({})
const list = shallowRef<Comic[]>([])
const total = ref(0)

const currentPageComics = pageComicsRef('category')
const applyHarmony = inject<(() => void) | undefined>('applyHarmony', undefined)
watch(list, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => { currentPageComics.value = list.value })
const pages = ref(0)
const currentPage = ref(1)
const sortFilter = ref('mr')
const timeFilter = ref('a')
const subSlugFilter = ref('')

const cachedList = shallowRef<Comic[]>([])
const cachedTotal = ref(0)
const cachedPages = ref(0)
const cachedTab = ref('')
const cachedSubSlug = ref('')
const cachedSort = ref('mr')
const cachedTime = ref('a')
const cachedPageNum = ref(1)
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

const coverLoaded = reactive<Record<number, boolean>>({})

const tabOptions = computed(() => [
  { label: '全部', value: '' },
  ...categories.value.map(c => ({ label: c.name, value: c.slug || String(c.id) })),
  { label: '标签索引', value: '_blocks' },
])

const subCatOptions = computed(() => [
  { label: '全部', value: '' },
  ...subCatSlugs.value,
])

const subCatSlugs = computed(() => {
  if (activeTab.value === '_blocks') return []
  const cat = categories.value.find(c => c.slug === activeTab.value || String(c.id) === activeTab.value)
  return (cat as any)?.sub_categories?.map((s: any) => ({ label: s.name, value: s.slug })) || []
})

function cardToneClass(index: number) { return `tone-${(index % 4) + 1}` }
function coverReady(id: number, cover?: string) { return cover && coverLoaded[id] }
function onCoverLoad(id: number) { coverLoaded[id] = true }
function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.src = ''
  coverLoaded[id] = true
}

const timeOptions = [
  { label: '全部', value: 'a' },
  { label: '今天', value: 't' },
  { label: '本周', value: 'w' },
  { label: '本月', value: 'm' },
]

const sortOptions = [
  { label: '\u{1F4F1} 最新', value: 'mr' },
  { label: '\u{1F4F1} 最多爱心', value: 'tf' },
  { label: '\u{1F4F1} 总排行', value: 'mv' },
  { label: '\u{1F4F1} 月排行', value: 'mv_m' },
  { label: '\u{1F4F1} 周排行', value: 'mv_w' },
  { label: '\u2500\u2500\u2500', value: '__sep__', disabled: true },
  // { label: '\u{1F310} 最新', value: 'mr' },
  // { label: '\u{1F310} 最多观看', value: 'mv' },
  { label: '\u{1F310} 最多图片', value: 'mp' },
  { label: '\u{1F310} 总排行', value: 'tr' },
  { label: '\u{1F310} 最多评论', value: 'md' },
]
const sortChips = sortOptions.filter((s) => !s.disabled)
function sortChipLabel(s: { label: string; value: string }) {
  const base = String(s.label || '').replace(/[\u{1F4F1}\u{1F310}]/gu, '').trim()
  if (s.value === 'tr') return '网页总榜'
  return base
}

let _syncCount = 0

watch(() => route.query, (q) => {
  if (route.name !== 'category' || _syncCount > 0) return
  const tab = String(q.category || '')
  if (!tab) return
  activeTab.value = tab
  currentPage.value = Math.max(1, parseInt(String(q.page || '1'), 10) || 1)
  subSlugFilter.value = String(q.sub || '')
  sortFilter.value = String(q.sort || 'mr')
  timeFilter.value = String(q.time || 'a')
  if (tab !== '_blocks' && !cachedList.value.length) loadCategory()
}, { immediate: true })

onBeforeRouteLeave((_to, _from, next) => {
  if (list.value.length) {
    cachedList.value = [...list.value]
    cachedTotal.value = total.value
    cachedPages.value = pages.value
    cachedTab.value = activeTab.value
    cachedSubSlug.value = subSlugFilter.value
    cachedSort.value = sortFilter.value
    cachedTime.value = timeFilter.value
    cachedPageNum.value = currentPage.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

let _firstActivation = true

onActivated(() => {
  if (_firstActivation) {
    _firstActivation = false
    if (!categories.value.length) loadInfo()
    return
  }
  const q = route.query
  if (q.category) {
    const tab = String(q.category || '')
    activeTab.value = tab
    currentPage.value = Math.max(1, parseInt(String(q.page || '1'), 10) || 1)
    subSlugFilter.value = String(q.sub || '')
    sortFilter.value = String(q.sort || 'mr')
    timeFilter.value = String(q.time || 'a')
    syncUrl()
    if (tab !== '_blocks') loadCategory()
  } else if (cachedList.value.length > 0) {
    list.value = cachedList.value
    total.value = cachedTotal.value
    pages.value = cachedPages.value
    activeTab.value = cachedTab.value
    subSlugFilter.value = cachedSubSlug.value
    sortFilter.value = cachedSort.value
    timeFilter.value = cachedTime.value
    currentPage.value = cachedPageNum.value
    syncUrl()
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  } else {
    if (!categories.value.length) loadInfo()
  }
})

async function loadInfo() {
  infoLoading.value = true
  infoError.value = ''
  try {
    const j = await getJson('/category/info')
    if (!j.ok) throw new Error(j.msg || j.message || '获取分类失败')
    categories.value = j.categories || []
    blocks.value = j.blocks || []
    if (!activeTab.value) {
      activeTab.value = ''
      syncUrl()
    }
    // 默认落在全部分类列表，「标签索引」改为按需入口
    if (activeTab.value !== '_blocks') {
      loadCategory()
    }
  } catch (e: any) {
    infoError.value = e.message || '获取分类信息失败'
  } finally {
    infoLoading.value = false
    await nextTick()
    applyHarmony?.()
  }
}

function syncUrl() {
  _syncCount++
  const q: Record<string, string> = { category: activeTab.value }
  if (activeTab.value !== '_blocks') {
    q.page = String(currentPage.value)
    q.sort = sortFilter.value
    q.time = timeFilter.value
    if (subSlugFilter.value) q.sub = subSlugFilter.value
  }
  router.replace({ name: 'category', query: q }).catch(() => {}).finally(() => { _syncCount-- })
}

function onTabClick(val: string) {
  if (val === activeTab.value) return
  activeTab.value = val
  cachedList.value = []
  currentPage.value = 1
  syncUrl()
  if (val !== '_blocks') loadCategory()
}

function onTagClick(tag: string) {
  tag = tag.trim()
  if (!tag) return
  router.push({ name: 'search', query: { keyword: tag } })
}

async function loadCategory(p?: number) {  const tab = activeTab.value
  if (tab === '_blocks') return
  const cat = categories.value.find(c => c.slug === tab || String(c.id) === tab)
  const pg = p ?? currentPage.value
  currentPage.value = pg
  loading.value = true
  pageError.value = ''
  list.value = []
  coverLoaded.value = {}
  syncUrl()
  try {
    const params = new URLSearchParams({ page: String(pg), slug: cat?.slug || '', sort: sortFilter.value, time: timeFilter.value })
    if (subSlugFilter.value) params.set('sub', subSlugFilter.value)
    const j = await getJson(`/category/filter?${params}`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    list.value = j.list || []
    total.value = j.total || 0
    pages.value = j.pages || 1
    mainScrollRef.value?.scrollTo({ top: 0 })
  } catch (e: any) {
    pageError.value = e.message || '获取分类内容失败'
  } finally {
    loading.value = false
    await nextTick()
    applyHarmony?.()
  }
}

function onSortChange(val?: string) {
  if (typeof val === 'string' && val) sortFilter.value = val
  cachedList.value = []
  currentPage.value = 1
  loadCategory()
}
function onTimeChange() { cachedList.value = []; currentPage.value = 1; loadCategory() }
function onSubChange(val: string) {
  subSlugFilter.value = val || ''
  cachedList.value = []
  currentPage.value = 1
  loadCategory()
}


</script>

<template>
  <div class="jmz-page jmz-cat-page">
    <div v-if="infoLoading && !categories.length" class="jmz-cat-init-loading">
      <n-spin size="medium" />
    </div>
    <div v-else-if="infoError" class="jmz-cat-info-error">
      <RegionError :message="infoError" :loading="infoLoading" @retry="loadInfo" />
    </div>
    <template v-else>
    <div class="jmz-cat-header">
      <section class="jmz-panel jmz-panel--pad jmz-cat-bar" :class="{ 'jmz-cat-bar--loading': loading }">
        <div class="jmz-cat-tabs">
          <button
            v-for="t in tabOptions"
            :key="t.value || 'all'"
            class="jmz-cat-tab xxx-text"
            :class="{ 'jmz-cat-tab--active': t.value === activeTab }"
            :disabled="loading"
            @click="onTabClick(t.value)"
          >{{ t.label }}</button>
        </div>
      </section>
      <section v-if="activeTab !== '_blocks'" class="jmz-panel jmz-panel--pad jmz-cat-filter-bar">
        <div class="jmz-cat-filter-row">
          <n-select v-if="subCatSlugs.length > 0" v-model:value="subSlugFilter" :options="subCatOptions" class="jmz-cat-filter-select jmz-cat-filter-select--sub" @update:value="onSubChange" clearable />
          <n-select v-model:value="timeFilter" :options="timeOptions" class="jmz-cat-filter-select jmz-cat-filter-select--time" @update:value="onTimeChange" />
          <div class="jmz-cat-sort-chips">
            <button
              v-for="s in sortChips"
              :key="s.value"
              type="button"
              class="jmz-cat-sort-chip"
              :class="{ 'is-active': sortFilter === s.value }"
              :disabled="loading"
              @click="onSortChange(s.value)"
            >{{ sortChipLabel(s) }}</button>
          </div>
        </div>
      </section>
    </div>

    <div class="jmz-cat-main" ref="mainScrollRef">
      <section v-if="activeTab === '_blocks'" class="jmz-panel jmz-panel--pad jmz-cat-blocks">
        <div v-for="b in blocks" :key="b.title" class="jmz-cat-block">
          <h3 class="jmz-cat-block-title xxx-text">{{ b.title }}</h3>
          <div class="jmz-cat-block-tags">
            <span
              v-for="tag in b.content"
              :key="tag"
              class="jmz-chip jmz-chip--click xxx-text"
              role="button"
              tabindex="0"
              @click="onTagClick(tag)"
              @keyup.enter="onTagClick(tag)"
            >{{ tag }}</span>
          </div>
        </div>
      </section>

      <template v-if="activeTab !== '_blocks'">
        <div class="jmz-cat-cards">
          <RegionError v-if="pageError" :message="pageError" :loading="loading" @retry="loadCategory()" />
          <n-empty v-else-if="!loading && !list.length" description="暂无内容" />
          <div v-else class="jmz-card-grid-wrap">
            <div v-if="loading" class="jmz-card-grid jmz-skel-grid" aria-hidden="true">
              <div v-for="i in 10" :key="'sk' + i" :class="['jmz-card', 'jmz-skel-card', cardToneClass(i - 1)]">
                <div class="jmz-skel-cover" />
                <div class="jmz-skel-lines" />
              </div>
            </div>
            <div v-else class="jmz-card-grid">
              <ComicCard
                v-for="(c, i) in list"
                :key="c.id"
                :comic="c"
                :tone-class="cardToneClass(i)"
                :fetching="!!fetching[c.id]"
                :cover-ready="coverReady(c.id, c.cover)"
                :meta-open="metaOpen"
                :filter-by-author="filterByAuthor"
                :on-cover-load="() => onCoverLoad(c.id)"
                :on-cover-err="(ev) => onCoverErr(ev, c.id)"
              >
              </ComicCard>
            </div>
          </div>
        </div>
      </template>
    </div>

    <div v-if="!pageError && activeTab !== '_blocks'" class="jmz-pager-footer">
      <div class="jmz-pager-pagination">
        <n-pagination
          v-model:page="currentPage"
          :page-count="pages"
          :show-size-picker="false"
          :disabled="loading"
          @update:page="loadCategory"
        />
      </div>
    </div>
    </template>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<style scoped>
.jmz-cat-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-cat-init-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 80px 0;
  color: var(--jmz-text-3);
  font-size: 14px;
}

.jmz-cat-header {
  flex-shrink: 0;
  margin: 12px;
}
.jmz-cat-bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
}
.jmz-cat-refresh {
  margin-left: auto;
}

.jmz-cat-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
}


.jmz-cat-tabs {
  display: flex;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  background: var(--jmz-panel);
  border-radius: 6px;
  padding: 4px;
  border: 1px solid var(--jmz-border);
  box-sizing: border-box;
}
.jmz-cat-tabs::-webkit-scrollbar { display: none; }
.jmz-cat-bar--loading {
  opacity: 0.65;
  pointer-events: none;
}
.jmz-cat-bar-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: var(--jmz-border);
  overflow: hidden;
}
.jmz-cat-bar-fill {
  height: 100%;
  width: 25%;
  background: #4f7cff;
  animation: jmz-cat-bar-slide 1s linear infinite;
}
@keyframes jmz-cat-bar-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(400%); }
}
.jmz-cat-bar-indicator {
  margin-top: 10px;
  font-size: 12px;
  color: #7d9bff;
  font-weight: 600;
}
.jmz-cat-tab:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.jmz-cat-tab {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--jmz-text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s;
}
.jmz-cat-tab:hover {
  color: var(--jmz-text);
  background: rgba(255, 255, 255, 0.04);
}
.jmz-cat-tab--active {
  background: rgba(79, 124, 255, 0.08);
  border-color: #4f7cff;
  color: #7d9bff;
  font-weight: 600;
}

/* blocks */
.jmz-cat-blocks {
  margin-bottom: 12px;
}

.jmz-cat-block {
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
  padding: 14px 12px;
  margin-bottom: 12px;
}
.jmz-cat-block:last-child {
  margin-bottom: 0;
}

.jmz-cat-block-title {
  font-size: 14px;
  font-weight: 700;
  color: #c9ccd3;
  margin: 0 0 10px 0;
  letter-spacing: 0.03em;
}

.jmz-cat-block-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.jmz-cat-block-tags .jmz-chip {
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 3px;
  background: transparent;
  border-color: var(--jmz-border);
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.jmz-cat-block-tags .jmz-chip--click:hover {
  background: rgba(79, 124, 255, 0.08);
  border-color: #4f7cff;
  color: #7d9bff;
}

/* filter bar */
.jmz-cat-filter-bar {
  margin-top: 12px;
}

.jmz-cat-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}

.jmz-cat-filter-select--sub { width: 150px; }
.jmz-cat-filter-select--time { width: 104px; }
.jmz-cat-sort-chips {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  min-width: 0;
}
.jmz-cat-sort-chip {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--jmz-border);
  border-radius: 5px;
  background: transparent;
  color: var(--jmz-text-2);
  font: inherit;
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}
.jmz-cat-sort-chip:hover {
  border-color: var(--jmz-border-hi);
  color: var(--jmz-text);
}
.jmz-cat-sort-chip.is-active {
  border-color: var(--jmz-accent);
  background: rgba(79, 124, 255, 0.13);
  color: var(--jmz-accent-soft);
}
.jmz-cat-sort-chip:disabled { opacity: 0.5; cursor: not-allowed; }
.jmz-cat-filter-cond {
  margin-left: auto;
  padding-left: 8px;
  font-size: 10.5px;
  color: var(--jmz-text-3);
  white-space: nowrap;
}

.jmz-cat-sub-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

/* main */
/* shared card grid styles (same as other pages) */
.jmz-card-grid-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 200px;
}
.jmz-skel-grid {
  gap: 14px;
  width: 100%;
  box-sizing: border-box;
}
.jmz-skel-card {
  cursor: default;
  pointer-events: none;
}
.jmz-skel-cover {
  aspect-ratio: 3 / 4;
  background: linear-gradient(90deg, #1c2029 0%, #272d3a 50%, #1c2029 100%);
  background-size: 200% 100%;
  animation: jmz-shimmer 1.1s ease-in-out infinite;
  border-radius: 8px 8px 0 0;
}
.jmz-skel-lines {
  height: 72px;
  margin: 12px 14px 14px;
  border-radius: 8px;
  background: var(--jmz-panel-2);
}
@keyframes jmz-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}

.jmz-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 14px;
}

.jmz-card--fetching {
  opacity: 0.6;
  pointer-events: none;
}

/* .jmz-card 统一由 app.css / App.vue 全局样式提供（去彩色竖条、圆角 10） */
.jmz-card-cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--jmz-panel-2);
}

.jmz-cover-spinner {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.jmz-card-ribbon {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  padding: 3px 9px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.4;
  background: #4f7cff;
  color: #fff;
  pointer-events: none;
}
.jmz-card-ribbon--new {
  background: #2a2c32;
  color: #b0b0c0;
}
.jmz-card-ribbon--read {
  left: auto;
  right: 8px;
  border-radius: 3px;
  background: #30c48d;
}

.jmz-card-fetching-mask {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(14, 15, 17, 0.7);
}

.jmz-card-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  transition: opacity 0.25s;
}
.jmz-card-cover--show {
  opacity: 1;
}

.jmz-card-body {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}

.jmz-card-num {
  font-size: 11px;
  font-weight: 700;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}

.jmz-card-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--jmz-text);
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.3;
}

.jmz-card-author {
  font-size: 13px;
  color: var(--jmz-text-2);
  font-weight: 600;
  min-height: 1.35em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmz-card-author--muted {
  color: var(--jmz-text-3);
}
.jmz-author-link { color: inherit; }
.jmz-author-sep { color: inherit; text-decoration: none; white-space: pre; }

.jmz-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.jmz-card-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--jmz-text-3);
  align-items: center;
}

.jmz-card-pages {
  font-variant-numeric: tabular-nums;
}
</style>
