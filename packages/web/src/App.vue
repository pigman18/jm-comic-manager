<template>
  <n-config-provider :locale="zhCN" :date-locale="dateZhCN" :theme="darkTheme" :theme-overrides="themeOverrides">
    <n-global-style />
    <n-message-provider>
      <n-dialog-provider>
      <div id="jm-app-root" :class="{ 'jmz-setup-mode': isSetup }">
        <aside class="jmz-sidebar" v-if="!isDetail && !isSetup">
          <div class="jmz-sidebar-head">
            <div class="jmz-app-logo">JM</div>
            <span class="jmz-app-title">漫画管理器</span>
            <span class="jmz-sidebar-version">v{{ appVersion }}</span>
          </div>
          <nav class="jmz-sidebar-nav">
            <div class="jmz-nav-group">本地</div>
            <router-link :to="{ name: 'catalog' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'catalog' }">
              <n-icon class="jmz-nav-icon" :component="FolderOutline" />
              <span>本地管理</span>
            </router-link>
            <router-link :to="{ name: 'favorites' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'favorites' }">
              <n-icon class="jmz-nav-icon" :component="StarOutline" />
              <span>收藏列表</span>
            </router-link>
            <router-link :to="{ name: 'history' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'history' }">
              <n-icon class="jmz-nav-icon" :component="TimeOutline" />
              <span>阅读历史</span>
            </router-link>
            <div class="jmz-nav-group">主站</div>
            <router-link :to="{ name: 'home' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'home' }">
              <n-icon class="jmz-nav-icon" :component="HomeOutline" />
              <span>主站首页</span>
            </router-link>
            <router-link :to="{ name: 'search' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'search' }">
              <n-icon class="jmz-nav-icon" :component="SearchOutline" />
              <span>漫画搜索</span>
            </router-link>
            <router-link :to="{ name: 'latest' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'latest' }">
              <n-icon class="jmz-nav-icon" :component="SparklesOutline" />
              <span>最新发布</span>
            </router-link>
            <router-link :to="{ name: 'category' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'category' }">
              <n-icon class="jmz-nav-icon" :component="PricetagsOutline" />
              <span>分类排行</span>
            </router-link>
            <router-link :to="{ name: 'promote-list' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'promote-list' }">
              <n-icon class="jmz-nav-icon" :component="MegaphoneOutline" />
              <span>推广列表</span>
            </router-link>
            <router-link :to="{ name: 'serial' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'serial' }">
              <n-icon class="jmz-nav-icon" :component="CalendarNumberOutline" />
              <span>每日连载</span>
            </router-link>
            <router-link :to="{ name: 'week' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'week' }">
              <n-icon class="jmz-nav-icon" :component="CalendarOutline" />
              <span>每周必看</span>
            </router-link>
            <router-link :to="{ name: 'forum' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'forum' }">
              <n-icon class="jmz-nav-icon" :component="ChatbubbleEllipsesOutline" />
              <span>评论区</span>
            </router-link>
            <div class="jmz-nav-group">智能</div>
            <router-link :to="{ name: 'ai' }" class="jmz-nav-item" :class="{ 'jmz-nav-item--active': route.name === 'ai' }">
              <n-icon class="jmz-nav-icon" :component="SparklesOutline" />
              <span>AI 助手</span>
            </router-link>
          </nav>
          <div class="jmz-sidebar-foot">
            <UserBar @logout="onUserLogout" />
          </div>
        </aside>
        <div class="jmz-main-area">
          <header class="jmz-app-header" v-if="!isSetup">
            <div class="jmz-header-left">
              <n-button text size="small" class="jmz-app-back" v-if="isDetail" @click="backToCatalog">
                <template #icon><n-icon :component="ArrowBack" /></template>
                返回
              </n-button>
              <span class="jmz-header-title">{{ pageTitle }}</span>
              <template v-if="!isDetail && route.name === 'catalog'">
                <div class="jmz-header-sync-group">
                  <n-button size="tiny" quaternary @click="syncApi('rebuild-cache')" :loading="rebuildBusy" :disabled="rebuildBusy" title="重建本地元数据缓存">
                    <template #icon><n-icon :component="RefreshOutline" /></template>
                    <span class="jmz-header-btn-label">重建缓存</span>
                  </n-button>
                  <n-button size="tiny" quaternary @click="syncApi('local2db')" :disabled="store.syncLocalToDb.busy" :loading="store.syncLocalToDb.busy" title="扫描 dataDir/info/*.json 写入数据库，不删除本地文件">
                    <template #icon><n-icon :component="CloudUploadOutline" /></template>
                    <span class="jmz-header-btn-label">扫描本地入库</span>
                  </n-button>
                  <n-button size="tiny" quaternary @click="syncApi('db2local')" :disabled="store.syncDbToLocal.busy" :loading="store.syncDbToLocal.busy" title="把数据库元数据导出为 info/*.json，不删除数据库与漫画文件">
                    <template #icon><n-icon :component="CloudDownloadOutline" /></template>
                    <span class="jmz-header-btn-label">导出元数据</span>
                  </n-button>
                  <span class="jmz-header-sync-progress" v-if="store.syncLocalToDb.busy || store.syncLocalToDb.complete > 0">
                    <b>扫描入库</b> {{ store.syncLocalToDb.complete }}/{{ store.syncLocalToDb.total || '—' }}
                  </span>
                  <span class="jmz-header-sync-progress" v-if="store.syncDbToLocal.busy || store.syncDbToLocal.complete > 0">
                    <b>导出元数据</b> {{ store.syncDbToLocal.complete }}/{{ store.syncDbToLocal.total || '—' }}
                  </span>
                </div>
              </template>
            </div>
            <div class="jmz-header-right">
              <AutomationTaskIndicator />
              <template v-if="!isDetail">
                <div class="jmz-header-divider" />
                <div class="jmz-header-actions">
                  <n-button text size="small" class="jmz-header-btn" @click="showBatchDownload = true" v-if="downloadableComics.length > 0" title="批量下载当前页未收录作品">
                    <template #icon><n-icon :component="DownloadOutline" /></template>
                    <span class="jmz-header-btn-label">下载全部 <em class="jmz-header-count">本页 {{ downloadableComics.length }}</em></span>
                  </n-button>
                  <n-popover trigger="hover" placement="bottom" :width="180" :disabled="!harmonyEnabled">
                    <template #trigger>
                      <n-button text size="small" class="jmz-header-btn" @click="toggleHarmony" :title="harmonyEnabled ? '和谐模式已开启' : '和谐模式已关闭'">
                        <template #icon><n-icon :component="harmonyEnabled ? EyeOutline : EyeOffOutline" :color="harmonyEnabled ? '#34d399' : undefined" /></template>
                        <span class="jmz-header-btn-label" :style="harmonyEnabled ? { color: '#34d399' } : {}">和谐模式</span>
                      </n-button>
                    </template>
                    <div class="jmz-harmony-mode">
                      <span class="jmz-ht-label">替换方式</span>
                      <div class="jmz-hm-row">
                        <span>彩色马赛克</span>
                        <n-switch size="small" :value="harmonyUseCover" @update:value="onHarmonyModeChange" />
                        <span>封面图</span>
                      </div>
                    </div>
                    <div class="jmz-harmony-threshold" v-if="!harmonyUseCover">
                      <span class="jmz-ht-label">和谐阈值: {{ harmonyThreshold }}</span>
                      <n-slider v-model:value="harmonyThreshold" :min="1" :max="100" :step="1" @update:value="onThresholdChange" />
                    </div>
                  </n-popover>
                  <n-button text size="small" class="jmz-header-btn" @click="doSign" :loading="signLoading" title="每日签到">
                    <template #icon><n-icon :component="CalendarOutline" /></template>
                    <span class="jmz-header-btn-label">每日签到</span>
                  </n-button>
                  <n-button text size="small" class="jmz-header-btn" @click="openTasks" title="下载任务">
                    <template #icon><n-icon :component="ListOutline" /></template>
                    <span class="jmz-header-btn-label">下载任务</span>
                    <span v-if="live.queueCount > 0" class="jmz-task-badge">{{ live.queueCount }}</span>
                  </n-button>
                </div>
              </template>
              <template v-else>
                <div class="jmz-header-actions">
                  <n-button text size="small" class="jmz-header-btn" @click="openTasks" title="下载任务">
                    <template #icon><n-icon :component="ListOutline" /></template>
                    <span class="jmz-header-btn-label">下载任务</span>
                    <span v-if="live.queueCount > 0" class="jmz-task-badge">{{ live.queueCount }}</span>
                  </n-button>
                </div>
              </template>
              <n-button text size="small" class="jmz-header-btn" @click="showSettings = true" title="设置">
                <template #icon><n-icon :component="SettingsOutline" /></template>
                <span class="jmz-header-btn-label">设置</span>
              </n-button>
            </div>
          </header>
          <main class="jmz-app-main">
            <router-view v-slot="{ Component }">
              <keep-alive :include="['CatalogPage', 'HomePage', 'SearchPage', 'WeekPage', 'CategoryPage', 'SerialPage', 'PromoteListPage', 'ForumPage', 'LatestPage', 'FavoritesPage', 'HistoryPage', 'AIPage']">
                <component :is="Component" />
              </keep-alive>
            </router-view>
          </main>
        </div>
        <LoginDialog v-model:show="showLoginDialog" @login-success="onLoginSuccess" />
        <TaskManagerDialog v-model:show="showTasks" @open-settings="openSettingsFromTasks" />
        <BatchDownloadDialog v-model:show="showBatchDownload" :comics="downloadableComics" />
        <SettingsDialog v-model:show="showSettings" :tab="settingsTab" />
        <AutomationTaskDrawer />
        <AutomationRunsDialog />
      </div>
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<script setup lang="ts">
import { ref, computed, watch, provide, onMounted, onUnmounted, nextTick } from 'vue'
import { zhCN, dateZhCN, darkTheme, createDiscreteApi } from 'naive-ui'
import { ArrowBack, CloudUploadOutline, CloudDownloadOutline, ListOutline, DownloadOutline, CalendarOutline, EyeOffOutline, EyeOutline, RefreshOutline, FolderOutline, StarOutline, TimeOutline, HomeOutline, SearchOutline, SparklesOutline, PricetagsOutline, MegaphoneOutline, CalendarNumberOutline, ChatbubbleEllipsesOutline, SettingsOutline } from '@vicons/ionicons5'
import { useRoute, useRouter } from 'vue-router'
import { useJmLiveStore } from '@/stores/jmLive'
import { useJmTasksStore } from '@/stores/jmTasks'
import { useAutomationStore } from '@/stores/automation'
import { useIngestStore } from '@/stores/ingest'
import { useUserStore } from '@/stores/user'
import { API } from '@/constants'
import { getJson, postJson, putJson } from '@/api'
import type { Comic } from '@/types'
import TaskManagerDialog from '@/components/task-manager/TaskManagerDialog.vue'
import { createHarmonyDataUrl } from '@/utils/harmony'
import BatchDownloadDialog from '@/components/BatchDownloadDialog.vue'
import LoginDialog from '@/components/LoginDialog.vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import AutomationTaskIndicator from '@/components/automation/AutomationTaskIndicator.vue'
import AutomationTaskDrawer from '@/components/automation/AutomationTaskDrawer.vue'
import AutomationRunsDialog from '@/components/automation/AutomationRunsDialog.vue'
import UserBar from '@/components/UserBar.vue'
import { peekCatalogReturnQuery } from '@/utils/catalogReturn'
import { comicsOfRoute } from '@/utils/pageComics'

import coverDefaultImg from '@/assets/icons/cover_default.jpg'

const route = useRoute()
const router = useRouter()
const appVersion = __APP_VERSION__
const store = useJmLiveStore()
const live = useJmLiveStore()
const tasksStore = useJmTasksStore()
const automationStore = useAutomationStore()
const ingestStore = useIngestStore()
const showTasks = ref(false)
const showLoginDialog = ref(false)
const showSettings = ref(false)
const rebuildBusy = ref(false)
const isDetail = computed(() => route.name === 'detail')
const isSetup = computed(() => route.name === 'setup')
const userStore = useUserStore()
const pageTitle = computed(() => {
  const map: Record<string, string> = {
    catalog: '本地管理',
    home: '主站首页',
    search: '漫画搜索',
    week: '每周必看',
    category: '分类排行',
    serial: '每日连载',
    'promote-list': '推广列表',
    forum: '评论区',
    latest: '最新发布',
    favorites: '收藏列表',
    history: '阅读历史',
    ai: 'AI 助手',
    detail: '漫画详情',
    meta: '漫画元数据',
  }
  return map[String(route.name)] || ''
})
provide('jmzOpenTasks', () => { showTasks.value = true })
const settingsTab = ref('basic')
provide('jmzOpenSettings', (tab?: string) => {
  settingsTab.value = tab || 'basic'
  showSettings.value = true
})
function openSettingsFromTasks() {
  showTasks.value = false
  showSettings.value = true
}
provide('sendWs', (msg: string) => { try { ws?.send(msg) } catch {} })

const comicsForRoute = computed(() => comicsOfRoute(route.name))
const downloadableComics = computed(() => comicsForRoute.value.filter(c => !c.canRead))
const showBatchDownload = ref(false)

const harmonyEnabled = ref(localStorage.getItem('harmonyEnabled') === 'true')
provide('harmonyEnabled', harmonyEnabled)
const harmonyThreshold = ref(Number(localStorage.getItem('harmonyThreshold')) || 50)
provide('harmonyThreshold', harmonyThreshold)
const harmonyUseCover = ref(localStorage.getItem('harmonyUseCover') === 'true')
provide('harmonyUseCover', harmonyUseCover)
provide('applyHarmony', applyHarmony)
provide('harmonyText', (text: string) => harmonyText(text))
watch(harmonyEnabled, (v) => {
  localStorage.setItem('harmonyEnabled', String(v))
  applyHarmony()
})
watch(harmonyUseCover, () => {
  localStorage.setItem('harmonyUseCover', String(harmonyUseCover.value))
  if (harmonyEnabled.value) {
    reProcessHarmony()
    nextTick(applyHarmony)
  }
})
watch(comicsForRoute, () => {
  if (harmonyEnabled.value) nextTick(applyHarmony)
})
watch(() => route.name, () => {
  if (harmonyEnabled.value) nextTick(applyHarmony)
})

/** 和谐模式：服务器文本统一显示为 **（仅改 DOM 显示，原始数据保留供筛选等逻辑使用） */
function harmonyText(text: string): string {
  return text && text.trim() ? '**' : text
}
function maskTextEl(el: Element) {
  if (!(el instanceof HTMLElement)) return
  const cur = el.textContent || ''
  // 内容已重新渲染（非 **）时刷新原始值，保证关闭和谐后能恢复最新文本
  if (cur !== '**') el.dataset.orig = cur
  const next = harmonyText(el.dataset.orig || '')
  if (cur === next) return
  el.textContent = next
}
let _harmonyObserver: MutationObserver | null = null

function applyHarmony() {
  document.documentElement.classList.toggle('harmonize', harmonyEnabled.value)
  if (harmonyEnabled.value) {
    document.querySelectorAll('.xxx-text').forEach(maskTextEl)
    processImages(document.querySelectorAll('.xxx-img'))
    if (!_harmonyObserver) {
      _harmonyObserver = new MutationObserver(muts => {
        for (const m of muts) {
          // 弹窗会被 teleport 到 body，图片 src 也可能后置更新，统一按 src 变化处理
          if (m.type === 'attributes') {
            const t = m.target
            if (t instanceof HTMLImageElement && t.matches('.xxx-img')) tryProcessImg(t)
            continue
          }
          for (const n of m.addedNodes) {
            if (n instanceof HTMLImageElement && n.matches('.xxx-img')) { tryProcessImg(n); continue }
            if (n instanceof Element) {
              if (n.matches('.xxx-text')) maskTextEl(n)
              n.querySelectorAll('.xxx-text').forEach(maskTextEl)
              const imgs = n.querySelectorAll('.xxx-img'); if (imgs.length) processImages(imgs)
            }
          }
        }
      })
      // 监听整个 body：n-modal 等组件会 teleport 到 body，只监听 #jm-app-root 会漏掉弹窗内的封面
      _harmonyObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
      })
    }
  } else {
    if (_harmonyObserver) { _harmonyObserver.disconnect(); _harmonyObserver = null }
    document.querySelectorAll('.xxx-text').forEach(el => {
      if (!(el instanceof HTMLElement)) return
      if (el.dataset.orig) el.textContent = el.dataset.orig
    })
    document.querySelectorAll('.xxx-img').forEach(el => {
      if (!(el instanceof HTMLImageElement)) return
      delete el.dataset._harmonyPending
      delete el.dataset.harmonyReady
      if (el.dataset._harmonyOrig) {
        el.src = el.dataset._harmonyOrig
        delete el.dataset._harmonySrc
        delete el.dataset._harmonyOrig
      }
    })
  }
}

function tryProcessImg(el: HTMLImageElement) {
  if (el.dataset._harmonyPending) return
  if (el.src === el.dataset._harmonySrc) return
  if (el.complete && el.naturalWidth > 0) {
    tryApplyHarmonyImg(el, el.src)
    return
  }
  el.dataset._harmonyPending = '1'
  el.addEventListener('load', () => {
    delete el.dataset._harmonyPending
    if (!harmonyEnabled.value) return
    tryApplyHarmonyImg(el, el.src)
  }, { once: true })
}

function processImages(list: NodeListOf<Element> | NodeListOf<HTMLImageElement>) {
  list.forEach(el => {
    if (!(el instanceof HTMLImageElement)) return
    tryProcessImg(el)
  })
}

function reProcessHarmony() {
  document.querySelectorAll('.xxx-img').forEach(el => {
    if (!(el instanceof HTMLImageElement)) return
    delete el.dataset._harmonySrc
    delete el.dataset.harmonyReady
    delete el.dataset._harmonyPending
    if (el.dataset._harmonyOrig) {
      el.src = el.dataset._harmonyOrig
    }
  })
}

function tryApplyHarmonyImg(img: HTMLImageElement, origSrc: string) {
  delete img.dataset._harmonyPending
  // 记录原图地址；已是和谐结果时不要覆盖（避免把占位图当成原图）
  if (origSrc !== img.dataset._harmonySrc) img.dataset._harmonyOrig = origSrc
  // 统一用赋值后的绝对地址写入 _harmonySrc：coverDefaultImg 是相对路径，
  // 直接拿相对路径与 img.src（绝对地址）比较会永远不相等，导致 MutationObserver 无限重处理
  const applySrc = (url: string) => {
    img.src = url
    img.dataset._harmonySrc = img.src
  }
  try {
    if (harmonyUseCover.value) {
      applySrc(coverDefaultImg)
    } else {
      const dw = parseInt(img.getAttribute('width') || '240', 10)
      const dh = parseInt(img.getAttribute('height') || '320', 10)
      applySrc(createHarmonyDataUrl(img, dw, dh, harmonyThreshold.value))
    }
  } catch {
    // 画布处理失败（如跨域图片污染画布）时退回占位图，绝不把原图露出来
    applySrc(coverDefaultImg)
  }
  img.dataset.harmonyReady = '1'
}

const signLoading = ref(false)
async function doSign() {
  signLoading.value = true
  try {
    const j = await postJson('/account/sign')
    if (j.ok) message.success(j.msg || '签到成功')
    else message.error(j.msg || j.message || '签到失败')
  } catch (e: any) {
    message.error(e.message || '签到失败')
  } finally {
    signLoading.value = false
  }
}

function openTasks() { showTasks.value = true }
function backToCatalog() {
  if (route.query.from === 'search') {
    router.push({ name: 'search' })
  } else if (route.query.from === 'week') {
    router.push({ name: 'week' })
  } else if (route.query.from === 'category') {
    router.push({ name: 'category' })
  } else if (route.query.from === 'serial') {
    router.push({ name: 'serial' })
  } else if (route.query.from === 'latest') {
    router.push({ name: 'latest' })
  } else {
    router.push({ name: 'catalog', query: peekCatalogReturnQuery() })
  }
}
async function syncApi(dir: 'local2db' | 'db2local' | 'rebuild-cache') {
  if (dir === 'rebuild-cache') {
    rebuildBusy.value = true
  } else {
    const isL2d = dir === 'local2db'
    const action = await dialog.warning({
      title: isL2d ? '扫描本地入库？' : '导出元数据到本地？',
      content: isL2d
        ? '将扫描 dataDir/info/*.json，把本地元数据写入数据库；不会删除任何本地文件。数据量大时可能需要一段时间。'
        : '将把数据库中的元数据导出为 dataDir/info/*.json；不会删除数据库或漫画文件。',
      positiveText: isL2d ? '开始扫描' : '开始导出',
      negativeText: '取消',
    })
    if (action !== 'positive') return
  }
  try {
    const j = await postJson(`/sync/${dir}`)
    if (!j?.ok) throw new Error(j?.message || j?.msg || '操作失败')
    const count = Number(j.count) || 0
    if (dir === 'rebuild-cache') {
      message.success('缓存重建完成')
    } else if (dir === 'local2db') {
      message.success(`扫描完成，已导入 ${count} 个本地记录`)
      live.bumpDataVersion()
    } else {
      message.success(`导出完成，共 ${count} 条元数据`)
      live.bumpDataVersion()
    }
  } catch (e: any) {
    message.error(e?.message || String(e) || '同步失败')
  } finally {
    if (dir === 'rebuild-cache') rebuildBusy.value = false
  }
}

const themeOverrides = {
  common: {
    primaryColor: '#4f7cff',
    primaryColorHover: '#6b93ff',
    primaryColorPressed: '#3f6ae8',
    borderRadius: '10px',
    borderRadiusSmall: '6px',
    textColorBase: '#e9ebf0',
    textColor1: '#e9ebf0',
    textColor2: '#9aa0ae',
    textColor3: '#6a707d',
    borderColor: '#23262e',
    dividerColor: '#23262e',
    bodyColor: '#0a0b0e',
    cardColor: '#12141a',
    modalColor: '#12141a',
    popoverColor: '#171a21',
    tableColor: '#12141a',
    inputColor: '#0c0e12',
  },
  Card: {
    borderRadius: '14px',
    color: '#12141a',
    borderColor: '#23262e',
    titleFontSizeMedium: '14px',
    paddingMedium: '18px 20px',
    headerPadding: '16px 20px',
    footerPadding: '14px 20px',
  },
  Dialog: {
    borderRadius: '14px',
    color: '#12141a',
    titleFontSize: '14px',
    padding: '18px 20px',
  },
  Button: {
    borderRadiusTiny: '6px',
    borderRadiusSmall: '6px',
    borderRadiusMedium: '10px',
    borderRadiusLarge: '10px',
    color: '#0c0e12',
    colorHover: '#171a21',
    colorPressed: '#1e222b',
    colorFocus: '#171a21',
    textColor: '#c3c8d4',
    textColorHover: '#ffffff',
    textColorPressed: '#ffffff',
    textColorFocus: '#ffffff',
    textColorDisabled: '#6a707d',
    border: '1px solid #23262e',
    borderHover: '1px solid #333844',
    borderPressed: '1px solid #434a58',
    borderFocus: '1px solid #333844',
    borderDisabled: '1px solid #23262e',
    colorPrimary: 'transparent',
    colorHoverPrimary: 'rgba(79, 124, 255, 0.12)',
    colorPressedPrimary: 'rgba(79, 124, 255, 0.18)',
    colorFocusPrimary: 'rgba(79, 124, 255, 0.12)',
    textColorPrimary: '#7d9bff',
    textColorHoverPrimary: '#ffffff',
    textColorPressedPrimary: '#ffffff',
    textColorFocusPrimary: '#ffffff',
    borderPrimary: '1px solid #4f7cff',
    borderHoverPrimary: '1px solid #6b93ff',
    borderPressedPrimary: '1px solid #3f6ae8',
    borderFocusPrimary: '1px solid #4f7cff',
  },
  Input: {
    color: '#0c0e12',
    colorFocus: '#0c0e12',
    border: '1px solid #23262e',
    borderHover: '1px solid #333844',
    borderFocus: '1px solid #4f7cff',
    boxShadowFocus: '0 0 0 3px rgba(79, 124, 255, 0.14)',
    textColor: '#e9ebf0',
    placeholderColor: '#6a707d',
    caretColor: '#4f7cff',
    borderRadius: '10px',
  },
  Select: {
    peers: {
      InternalSelection: {
        color: '#0c0e12',
        colorActive: '#0c0e12',
        border: '1px solid #23262e',
        borderHover: '1px solid #333844',
        borderActive: '1px solid #4f7cff',
        borderFocus: '1px solid #4f7cff',
        boxShadowFocus: '0 0 0 3px rgba(79, 124, 255, 0.14)',
        boxShadowActive: '0 0 0 3px rgba(79, 124, 255, 0.12)',
        textColor: '#e9ebf0',
        placeholderColor: '#6a707d',
        arrowColor: '#9aa0ae',
        borderRadius: '10px',
      },
    },
  },
  Pagination: {
    itemBorderRadius: '7px',
    itemColor: 'transparent',
    itemColorHover: 'rgba(255, 255, 255, 0.04)',
    itemColorActive: 'rgba(79, 124, 255, 0.10)',
    itemTextColor: '#9aa0ae',
    itemTextColorHover: '#e9ebf0',
    itemTextColorActive: '#7d9bff',
    itemTextColorActiveHover: '#ffffff',
    itemBorder: '1px solid #23262e',
    itemBorderHover: '1px solid #333844',
    itemBorderActive: '1px solid #4f7cff',
  },
}

const { message, dialog } = createDiscreteApi(['message', 'dialog'], {
  configProviderProps: { theme: darkTheme, themeOverrides },
})

let ws: WebSocket | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = location.host
  const url = `${proto}//${host}${API}/ws`
  ws = new WebSocket(url)

  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data)
      // 旧协议（同步等）→ jmLive
      store.ingestWsPayload(msg)
      // task-manager 协议 → jmTasks
      if (msg.type && ['init','added','removed','progress','completed','error','paused','started'].includes(msg.type)) {
        tasksStore.handleWsMessage(msg)
      }
      // 自动化任务快照 → automation store
      if (msg.type === 'automation') automationStore.ingestWs(msg)
      // 作品入库快照 → ingest store
      if (msg.type === 'ingest') ingestStore.ingestWs(msg)
    } catch { /* ignore */ }
  }

  ws.onclose = () => {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null }
    ws = null
    reconnectTimer = setTimeout(connectWs, 3000)
  }

  ws.onopen = () => {
    if (pingTimer) clearInterval(pingTimer)
    // 重连后刷新任务列表，防止错过 completed/error 等状态
    try { ws.send(JSON.stringify({ type: 'list' })) } catch { /* ignore */ }
    pingTimer = setInterval(() => {
      try { ws?.send(JSON.stringify({ type: 'ping' })) } catch { /* ignore */ }
    }, 15000)
  }
}

function toggleHarmony() {
  const next = !harmonyEnabled.value
  harmonyEnabled.value = next
  putJson('/settings', { bundleConfig: { harmony: next, harmonyThreshold: harmonyThreshold.value, harmonyUseCover: harmonyUseCover.value } }).catch(() => {})
}

function onHarmonyModeChange(v: boolean) {
  harmonyUseCover.value = v
  putJson('/settings', { bundleConfig: { harmonyUseCover: v } }).catch(() => {})
}

function onThresholdChange(val: number) {
  localStorage.setItem('harmonyThreshold', String(val))
  putJson('/settings', { bundleConfig: { harmonyThreshold: val } }).catch(() => {})
  reProcessHarmony()
  nextTick(applyHarmony)
}

function onUserLogout() {
  showLoginDialog.value = true
}

function onLoginSuccess() {
  showLoginDialog.value = false
}

onMounted(async () => {
  connectWs()
  automationStore.load()
  ingestStore.load()

  // 首启引导：未完成配置时跳转到 /setup（setup 页自身不再重复跳转）
  try {
    const cfg = await getJson('/config')
    if (cfg.ok && !cfg.setupCompleted && route.name !== 'setup') {
      router.replace({ name: 'setup' })
      return
    }
    if (cfg.ok && cfg.setupCompleted && route.name === 'setup') {
      router.replace({ name: 'catalog' })
    }
  } catch { /* 后端未就绪时忽略，按正常流程继续 */ }

  await userStore.checkSession()
  if (!userStore.loggedIn) {
    showLoginDialog.value = true
  }
  ;(window as any).__showSettingsModal = () => { showSettings.value = true }
  ;(window as any).__showTasksModal = () => { showTasks.value = true }
  // 开发调试默认只开和谐模式（图片正常显示，不置空）；生产按用户配置
  if (import.meta.env.DEV) harmonyEnabled.value = true
  try {
    const j = await getJson('/settings')
    if (j.ok && j.bundleConfig) {
      if (!import.meta.env.DEV && j.bundleConfig.harmony) harmonyEnabled.value = true
      if (j.bundleConfig.harmonyThreshold != null) harmonyThreshold.value = j.bundleConfig.harmonyThreshold
      if (j.bundleConfig.harmonyUseCover != null) harmonyUseCover.value = j.bundleConfig.harmonyUseCover
    }
  } catch {}
  if (harmonyEnabled.value) nextTick(applyHarmony)
})

onUnmounted(() => {
  if (pingTimer) clearInterval(pingTimer)
  if (reconnectTimer) clearTimeout(reconnectTimer)
  ws?.close()
  if (_harmonyObserver) _harmonyObserver.disconnect()
})
</script>

<style>
#jm-app-root {
  height: 100vh;
  display: flex;
}

/* 首启引导：铺满整屏，不显示侧边栏与顶栏 */
#jm-app-root.jmz-setup-mode .jmz-main-area {
  width: 100%;
}

.jmz-sidebar {
  width: 196px;
  flex-shrink: 0;
  background: #0d0f13;
  border-right: 1px solid var(--jmz-border);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  z-index: 100;
}

.jmz-sidebar-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 16px;
  /* 与右侧 .jmz-app-header 同高（50px），让两条底边线在同一水平线上接成十字 */
  height: 50px;
  border-bottom: 1px solid var(--jmz-border);
  flex-shrink: 0;
}

.jmz-app-logo {
  width: 26px;
  height: 26px;
  border-radius: 7px;
  flex-shrink: 0;
  background: linear-gradient(140deg, #4f7cff, #7d5bff);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 800;
  color: #fff;
  letter-spacing: -0.02em;
}
.jmz-app-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--jmz-text);
  letter-spacing: -0.01em;
}
.jmz-sidebar-version {
  margin-left: 2px;
  font-size: 11px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.jmz-sidebar-nav {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 6px 0 8px;
  overflow-y: auto;
}

.jmz-nav-group {
  font-size: 10px;
  font-weight: 600;
  color: var(--jmz-text-3);
  letter-spacing: 0.1em;
  padding: 12px 16px 6px;
  user-select: none;
}

.jmz-nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  margin: 0 10px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--jmz-text-2);
  text-decoration: none;
  transition: background 0.14s ease, color 0.14s ease;
  cursor: pointer;
}
.jmz-nav-item:hover {
  color: var(--jmz-text);
  background: rgba(255, 255, 255, 0.04);
}
.jmz-nav-item--active {
  color: #ffffff;
  background: rgba(79, 124, 255, 0.13);
  font-weight: 600;
}
.jmz-nav-item--active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
  width: 2px;
  border-radius: 0 2px 2px 0;
  background: var(--jmz-accent);
}
.jmz-nav-item--active .jmz-nav-icon {
  color: var(--jmz-accent-soft);
}

.jmz-nav-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  font-size: 16px;
  opacity: 0.92;
}

.jmz-sidebar-foot {
  padding: 12px;
  border-top: 1px solid var(--jmz-border);
}

.jmz-main-area {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.jmz-app-header {
  display: flex;
  align-items: center;
  padding: 0 18px;
  height: 50px;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 50;
  background: #0a0b0e;
  border-bottom: 1px solid var(--jmz-border);
  gap: 12px;
}

.jmz-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.jmz-header-title {
  font-size: 14px;
  font-weight: 600;
  color: #e6e7ea;
  white-space: nowrap;
}
.jmz-header-divider {
  width: 1px;
  height: 20px;
  background: #26282d;
  flex-shrink: 0;
}
.jmz-header-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.jmz-header-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  margin-left: auto;
}

.jmz-app-version {
  font-size: 11px;
  color: var(--jmz-text-3);
  padding: 0 4px;
  font-variant-numeric: tabular-nums;
  user-select: none;
  white-space: nowrap;
  cursor: default;
}

.jmz-header-btn {
  color: var(--jmz-text-2) !important;
  padding: 0 9px !important;
  font-size: 12px !important;
  height: 28px !important;
  border-radius: 7px !important;
}
.jmz-header-btn:hover {
  color: var(--jmz-text) !important;
  background: rgba(255, 255, 255, 0.05) !important;
}

.jmz-header-sync-group {
  display: flex;
  align-items: center;
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  overflow: hidden;
}
.jmz-header-sync-group .n-button {
  font-size: 11px !important;
  height: 28px !important;
  border-radius: 0 !important;
}
.jmz-header-sync-group .n-button + .n-button {
  border-left: 1px solid var(--jmz-border);
}

.jmz-header-sync-progress {
  font-size: 11px;
  color: var(--jmz-text-3);
  padding: 0 8px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.jmz-app-back {
  color: var(--jmz-text-2) !important;
}
.jmz-app-back:hover {
  color: var(--jmz-text) !important;
}

.jmz-header-count {
  margin-left: 3px;
  font-style: normal;
  font-size: 10px;
  color: var(--jmz-text-3);
  font-weight: 500;
}
.jmz-task-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 5px;
  background: var(--jmz-accent);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  margin-left: 2px;
}

.jmz-app-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-harmony-checkbox {
  display: flex;
  align-items: center;
  margin: 0;
}
.jmz-harmony-checkbox .n-checkbox__label {
  font-size: 12px !important;
  color: #8f939c !important;
}

.harmonize img.xxx-img {
  opacity: 0 !important;
}
.jmz-harmony-mode {
  padding: 4px 0;
}
.jmz-hm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #8f939c;
}
.jmz-harmony-threshold {
  padding: 4px 0;
}
.jmz-ht-label {
  font-size: 12px;
  color: #c4c4d6;
  margin-bottom: 6px;
  display: block;
}
.harmonize img.xxx-img[data-harmony-ready] {
  opacity: 1 !important;
}

/* === shared card + grid + skeleton === */
.jmz-card {
  width: 100%;
  min-width: 0;
  max-width: none;
  display: flex;
  flex-direction: column;
  border-radius: var(--jmz-radius);
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  overflow: hidden;
  cursor: pointer;
  outline: none;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease,
    box-shadow 0.16s ease;
}
.jmz-card:hover,
.jmz-card:focus-visible {
  background: var(--jmz-panel-2);
  border-color: var(--jmz-border-hi);
  transform: translateY(-2px);
  box-shadow: var(--jmz-shadow-2);
}
.jmz-card-grid {
  display: grid;
  /* 自适应列宽，保证 800 宽窗口下卡片不被压扁 */
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 14px;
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
  border-radius: var(--jmz-radius) var(--jmz-radius) 0 0;
}
.jmz-skel-lines {
  height: 72px;
  margin: 12px 14px 14px;
  border-radius: var(--jmz-radius-sm);
  background: #171a21;
}
@keyframes jmz-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}

/* 顶栏在 900~1100px 会出现"文字没隐藏又放不下"的死亡区间，撑出横向滚动条；
   提前收成图标模式，按钮全部保留，仅隐藏文字、保留悬停提示 */
@media (max-width: 1100px) {
  .jmz-header-btn-label,
  .jmz-header-sync-progress,
  .jmz-app-version {
    display: none;
  }
}

@media (max-width: 900px) {
  .jmz-sidebar {
    width: 52px;
  }
  .jmz-sidebar-head {
    justify-content: center;
    padding: 0;
  }
  .jmz-sidebar-head .jmz-app-title,
  .jmz-nav-group,
  .jmz-nav-item span:last-child {
    display: none;
  }
  .jmz-nav-item {
    justify-content: center;
    margin: 0 6px;
    padding: 0;
  }
  .jmz-nav-icon {
    width: 16px;
  }
  .jmz-header-btn-label,
  .jmz-header-sync-progress,
  .jmz-app-version {
    display: none;
  }
  .jmz-app-header {
    gap: 6px;
  }
  .jmz-sidebar-foot {
    padding: 10px 8px;
  }
  .jmz-sbar-info,
  .jmz-sidebar .jmz-sbar-exp-labels {
    display: none;
  }
  .jmz-sbar-top {
    justify-content: center;
  }
}
</style>
