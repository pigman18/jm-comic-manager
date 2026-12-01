<template>
  <div class="jmz-page jmz-serial-page">
    <div class="jmz-serial-header">
      <div class="jmz-promote-pagehead">
        <div>
          <p>{{ activeSectionTitle }} · 共 {{ sections.length }} 个专题 · 已加载 {{ list.length }} 部</p>
        </div>
        <div class="jmz-promote-head-actions">
          <div class="jmz-quick-filters">
            <span class="jmz-quick-filter-label">本页快速筛选</span>
            <button type="button" class="jmz-quick-filter" :class="{ 'is-active': quickFilter === 'all' }" :disabled="loading" @click="quickFilter = 'all'">全部 <b>{{ list.length }}</b></button>
            <button type="button" class="jmz-quick-filter" :class="{ 'is-active': quickFilter === 'new' }" :disabled="loading" @click="quickFilter = 'new'">未收录 <b>{{ notStoreCount }}</b></button>
            <button type="button" class="jmz-quick-filter" :class="{ 'is-active': quickFilter === 'read' }" :disabled="loading" @click="quickFilter = 'read'">可读 <b>{{ readableCount }}</b></button>
          </div>
        </div>
      </div>
      <section class="jmz-panel jmz-panel--pad jmz-serial-bar">
        <div class="jmz-serial-days">
          <button
            v-for="s in sections"
            :key="s.id"
            class="jmz-serial-day-btn xxx-text"
            :class="{ 'jmz-serial-day-btn--active': s.id === activeId }"
            :disabled="loading"
            @click="onSectionClick(s.id)"
          >{{ s.title }}</button>
          <div v-if="loadingSections" class="jmz-section-loading"><n-spin size="small" /> 加载推广专题…</div>
        </div>
      </section>
      <div v-if="!loadError" class="jmz-promote-resultbar">
        <div><b>共 {{ total }} 部</b></div>
      </div>
    </div>

    <div class="jmz-serial-main" ref="mainScrollRef">
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="loadComics" />
      <n-empty v-else-if="!loading && !displayList.length" :description="`${activeSectionTitle}暂无内容`" />
      <div v-else class="jmz-card-grid-wrap">
        <div v-if="loading" class="jmz-card-grid jmz-skel-grid" aria-hidden="true">
          <div v-for="i in 10" :key="'sk' + i" :class="['jmz-card', 'jmz-skel-card', cardToneClass(i - 1)]">
            <div class="jmz-skel-cover" />
            <div class="jmz-skel-lines" />
          </div>
        </div>
        <div v-else class="jmz-card-grid">
          <ComicCard
            v-for="(c, i) in displayList"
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

    <div v-if="pages > 0 && list.length > 0" class="jmz-pager-footer">
      <div class="jmz-pager-pagination">
        <n-pagination
          v-model:page="currentPage"
          :page-count="pages"
          :show-size-picker="false"
          :disabled="loading"
          @update:page="doPage"
          size="small"
        />
      </div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<script setup lang="ts">
import { ref, shallowRef, reactive, computed, nextTick, watch, onActivated, inject, type Ref } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { getJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import RegionError from '@/components/RegionError.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'

interface Section { id: string; title: string }

const PAGE_SIZE = 27

const router = useRouter()
const route = useRoute()

const sections = ref<Section[]>([])
const loadingSections = ref(false)
const loading = ref(false)
const loadError = ref('')
const fetching = ref<Record<number, boolean>>({})
const list = shallowRef<Comic[]>([])
const activeId = ref('')
const currentPage = ref(1)
const total = ref(0)

const currentPageComics = pageComicsRef('promote-list')

const cachedList = shallowRef<Comic[]>([])
const cachedId = ref('')
const cachedPage = ref(1)
const cachedTotal = ref(0)
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

const coverLoaded = reactive<Record<number, boolean>>({})
const pages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const activeSectionTitle = computed(() => sections.value.find(s => s.id === activeId.value)?.title || '推广专题')

const quickFilter = ref<'all' | 'new' | 'read'>('all')
const readableCount = computed(() => list.value.filter((c) => c.canRead).length)
const notStoreCount = computed(() => list.value.filter((c) => !c.inStore).length)
const displayList = computed(() => {
  if (quickFilter.value === 'read') return list.value.filter((c) => c.canRead)
  if (quickFilter.value === 'new') return list.value.filter((c) => !c.inStore)
  return list.value
})
watch(displayList, (v) => { currentPageComics.value = v }, { immediate: true })

let _syncingUrl = false

watch(() => route.query, (q) => {
  if (route.name !== 'promote-list' || _syncingUrl) return
  const id = String(q.id || '')
  if (id) {
    activeId.value = id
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
    cachedId.value = activeId.value
    cachedPage.value = currentPage.value
    cachedTotal.value = total.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

let _firstActivation = true

onActivated(() => {
  const q = route.query
  const id = String(q.id || '')

  if (id) {
    if (_firstActivation) { _firstActivation = false; return }
    activeId.value = id
    cachedList.value = []
    syncUrl()
    loadComics()
    return
  }

  if (_firstActivation) {
    _firstActivation = false
    if (sections.value.length && !cachedList.value.length) {
      activeId.value = sections.value[0].id
      syncUrl()
      loadComics()
    }
    return
  }

  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    activeId.value = cachedId.value
    currentPage.value = cachedPage.value
    total.value = cachedTotal.value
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
  router.replace({ name: 'promote-list', query: { id: activeId.value } }).catch(() => {}).finally(() => { _syncingUrl = false })
}

async function loadSections() {
  loadingSections.value = true
  try {
    const j = await getJson('/promote/sections')
    if (j.ok && j.list) {
      sections.value = j.list
      if (!activeId.value && j.list.length) {
        activeId.value = j.list[0].id
        if (!cachedList.value.length) {
          syncUrl()
          loadComics()
        }
      }
    }
  } catch {
    // fallback
  } finally {
    loadingSections.value = false
  }
}

async function loadComics() {
  loading.value = true
  loadError.value = ''
  list.value = []
  coverLoaded.value = {}
  try {
    const j = await getJson(`/promote/list?id=${activeId.value}&page=${currentPage.value}`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    list.value = j.list || []
    total.value = j.total || 0
  } catch (e: any) {
    loadError.value = e.message || '获取推广列表失败'
  } finally {
    loading.value = false
  }
}

function doPage(p: number) {
  currentPage.value = p
  mainScrollRef.value?.scrollTo({ top: 0 })
  loadComics()
}

function onSectionClick(id: string) {
  if (id === activeId.value) return
  activeId.value = id
  currentPage.value = 1
  cachedList.value = []
  syncUrl()
  loadComics()
}

loadSections()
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
.jmz-promote-pagehead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 2px 10px;
}
.jmz-promote-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.jmz-promote-pagehead h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-promote-pagehead p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-promote-resultbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 30px;
  padding: 6px 2px 0;
  border-bottom: 1px solid var(--jmz-border);
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmz-promote-resultbar b { color: var(--jmz-text); font-size: 12.5px; margin-right: 8px; }
.jmz-promote-resultbar > div:first-child span { color: var(--jmz-text-3); }
.jmz-promote-resultbar > div:last-child { color: var(--jmz-text-3); }

.jmz-serial-bar {
  position: relative;
}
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
}.jmz-serial-day-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid rgba(46, 46, 53, 0.7);
  background: transparent;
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
  background: rgba(46, 46, 53, 0.8);
  color: #c4c4d6;
}
.jmz-serial-day-btn--active {
  background: #1a5cdb;
  color: #fff;
}

.jmz-serial-main {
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

.jmz-card-grid-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 200px;
}

.jmz-section-loading {
  font-size: 13px;
  color: var(--jmz-text-3);
  padding: 6px 0;
}
</style>
