<script setup lang="ts">
import { ref, shallowRef, reactive, nextTick, onActivated, watch, computed } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { SearchOutline } from '@vicons/ionicons5'
import { buildQuery, getJson, postJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'

const router = useRouter()
const route = useRoute()

const keyword = ref('')
const sort = ref('mr')
const loading = ref(false)
const searchError = ref('')
const fetching = ref<Record<number, boolean>>({})
const list = shallowRef<Comic[]>([])
const total = ref(0)

const currentPageComics = pageComicsRef('search')
watch(list, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => {
  currentPageComics.value = list.value
  if (!hotTags.value.length && !loadingHotTags.value) loadHotTags()
  if (!randomRecs.value.length && !loadingRecs.value && !keyword.value.trim()) loadRandomRecs()
})
const pages = ref(0)
const currentPage = ref(1)

const cachedList = shallowRef<Comic[]>([])
const cachedTotal = ref(0)
const cachedPages = ref(0)
const lastKw = ref('')
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

let _syncingUrl = false
// 从 URL 恢复搜索参数
watch(() => route.query, (q) => {
  if (route.name !== 'search' || _syncingUrl) return
  const kw = String(q.keyword || '').trim()
  if (!kw) return
  keyword.value = kw
  sort.value = String(q.sort || 'mr')
  currentPage.value = Math.max(1, parseInt(String(q.page || '1'), 10) || 1)
  // 关键字不同时忽略缓存，重新搜索
  if (kw !== lastKw.value) {
    cachedList.value = []
    doSearch(currentPage.value)
  } else if (!cachedList.value.length) {
    doSearch(currentPage.value)
  }
}, { immediate: true })

// 离开前保存滚动位置和列表
onBeforeRouteLeave((_to, _from, next) => {
  if (list.value.length) {
    cachedList.value = [...list.value]
    cachedTotal.value = total.value
    cachedPages.value = pages.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

// 从 keep-alive 恢复
onActivated(() => {
  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    total.value = cachedTotal.value
    pages.value = cachedPages.value
    _syncingUrl = true
    try { router.replace({ name: 'search', query: { keyword: keyword.value, sort: sort.value, page: String(currentPage.value) } }) } catch {}
    _syncingUrl = false
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  }
})

function cardToneClass(index: number) { return `tone-${(index % 4) + 1}` }

const sortOptions = [
  { label: '最新的', value: 'mr' },
  { label: '最多点阅的', value: 'mv' },
  { label: '最多图片', value: 'mp' },
  { label: '最多爱心', value: 'tf' },
]
const sortLabel = computed(() => sortOptions.find((x) => x.value === sort.value)?.label || '最新')
const resultTotal = computed(() => total.value || list.value.length)

function clearSearch() {
  keyword.value = ''
  list.value = []
  total.value = 0
  pages.value = 0
  currentPage.value = 1
  cachedList.value = []
  cachedTotal.value = 0
  cachedPages.value = 0
  _syncingUrl = true
  router.replace({ name: 'search' }).catch(() => {}).finally(() => { _syncingUrl = false })
  if (!hotTags.value.length && !loadingHotTags.value) loadHotTags()
  if (!randomRecs.value.length && !loadingRecs.value) loadRandomRecs()
}

async function doSearch(page?: number) {
  const kw = keyword.value.trim()
  if (!kw) return
  lastKw.value = kw
  const p = page ?? currentPage.value
  currentPage.value = p
  mainScrollRef.value?.scrollTo({ top: 0 })
  // 写 URL 便于恢复
  _syncingUrl = true
  router.replace({ name: 'search', query: { keyword: kw, sort: sort.value, page: String(p) } }).catch(() => {}).finally(() => { _syncingUrl = false })
  // 新搜索时清缓存
  cachedList.value = []
  loading.value = true
  searchError.value = ''
  try {
    const j = await getJson(`/search/comics${buildQuery({ keyword: kw, sort: sort.value, page: p })}`)
    if (!j.ok) throw new Error(j.msg || j.message || '搜索失败')
    list.value = j.list || []
    total.value = j.total || 0
    pages.value = j.pages || 1
  } catch (e: any) {
    searchError.value = e.message || '搜索失败'
  } finally {
    loading.value = false
  }
}

function readSearchCache<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.length ? parsed : fallback
  } catch { return fallback }
}
function writeSearchCache(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch {}
}

const hotTags = ref<string[]>(readSearchCache('jmz-search-hot-tags', []))
const loadingHotTags = ref(false)
async function loadHotTags(fresh = false) {
  if (loadingHotTags.value) return
  loadingHotTags.value = true
  try {
    const j = await getJson(`/search/hot-tags${fresh ? '?fresh=1' : ''}`)
    if (j.ok) {
      hotTags.value = j.list || []
      writeSearchCache('jmz-search-hot-tags', hotTags.value)
    }
  } catch {} finally { loadingHotTags.value = false }
}
loadHotTags()

function onHotTagClick(tag: string) {
  keyword.value = tag
  doSearch(1)
}

const randomRecs = ref<any[]>(readSearchCache('jmz-search-recs', []))
const loadingRecs = ref(false)
async function loadRandomRecs(fresh = false) {
  if (loadingRecs.value) return
  loadingRecs.value = true
  try {
    const j = await getJson(`/search/random-recommend${fresh ? '?fresh=1' : ''}`)
    if (j.ok) {
      randomRecs.value = j.list || []
      writeSearchCache('jmz-search-recs', randomRecs.value.map((r: any) => ({ id: r.id, name: r.name, cover: r.cover, author: r.author })))
    }
  } catch {} finally { loadingRecs.value = false }
}
loadRandomRecs()

function onRecClick(id: number) {
  metaDialogNum.value = id
  metaDialogShow.value = true
}

const recCoverLoaded = reactive<Record<number, boolean>>({})
function recCoverReady(id: number) { return recCoverLoaded[id] }
function onRecCoverLoad(id: number) { recCoverLoaded[id] = true }
function onRecCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.src = ''
  recCoverLoaded[id] = true
}

const coverLoaded = reactive<Record<number, boolean>>({})

function coverReady(id: number, cover?: string) {
  return cover && coverLoaded[id]
}

function onCoverLoad(id: number) {
  coverLoaded[id] = true
}

function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) {
    img.src = ''
  }
  coverLoaded[id] = true
}
</script>

<template>
  <div class="jmz-page jmz-search-page">
    <section class="jmz-panel jmz-panel--pad jmz-search-header">
      <div class="jmz-search-row">
        <n-input
          v-model:value="keyword"
          clearable
          placeholder="输入标题、作者或标签"
          :disabled="loading"
          @keyup.enter="doSearch(1)"
        >
          <template #prefix><n-icon :component="SearchOutline" /></template>
        </n-input>
        <n-select
          v-model:value="sort"
          :options="sortOptions"
          class="jmz-search-sort"
          :disabled="loading"
          @update:value="keyword.trim() && doSearch(1)"
        />
        <n-button type="primary" :loading="loading" :disabled="loading" @click="doSearch(1)">搜索</n-button>
      </div>
      <div v-if="hotTags.length || loadingHotTags" class="jmz-hot-tags">
        <span class="jmz-hot-tags-label">热门</span>
        <span v-if="!hotTags.length && loadingHotTags" class="jmz-search-inline-loading"><n-spin size="small" /></span>
        <template v-else>
          <span
            v-for="t in hotTags"
            :key="t"
            class="jmz-chip jmz-chip--click xxx-text"
            :class="{ 'is-active': keyword.trim() === t }"
            :title="t"
            @click="onHotTagClick(t)"
          >{{ t }}</span>
          <button type="button" class="jmz-inline-action" :disabled="loadingHotTags" @click="loadHotTags(true)">换一批</button>
        </template>
      </div>
      <div v-if="(randomRecs.length || loadingRecs) && !keyword.trim()" class="jmz-search-suggest">
        <div class="jmz-search-suggest-head">
          <span class="jmz-hot-tags-label">随机推荐</span>
          <button v-if="randomRecs.length" type="button" class="jmz-inline-action" :disabled="loadingRecs" @click="loadRandomRecs(true)">换一批</button>
        </div>
        <div v-if="!randomRecs.length && loadingRecs" class="jmz-search-suggest-loading"><n-spin size="small" /></div>
        <div v-else class="jmz-search-suggest-scroll">
          <div v-for="r in randomRecs" :key="r.id" class="jmz-search-suggest-card" role="button" tabindex="0" @click="onRecClick(r.id)" @keyup.enter="onRecClick(r.id)">
            <div class="jmz-search-suggest-cover-wrap">
              <div v-if="!recCoverReady(r.id)" class="jmz-cover-spinner"><n-spin size="small" /></div>
              <img class="jmz-search-suggest-cover xxx-img" :src="r.cover" :alt="r.name" loading="lazy" @load="onRecCoverLoad(r.id)" @error="onRecCoverErr($event, r.id)" />
            </div>
            <div class="jmz-search-suggest-name xxx-text">{{ r.name }}</div>
          </div>
        </div>
      </div>
    </section>

    <div v-if="!searchError && list.length" class="jmz-result-bar">
      <div class="jmz-result-sum">
        <b>共 {{ resultTotal }} 条</b>
      </div>
    </div>

    <div class="jmz-search-main" ref="mainScrollRef">
      <RegionError v-if="searchError" :message="searchError" :loading="loading" @retry="doSearch(currentPage)" />
      <n-empty v-else-if="!loading && !list.length && keyword.trim()" description="没有找到相关漫画">
        <template #extra>
          <div class="jmz-search-empty-tip">
            <p>试试减少限定词、换个关键词，或切换排序。</p>
            <n-button size="small" secondary @click="clearSearch">清空条件</n-button>
          </div>
        </template>
      </n-empty>
      <n-empty v-else-if="!loading && !list.length" description="输入关键词开始搜索" />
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
            :cover-ready="!!coverReady(c.id, c.cover)"
            :meta-open="metaOpen"
            :filter-by-author="filterByAuthor"
            :on-cover-load="() => onCoverLoad(c.id)"
            :on-cover-err="(ev: Event) => onCoverErr(ev, c.id)"
          >
          </ComicCard>
        </div>
      </div>
    </div>

    <div v-if="!searchError && (pages > 1 || total > 0) && list.length > 0" class="jmz-pager-footer">
      <div class="jmz-pager-pagination">
        <n-pagination
          v-model:page="currentPage"
          :page-count="pages"
          :show-size-picker="false"
          :disabled="loading"
          @update:page="doSearch"
        />
      </div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<style scoped>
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

.jmz-search-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-search-header {
  flex-shrink: 0;
  margin: 12px;
  position: relative;
}
.jmz-cat-bar-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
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
.jmz-search-headline {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px 10px;
}
.jmz-search-headline > div {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.jmz-search-headline h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-search-headline span {
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-hot-tags .jmz-chip.is-active {
  border-color: rgba(79, 124, 255, 0.7);
  background: rgba(79, 124, 255, 0.16);
  color: #aebfff;
}
.jmz-clear-cond {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--jmz-text-3);
  font-size: 11.5px;
  cursor: pointer;
}
.jmz-clear-cond:hover { color: #9fb4ff; }
.jmz-inline-action {
  border: 0;
  background: transparent;
  color: #8fa7ff;
  font-family: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
.jmz-inline-action:hover:not(:disabled) { color: #b9c7ff; }
.jmz-inline-action:disabled { opacity: 0.55; cursor: not-allowed; }

.jmz-result-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 36px;
  margin: 0 0 10px;
  padding: 0 2px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmz-result-sum {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-result-sum b {
  font-size: 13px;
  color: var(--jmz-text);
}
.jmz-result-cond {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-result-cond span {
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-result-cond button {
  border: 0;
  background: transparent;
  color: #8fa7ff;
  font-size: 11.5px;
  cursor: pointer;
}
.jmz-search-empty-tip { text-align: center; }
.jmz-search-empty-tip p {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--jmz-text-3);
}

.jmz-search-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.jmz-search-row > :first-child {
  flex: 1;
}

.jmz-search-sort {
  width: 130px;
}

.jmz-search-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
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

.jmz-card-kind {
  color: #7d9bff;
  font-weight: 600;
}

.jmz-card-pages {
  font-variant-numeric: tabular-nums;
}

.jmz-card-date {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.jmz-hot-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-top: 10px;
}
.jmz-hot-tags-label {
  font-size: 12px;
  color: var(--jmz-text-3);
  flex-shrink: 0;
}
.jmz-hot-tags .jmz-chip {
  font-size: 12px;
}
.jmz-search-inline-loading {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 4px;
}

.jmz-search-suggest {
  margin-top: 10px;
}
.jmz-search-suggest-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 74px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.025);
}
.jmz-search-suggest-head {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
}
.jmz-search-suggest-scroll {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.jmz-search-suggest-card {
  flex-shrink: 0;
  width: 100px;
  cursor: pointer;
  border-radius: 6px;
  overflow: hidden;
  transition: transform 0.15s;
}
.jmz-search-suggest-card:hover {
  transform: translateY(-2px);
}
.jmz-search-suggest-cover-wrap {
  position: relative;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--jmz-panel-2);
  border-radius: 4px;
}
.jmz-search-suggest-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.jmz-search-suggest-name {
  font-size: 11px;
  color: var(--jmz-text-2);
  margin-top: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.3;
}

</style>
