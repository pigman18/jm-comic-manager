<template>
  <div class="jmz-home" ref="homeRef">
    <div class="jmz-home-head">
      <div class="jmz-home-head-text">
        <p>{{ displayList.length }} 个推荐分区 · 数据来自 JM 主站</p>
      </div>
    </div>
    <div v-if="loading" class="jmz-home-loading">
      <n-spin size="large" />
    </div>
    <div v-else-if="loadError" class="jmz-home-region-error">
      <RegionError :message="loadError" :loading="loading" @retry="loadData(true)" />
    </div>
    <template v-else>
      <section v-for="sec in displayList" :key="sec.id" class="jmz-home-section">
        <div class="jmz-home-section-header">
          <span class="jmz-home-section-title xxx-text">{{ sec.title }}</span>
          <span v-if="sec.type === 'promote' && sec.filter_val" class="jmz-home-more xxx-text" role="link" tabindex="0" @click="goPromoteList(sec.filter_val)" @keyup.enter="goPromoteList(sec.filter_val)">查看更多→</span>
          <span v-else-if="sec.type === 'not_in_category_id' && sec.slug" class="jmz-home-more xxx-text" role="link" tabindex="0" @click="goCategory(sec.slug)" @keyup.enter="goCategory(sec.slug)">查看更多→</span>
          <span v-else-if="sec.type === 'category_id' && sec.slug" class="jmz-home-more xxx-text" role="link" tabindex="0" @click="goCategory(sec.slug)" @keyup.enter="goCategory(sec.slug)">查看更多→</span>
          <span v-else-if="sec.id === '26'" class="jmz-home-more xxx-text" role="link" tabindex="0" @click="goSerial" @keyup.enter="goSerial">查看更多→</span>
        </div>
        <div v-if="!sec.content?.length" class="jmz-home-empty">该分区暂无内容</div>
        <div v-else class="jmz-home-card-row">
          <ComicCard
            v-for="(c, index) in sec.content"
            :key="c.id"
            :comic="c"
            :tone-class="cardToneClass(index)"
            :cover-ready="coverReady(c.id, c.cover)"
            :fetching="false"
            :meta-open="metaOpen"
            :filter-by-author="filterByAuthor"
            :on-cover-load="() => onCoverLoad(c.id)"
            :on-cover-err="(ev) => onCoverErr(ev, c.id)"
          >
          </ComicCard>
        </div>
      </section>
      <n-empty v-if="!displayList.length" description="暂无推荐内容" />
    </template>
    <MetaPageDialog v-model:show="showMeta" :num="metaNum" />
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch, onActivated, inject, nextTick } from 'vue'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import { getJson } from '@/api'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'

const router = useRouter()
const currentPageComics = pageComicsRef('home')

const list = ref<any[]>([])
/** 后端尚未实现的 library/novels 分区不在正式页面露出 */
const displayList = computed(() => (list.value || []).filter((sec: any) => !['library', 'novels'].includes(sec?.type)))
// 「下载全部」只认当前页面正在展示的卡片：本页是分区结构，要把每个分区的 content 汇总
// 并排除隐藏分区、按 id 去重，避免顶栏计数与批量弹窗出现重复/隐藏条目
const homeComics = computed<Comic[]>(() => {
  const seen = new Set<number>()
  const out: Comic[] = []
  for (const sec of displayList.value) {
    if (!Array.isArray(sec?.content)) continue
    for (const c of sec.content) {
      const id = Number(c?.id)
      if (!Number.isFinite(id) || seen.has(id)) continue
      seen.add(id)
      out.push(c)
    }
  }
  return out
})
watch(homeComics, (v) => { if (currentPageComics) currentPageComics.value = v }, { immediate: true })
const loading = ref(true)
const loadError = ref('')
const showMeta = ref(false)
const metaNum = ref(0)
const coverLoaded = reactive<Record<number, boolean>>({})
const coverErrored = reactive<Record<number, boolean>>({})

const dayNames = ['日', '一', '二', '三', '四', '五', '六']

function goSerial() {
  const d = new Date().getDay()
  router.push({ name: 'serial', query: { day: String(d || 7) } })
}

function goPromoteList(id: string) {
  router.push({ name: 'promote-list', query: { id } })
}

function goCategory(slug: string) {
  router.push({ name: 'category', query: { category: slug } })
}

function cardToneClass(index: number): string {
  return `tone-${(index % 4) + 1}`
}

function metaOpen(id: number) {
  metaNum.value = id
  showMeta.value = true
}

function filterByAuthor(name: string, ev: Event) {
  ev?.stopPropagation?.()
  const a = String(name || '').trim()
  if (!a) return
  router.push({ name: 'catalog', query: { author: a, page: '1' } })
}

function onCoverLoad(id: number) {
  coverLoaded[id] = true
}

function onCoverErr(ev: Event, id: number) {
  coverErrored[id] = true
}

function coverReady(id: number, cover?: string): boolean {
  return !!cover && !!coverLoaded[id]
}

function fmtTime(ts: number): string {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function loadData(force = false) {
  if (list.value.length && !force) return
  loading.value = true
  loadError.value = ''
  try {
    const j = await getJson('/promote')
    if (j.ok) {
      list.value = j.list || []
    } else {
      loadError.value = j.msg || j.message || '加载失败'
    }
  } catch (e: any) {
    loadError.value = String(e?.message || e)
  } finally {
    loading.value = false
  }
}

const homeRef = ref<HTMLElement | null>(null)
let _scrollTop = 0

onBeforeRouteLeave((_to, _from, next) => {
  _scrollTop = homeRef.value?.scrollTop || 0
  next()
})

onActivated(() => {
  if (currentPageComics) currentPageComics.value = homeComics.value
  if (!list.value.length) {
    loadData()
  } else {
    nextTick(() => {
      if (homeRef.value) homeRef.value.scrollTop = _scrollTop
    })
  }
})
</script>

<style scoped>
.jmz-home {
  padding: 12px;
  overflow-y: auto;
  flex: 1;
}
.jmz-home-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding: 2px 2px 14px;
  border-bottom: 1px solid var(--jmz-border);
  margin-bottom: 16px;
}
.jmz-home-head-text h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-home-head-text p {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-home-loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 300px;
}
.jmz-home-region-error {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 300px;
}
.jmz-home-section {
  margin-bottom: 24px;
}
.jmz-home-section-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
}
.jmz-home-section-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--jmz-text);
}
.jmz-home-more {
  font-size: 12px;
  color: var(--jmz-text-3);
  cursor: pointer;
  user-select: none;
}
.jmz-home-more:hover {
  color: #7d9bff;
}
.jmz-home-tag {
  font-size: 11px;
  color: var(--jmz-text-3);
  background: var(--jmz-panel-2);
  padding: 2px 8px;
  border-radius: 4px;
}
.jmz-home-placeholder {
  padding: 40px 0;
  text-align: center;
  color: var(--jmz-text-3);
  font-size: 13px;
  border: 1px dashed var(--jmz-border);
  border-radius: 6px;
}
.jmz-home-empty {
  padding: 22px 0;
  text-align: center;
  color: var(--jmz-text-3);
  font-size: 12px;
  border: 1px dashed var(--jmz-border);
  border-radius: 6px;
}
.jmz-home-card-row {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.jmz-home-card-row > :deep(.jmz-card) {
  width: 180px;
  flex-shrink: 0;
}
</style>
