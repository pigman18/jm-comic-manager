<template>
  <div class="jmz-page jmz-serial-page">
    <div class="jmz-serial-header">
      <section class="jmz-panel jmz-panel--pad jmz-serial-bar">
        <div class="jmz-serial-days">
          <button
            v-for="d in dayOptions"
            :key="d.value"
            class="jmz-serial-day-btn"
            :class="{ 'jmz-serial-day-btn--active': d.value === activeDay }"
            :disabled="loading"
            @click="onDayClick(d.value)"
          >{{ d.label }}</button>
        </div>
      </section>
    </div>

    <div class="jmz-serial-main" ref="mainScrollRef" @scroll="onScroll">
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="loadComics" />
      <n-empty v-else-if="!loading && !list.length" :description="`${dayLabel}暂无连载内容`" />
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
        <div class="jmz-serial-sentinel">
          <RegionError v-if="moreError" :message="moreError" :loading="loadingMore" @retry="loadMore" />
          <div v-else-if="loadingMore" class="jmz-serial-loading"><n-spin size="small" /> 正在加载更多…</div>
          <div v-else-if="!hasMore && list.length" class="jmz-serial-end">已经到底了 · 已加载 {{ list.length }} 部</div>
        </div>
      </div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onActivated, inject, type Ref } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { getJson, postJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'

interface DayOption { label: string; value: number }

const dayOptions: DayOption[] = [
  { label: '周一', value: 1 },
  { label: '周二', value: 2 },
  { label: '周三', value: 3 },
  { label: '周四', value: 4 },
  { label: '周五', value: 5 },
  { label: '周六', value: 6 },
  { label: '周日', value: 7 },
  { label: '已完结', value: 0 },
]

const router = useRouter()
const route = useRoute()

const loading = ref(false)
const loadError = ref('')
const moreError = ref('')
const loadingMore = ref(false)
const fetching = ref<Record<number, boolean>>({})
const list = shallowRef<Comic[]>([])
const activeDay = ref(0)
const page = ref(1)
const hasMore = ref(true)

const currentPageComics = pageComicsRef('serial')
watch(list, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => { currentPageComics.value = list.value })

const cachedList = shallowRef<Comic[]>([])
const cachedDay = ref(0)
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

const coverLoaded = reactive<Record<number, boolean>>({})
const dayLabel = computed(() => dayOptions.find((d) => d.value === activeDay.value)?.label || '本日')

let _syncingUrl = false

watch(() => route.query, (q) => {
  if (route.name !== 'serial' || _syncingUrl) return
  const d = parseInt(String(q.day || ''), 10)
  if (Number.isFinite(d)) {
    activeDay.value = d
    if (!cachedList.value.length) {
      loadComics()
    }
  }
}, { immediate: true })

function cardToneClass(index: number) { return `tone-${(index % 4) + 1}` }

function coverReady(id: number, cover?: string) { return cover && coverLoaded[id] }
function onCoverLoad(id: number) { coverLoaded[id] = true }
function onCoverErr(e: Event, id: number) {
  const img = e.target as HTMLImageElement
  if (img && !img.src.includes('data:')) img.src = ''
  coverLoaded[id] = true
}

onBeforeRouteLeave((_to, _from, next) => {
  if (list.value.length) {
    cachedList.value = [...list.value]
    cachedDay.value = activeDay.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

let _firstActivation = true

onActivated(() => {
  const q = route.query
  const d = parseInt(String(q.day || ''), 10)

  if (Number.isFinite(d)) {
    if (_firstActivation) { _firstActivation = false; return }
    activeDay.value = d
    cachedList.value = []
    syncUrl()
    loadComics()
    return
  }

  if (_firstActivation) {
    _firstActivation = false
    if (!cachedList.value.length) loadComics()
    return
  }

  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    activeDay.value = cachedDay.value
    syncUrl()
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  } else {
    loadComics()
  }
})

function syncUrl() {
  _syncingUrl = true
  router.replace({ name: 'serial', query: { day: String(activeDay.value) } }).catch(() => {}).finally(() => { _syncingUrl = false })
}

async function loadComics() {
  page.value = 1
  hasMore.value = true
  loading.value = true
  loadError.value = ''
  moreError.value = ''
  list.value = []
  coverLoaded.value = {}
  try {
    const j = await getJson(`/serial/comics?day=${activeDay.value}&page=1`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    list.value = j.list || []
    hasMore.value = j.hasMore !== false
  } catch (e: any) {
    loadError.value = e.message || '获取每日连载失败'
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || !hasMore.value) return
  loadingMore.value = true
  moreError.value = ''
  const nextPage = page.value + 1
  try {
    const j = await getJson(`/serial/comics?day=${activeDay.value}&page=${nextPage}`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    const items = j.list || []
    hasMore.value = j.hasMore !== false
    if (items.length) {
      list.value = [...list.value, ...items]
      page.value = nextPage
    } else {
      hasMore.value = false
    }
  } catch (e: any) {
    moreError.value = e.message || '加载更多失败'
  } finally {
    loadingMore.value = false
  }
}

function onScroll(e: Event) {
  const el = e.target as HTMLElement
  if (!el || loadingMore.value || !hasMore.value || moreError.value) return
  const threshold = 200
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - threshold) {
    loadMore()
  }
}

function onDayClick(day: number) {
  if (day === activeDay.value) return
  activeDay.value = day
  cachedList.value = []
  syncUrl()
  loadComics()
}


</script>

<style scoped>
.jmz-serial-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-serial-header {
  flex-shrink: 0;
  margin: 12px;
}
.jmz-serial-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 2px 2px 10px;
}
.jmz-serial-head h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-serial-head p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}

.jmz-serial-bar {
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
  background-size: 200% 100%;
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
.jmz-serial-days {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.jmz-serial-day-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid var(--jmz-border);
  background: var(--jmz-field);
  color: var(--jmz-text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s;
}
.jmz-serial-day-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.jmz-serial-day-btn:hover {
  border-color: var(--jmz-border-hi);
  color: var(--jmz-text);
}
.jmz-serial-day-btn--active {
  background: rgba(79, 124, 255, 0.08);
  border-color: #4f7cff;
  color: #7d9bff;
  font-weight: 600;
}

.jmz-serial-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
}

.jmz-serial-footer {
  flex-shrink: 0;
  padding: 12px;
  display: flex;
  justify-content: center;
}

.jmz-serial-info {
  text-align: center;
  font-size: 13px;
  color: var(--jmz-text-3);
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

.jmz-serial-sentinel {
  padding: 16px 0;
  text-align: center;
}
.jmz-serial-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: 13px;
  color: var(--jmz-text-3);
}
.jmz-serial-end {
  font-size: 12px;
  color: #5a5a6a;
}
</style>
