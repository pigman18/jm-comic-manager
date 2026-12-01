<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onActivated } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { getJson, postJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'

interface WeekCategory {
  id: string
  title: string
  time: string
  issue?: number
}
interface WeekType {
  id: string
  title: string
}

const router = useRouter()
const route = useRoute()

const loading = ref(false)
const loadError = ref('')
const fetching = ref<Record<number, boolean>>({})
const categories = shallowRef<WeekCategory[]>([])
const types = shallowRef<WeekType[]>([])
const activeCategory = ref('')
const activeType = ref('')
const list = shallowRef<Comic[]>([])
const total = ref(0)
const categoryLabel = computed(() => {
  const c = categories.value.find((x) => x.id === activeCategory.value)
  if (!c) return '当前期'
  return c.title || (c.issue ? `第 ${c.issue} 期` : '当前期')
})
const typeLabel = computed(() => types.value.find((x) => x.id === activeType.value)?.title || '全部类型')
const categoryOptions = computed(() => categories.value.map((c) => ({
  label: `${c.title || (c.issue ? `第 ${c.issue} 期` : '')} ${c.time || ''}`.trim(),
  value: c.id,
})))

const currentPageComics = pageComicsRef('week')
watch(list, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => { currentPageComics.value = list.value })

const cachedList = shallowRef<Comic[]>([])
const cachedTotal = ref(0)
const cachedCategory = ref('')
const cachedType = ref('')
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

const coverLoaded = reactive<Record<number, boolean>>({})

let _syncingUrl = false

// 从 URL 恢复参数
watch(() => route.query, (q) => {
  if (route.name !== 'week' || _syncingUrl) return
  const cat = String(q.category || '')
  const typ = String(q.type || '')
  if (!cat) return
  activeCategory.value = cat
  activeType.value = typ || ''
  if (!cachedList.value.length) loadComics()
}, { immediate: true })

function cardToneClass(index: number) { return `tone-${(index % 4) + 1}` }

function coverReady(id: number, cover?: string) {
  return cover && coverLoaded[id]
}
function onCoverLoad(id: number) {
  coverLoaded[id] = true
}
function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.src = ''
  coverLoaded[id] = true
}

onBeforeRouteLeave((_to, _from, next) => {
  if (list.value.length) {
    cachedList.value = [...list.value]
    cachedTotal.value = total.value
    cachedCategory.value = activeCategory.value
    cachedType.value = activeType.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

onActivated(() => {
  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    total.value = cachedTotal.value
    activeCategory.value = cachedCategory.value
    activeType.value = cachedType.value
    syncUrl()
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  } else if (!categories.value.length) {
    loadWeekInfo()
  }
})

async function loadWeekInfo() {
  loading.value = true
  loadError.value = ''
  try {
    const j = await getJson('/week/info')
    if (!j.ok) throw new Error(j.msg || j.message || '获取周信息失败')
    categories.value = j.categories || []
    const typeOrder = ['manga', 'hanman', 'another']
    types.value = (j.type || []).slice().sort((a: WeekType, b: WeekType) => {
      const ai = typeOrder.indexOf(a.id)
      const bi = typeOrder.indexOf(b.id)
      return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi)
    })
    if (categories.value.length && !activeCategory.value) {
      activeCategory.value = categories.value[0].id
      await loadComics()
    }
  } catch (e: any) {
    loadError.value = e.message || '获取周信息失败'
  } finally {
    loading.value = false
  }
}

async function loadComics() {
  if (!activeCategory.value) return
  loading.value = true
  loadError.value = ''
  list.value = []
  coverLoaded.value = {}
  try {
    const params = new URLSearchParams({ categoryId: activeCategory.value })
    if (activeType.value) params.set('typeId', activeType.value)
    const j = await getJson(`/week/comics?${params}`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    list.value = j.list || []
    total.value = j.total || 0
  } catch (e: any) {
    loadError.value = e.message || '获取每周必看失败'
  } finally {
    loading.value = false
  }
}

function retryLoad() {
  if (!categories.value.length) loadWeekInfo()
  else loadComics()
}

function syncUrl() {
  _syncingUrl = true
  const q: Record<string, string> = { category: activeCategory.value }
  if (activeType.value) q.type = activeType.value
  router.replace({ name: 'week', query: q }).catch(() => {}).finally(() => { _syncingUrl = false })
}

function onCategoryChange(id: string) {
  activeCategory.value = id
  cachedList.value = []
  syncUrl()
  loadComics()
}

function onTypeClick(id: string) {
  const next = activeType.value === id ? '' : id
  activeType.value = next
  cachedList.value = []
  syncUrl()
  loadComics()
}


</script>

<template>
  <div class="jmz-page jmz-week-page">
    <div class="jmz-week-header">
      <section class="jmz-panel jmz-panel--pad jmz-week-bar">
      <div class="jmz-week-bar-track-wrap">
      <div class="jmz-week-categories">
        <n-select
          v-model:value="activeCategory"
          :options="categoryOptions"
          :disabled="loading"
          :loading="loading"
          @update:value="onCategoryChange"
        />
      </div>
      <div v-if="types.length" class="jmz-week-types">
        <button
          v-for="t in types"
          :key="t.id"
          class="jmz-week-type-btn xxx-text"
          :class="{ 'jmz-week-type-btn--active': t.id === activeType }"
          :disabled="loading"
          :title="t.title || '其他'"
          @click="onTypeClick(t.id)"
        >
          {{ t.title || '其他' }}
        </button>
      </div>
      <div v-if="loading" class="jmz-week-bar-track"><div class="jmz-week-bar-fill" /></div>
      </div>
    </section>
    </div>

    <div class="jmz-week-main" ref="mainScrollRef">
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="retryLoad" />
      <n-empty v-else-if="!loading && !list.length" :description="`${categoryLabel}${activeType ? ' · ' + typeLabel : ''}暂无内容`" />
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

  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<style scoped>
.jmz-week-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-week-header {
  flex-shrink: 0;
  margin: 12px;
  position: relative;
}
.jmz-week-pagehead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 2px 2px 10px;
}
.jmz-week-pagehead h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-week-pagehead p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-week-bar-track-wrap {
  position: relative;
}
.jmz-week-bar-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 3px;
  background: rgba(46, 46, 53, 0.4);
  border-radius: 2px;
  overflow: hidden;
}
.jmz-week-bar-fill {
  height: 100%;
  width: 25%;
  background: #4f7cff;
  background-size: 200% 100%;
  animation: jmz-cat-bar-slide 1s linear infinite;
}
@keyframes jmz-cat-bar-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(400%); }
}
.jmz-week-bar-indicator {
  margin-top: 10px;
  font-size: 12px;
  color: #7d9bff;
  font-weight: 600;
}
.jmz-week-categories {
  margin-bottom: 12px;
}

.jmz-week-types {
  display: flex;
  gap: 6px;
}

.jmz-week-type-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--jmz-border);
  background: var(--jmz-field);
  color: var(--jmz-text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s;
}
.jmz-week-type-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.jmz-week-type-btn:hover {
  border-color: var(--jmz-border-hi);
  color: var(--jmz-text);
}
.jmz-week-type-btn--active {
  background: rgba(79, 124, 255, 0.08);
  border-color: #4f7cff;
  color: #7d9bff;
  font-weight: 600;
}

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

.jmz-week-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
}

.jmz-week-footer {
  flex-shrink: 0;
  padding: 12px;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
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
  background: rgba(16, 16, 20, 0.7);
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
