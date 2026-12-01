<template>
  <div class="jmz-page jmz-latest-page">
    <div class="jmz-list-head">
      <div class="jmz-list-head-text">
        <p>已加载 {{ list.length }} 部<span v-if="inStoreCount"> · 本地已收录 {{ inStoreCount }} 部</span></p>
      </div>
      <div class="jmz-list-head-actions">
        <div class="jmz-quick-filters">
          <span class="jmz-quick-filter-label">快速筛选</span>
          <button
            v-for="f in filters"
            :key="f.value"
            type="button"
            class="jmz-quick-filter"
            :class="{ 'is-active': storeFilter === f.value }"
            :disabled="loading"
            @click="storeFilter = f.value"
          >{{ f.label }}<b>{{ f.count }}</b></button>
        </div>
        </div>
      </div>
    <div class="jmz-latest-main" ref="mainScrollRef" @scroll="onScroll">
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="loadFirstPage" />
      <n-empty v-else-if="!loading && !list.length" description="暂无最新发布内容" />
      <n-empty v-else-if="!loading && !displayList.length" description="已加载内容中没有符合筛选的漫画" />
      <div v-if="!loadError && !loading && moreError" class="jmz-latest-load-more">
        <RegionError :message="moreError" :loading="loadingMore" @retry="loadMore" />
      </div>
      <div v-else-if="!loadError && !loading && !noMore && storeFilter !== 'all'" class="jmz-latest-load-more">
        <n-button size="small" :loading="loadingMore" @click="loadMore">继续加载更多（已加载 {{ list.length }} 部）</n-button>
      </div>
      <div v-if="loading || displayList.length" class="jmz-card-grid-wrap">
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
        <div v-if="loadingMore" class="jmz-latest-more-indicator"><n-spin size="small" /> 正在加载更多…</div>
        <div v-if="noMore && list.length > 0" class="jmz-latest-more-indicator jmz-latest-more-end">已经到底了 · 共加载 {{ list.length }} 部</div>
      </div>
    </div>
  </div>
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<script setup lang="ts">
import { ref, shallowRef, reactive, watch, nextTick, onActivated, computed } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { getJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'

const router = useRouter()
const route = useRoute()

const loading = ref(false)
const loadError = ref('')
const moreError = ref('')
const loadingMore = ref(false)
const noMore = ref(false)
const fetching = ref<Record<number, boolean>>({})
const list = shallowRef<Comic[]>([])
const page = ref(1)
const storeFilter = ref<'all' | 'in' | 'out'>('all')
const inStoreCount = computed(() => list.value.filter((c) => c.inStore).length)
const outStoreCount = computed(() => list.value.length - inStoreCount.value)
const filters = computed(() => [
  { label: '全部', value: 'all' as const, count: list.value.length },
  { label: '本地已收录', value: 'in' as const, count: inStoreCount.value },
  { label: '未收录', value: 'out' as const, count: outStoreCount.value },
])
const displayList = computed(() => {
  if (storeFilter.value === 'in') return list.value.filter((c) => c.inStore)
  if (storeFilter.value === 'out') return list.value.filter((c) => !c.inStore)
  return list.value
})

const currentPageComics = pageComicsRef('latest')
watch(displayList, (v) => { currentPageComics.value = v }, { immediate: true })
onActivated(() => { currentPageComics.value = displayList.value })

const cachedList = shallowRef<Comic[]>([])
const cachedPage = ref(1)
const cachedNoMore = ref(false)
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
function metaOpen(id: number) { metaDialogNum.value = id; metaDialogShow.value = true }
function filterByAuthor(name: string, ev?: Event) { ev?.stopPropagation?.(); const a = String(name || '').trim(); if (!a) return; router.push({ name: 'catalog', query: { author: a, page: '1' } }) }

const coverLoaded = reactive<Record<number, boolean>>({})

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
    cachedPage.value = page.value
    cachedNoMore.value = noMore.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

let _firstActivation = true

onActivated(() => {
  if (_firstActivation) {
    _firstActivation = false
    if (!cachedList.value.length) loadFirstPage()
    return
  }

  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    page.value = cachedPage.value
    noMore.value = cachedNoMore.value
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  } else {
    loadFirstPage()
  }
})

function onScroll() {
  const el = mainScrollRef.value
  if (!el || loadingMore.value || noMore.value || loading.value || moreError.value) return
  const threshold = 300
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - threshold) {
    loadMore()
  }
}

async function loadFirstPage() {
  page.value = 1
  noMore.value = false
  loading.value = true
  loadError.value = ''
  moreError.value = ''
  list.value = []
  coverLoaded.value = {}
  try {
    const j = await getJson(`/latest/comics?page=1`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    const items = j.list || []
    list.value = items
    if (!items.length) noMore.value = true
  } catch (e: any) {
    loadError.value = e.message || '获取最新发布失败'
  } finally {
    loading.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || noMore.value) return
  const nextPage = page.value + 1
  loadingMore.value = true
  moreError.value = ''
  try {
    const j = await getJson(`/latest/comics?page=${nextPage}`)
    if (!j.ok) throw new Error(j.msg || j.message || '获取失败')
    const items = j.list || []
    if (items.length) {
      list.value = [...list.value, ...items]
      page.value = nextPage
    } else {
      noMore.value = true
    }
  } catch (e: any) {
    moreError.value = e.message || '加载更多失败'
  } finally {
    loadingMore.value = false
  }
}
</script>

<style scoped>
.jmz-latest-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmz-list-head {
  flex: none;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 12px 10px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmz-list-head-text h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-list-head-text p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-list-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.jmz-latest-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
}

.jmz-latest-more-indicator {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 20px 0;
  font-size: 13px;
  color: var(--jmz-text-3);
}
.jmz-latest-load-more {
  display: flex;
  justify-content: center;
  padding: 4px 0 14px;
}
.jmz-latest-more-end {
  color: #5a5a6a;
}

.jmz-card-grid-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 200px;
}
</style>
