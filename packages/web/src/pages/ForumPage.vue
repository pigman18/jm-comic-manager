<template>
  <div class="jmz-page jmz-serial-page">
    <div class="jmz-forum-layout">
      <div class="jmz-forum-col">
    <div class="jmz-serial-header">
      <section class="jmz-panel jmz-panel--pad">
        <div class="jmt-cmt-form">
          <div class="jmt-cmt-input-wrap">
            <n-input v-model:value="commentText" type="textarea"
              placeholder="发表闲聊评论"
              :disabled="postingComment"
              :autosize="{ minRows: 3, maxRows: 5 }" />
            <n-popover trigger="click" placement="bottom-end">
              <template #trigger>
                <n-button quaternary size="tiny" class="jmt-cmt-emoji-btn">
                  <template #icon><n-icon :component="HappyOutline" size="18" /></template>
                </n-button>
              </template>
              <div class="jmt-cmt-emoji-grid">
                <img v-for="e in emojis" :key="e" :src="emojiImageUrl(e)"
                  :alt="e" class="jmt-cmt-emoji-item" @click="insertEmoji(e)" />
              </div>
            </n-popover>
          </div>
          <div class="jmt-cmt-form-actions">
            <n-button size="tiny" type="primary"
              :disabled="!commentText.trim()"
              :loading="postingComment"
              @click="postComment">发表</n-button>
          </div>
        </div>
      </section>
      <section class="jmz-panel jmz-panel--pad jmz-forum-bar">
        <div class="jmz-forum-modes">
          <button
            v-for="m in modeOptions"
            :key="m.value"
            class="jmz-forum-mode-btn"
            :class="{ 'jmz-forum-mode-btn--active': m.value === activeMode }"
            :disabled="loading"
            @click="onModeClick(m.value)"
          >{{ m.label }}</button>
        </div>
        <div class="jmz-forum-filter-chips jmz-quick-filters">
          <span class="jmz-quick-filter-label">本页快速筛选</span>
          <button type="button" class="jmz-quick-filter" :class="{ 'is-active': !onlySpoiler && !onlyLinked }" @click="clearFilters">全部 <b>{{ list.length }}</b></button>
          <button type="button" class="jmz-quick-filter" :class="{ 'is-active': onlySpoiler }" @click="onlySpoiler = !onlySpoiler">只看含剧透 <b>{{ spoilerCount }}</b></button>
          <button type="button" class="jmz-quick-filter" :class="{ 'is-active': onlyLinked }" @click="onlyLinked = !onlyLinked">只看带编码 <b>{{ linkedCount }}</b></button>
          <button v-if="hasFilter" type="button" class="jmz-forum-filter-clear" @click="clearFilters">清除筛选</button>
        </div>
      </section>
    </div>

    <div class="jmz-serial-main" ref="mainScrollRef">
      <div v-if="loading" class="jmz-forum-spin">
        <n-spin size="large" />
      </div>
      <template v-else-if="visibleList.length && !loadError">
        <div v-for="c in visibleList" :key="c.CID" class="jmz-forum-card">
          <img :src="avatarUrl(c.photo)" alt="" class="jmz-forum-avatar" />
          <div class="jmz-forum-body">
            <div class="jmz-forum-top">
              <span class="jmz-forum-user xxx-text">{{ c.nickname || c.username }}</span>
              <n-tag v-if="c.spoiler === '1'" size="tiny" type="warning" bordered>含剧透</n-tag>
              <span class="jmz-forum-time">{{ c.addtime }}</span>
            </div>
            <div v-if="c.expinfo?.level_name" class="jmz-forum-level xxx-text">{{ c.expinfo.level_name }}</div>
            <div class="jmz-forum-content" v-html="harmonyEnabled ? '**' : c.content"></div>
            <div class="jmz-forum-actions">
              <span class="jmz-forum-action-btn" role="button" tabindex="0" @click="startReply(c)" @keyup.enter="startReply(c)">回复</span>
              <span class="jmz-forum-likes">👍 {{ c.likes || 0 }}</span>
              <span v-if="c.AID && c.AID !== '0'" class="jmz-forum-aid" role="link" tabindex="0" @click="openMeta(Number(c.AID))" @keyup.enter="openMeta(Number(c.AID))">JM{{ c.AID }}</span>
            </div>
            <div v-if="replyingTo === c.CID" class="jmt-cmt-reply-box">
              <div class="jmt-cmt-reply-indicator">
                <span class="jmt-cmt-reply-label">回复 @<span class="xxx-text">{{ c.nickname || c.username }}</span></span>
              </div>
              <div class="jmt-cmt-reply-input-wrap">
                <n-input v-model:value="replyText" type="textarea"
                  placeholder="输入回复内容"
                  :disabled="postingReply"
                  :autosize="{ minRows: 2, maxRows: 4 }" />
                <n-popover trigger="click" placement="bottom-end">
                  <template #trigger>
                    <n-button quaternary size="tiny" class="jmt-cmt-emoji-btn">
                      <template #icon><n-icon :component="HappyOutline" size="18" /></template>
                    </n-button>
                  </template>
                  <div class="jmt-cmt-emoji-grid">
                    <img v-for="e in emojis" :key="e" :src="emojiImageUrl(e)"
                      :alt="e" class="jmt-cmt-emoji-item" @click="replyText += e" />
                  </div>
                </n-popover>
              </div>
              <div class="jmt-cmt-reply-actions">
                <n-button size="tiny" quaternary @click="replyingTo = null">取消</n-button>
                <n-button size="tiny" type="primary"
                  :disabled="!replyText.trim()"
                  :loading="postingReply"
                  @click="postReply(c.CID)">回复</n-button>
              </div>
            </div>
          </div>
        </div>
      </template>
      <RegionError v-if="loadError" :message="loadError" :loading="loading" @retry="loadData" />
      <n-empty v-else :description="hasFilter ? '没有符合筛选的评论' : '暂无内容'" />
    </div>
      </div>

      <aside class="jmz-forum-rail">
        <section class="jmz-panel jmz-forum-rail-panel">
          <div class="jmz-rail-title">本页概览</div>
          <div class="jmz-rail-stat"><span>全站评论</span><b>{{ total.toLocaleString('zh-CN') }}</b></div>
          <div class="jmz-rail-stat"><span>本页显示</span><b>{{ visibleList.length }} / {{ list.length }}</b></div>
          <div class="jmz-rail-stat"><span>含剧透</span><b>{{ spoilerCount }}</b></div>
          <div class="jmz-rail-stat"><span>带 JM 编码</span><b>{{ linkedCount }}</b></div>
        </section>

        <section class="jmz-panel jmz-forum-rail-panel">
          <div class="jmz-rail-title">本页活跃用户 <span>前 5</span></div>
          <div v-if="activeUsers.length" class="jmz-rail-users">
            <div v-for="u in activeUsers" :key="u.name" class="jmz-rail-user">
              <img :src="avatarUrl(u.photo)" alt="" class="jmz-rail-avatar" />
              <span class="jmz-rail-name xxx-text">{{ u.name }}</span>
              <span class="jmz-rail-val">{{ u.count }} 条</span>
            </div>
          </div>
          <div v-else class="jmz-rail-empty">本页暂无发言</div>
        </section>
      </aside>
    </div>
    <div v-if="pages > 0 && list.length > 0" class="jmz-forum-pager">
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
  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<script setup lang="ts">
import { ref, computed, nextTick, watch, onActivated, inject, type Ref } from 'vue'
import { useRouter, useRoute, onBeforeRouteLeave } from 'vue-router'
import { useMessage } from 'naive-ui'
import { getJson, postJson } from '@/api'
import type { Comic } from '@/types'
import { pageComicsRef } from '@/utils/pageComics'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import RegionError from '@/components/RegionError.vue'
import { HappyOutline } from '@vicons/ionicons5'

interface ModeOption { label: string; value: string }

const PAGE_SIZE = 10

const router = useRouter()
const route = useRoute()

const modeOptions: ModeOption[] = [
  { label: '全部', value: 'all' },
  { label: '漫画', value: 'manhua' },
  { label: '闲聊', value: 'chat' },
  { label: '我的', value: 'mine' },
]

const loading = ref(false)
const loadError = ref('')
const list = ref<any[]>([])
const activeMode = ref('all')
const currentPage = ref(1)
const total = ref(0)

const currentPageComics = pageComicsRef('forum')
const harmonyEnabled = inject<Ref<boolean>>('harmonyEnabled', ref(false))
const emptyComics = ref<Comic[]>([])
watch(list, () => { currentPageComics.value = emptyComics.value }, { immediate: true })

const cachedList = ref<any[]>([])
const cachedMode = ref('all')
const cachedPage = ref(1)
const cachedTotal = ref(0)
const scrollTop = ref(0)
const mainScrollRef = ref<HTMLElement | null>(null)
const metaDialogNum = ref(0)
const metaDialogShow = ref(false)
const message = useMessage()

const pages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))

const commentText = ref('')
const postingComment = ref(false)
const replyingTo = ref<string | null>(null)
const replyText = ref('')
const postingReply = ref(false)

const onlySpoiler = ref(false)
const onlyLinked = ref(false)
const hasFilter = computed(() => onlySpoiler.value || onlyLinked.value)
const spoilerCount = computed(() => list.value.filter((c) => String(c.spoiler) === '1').length)
const linkedCount = computed(() => list.value.filter((c) => c.AID && String(c.AID) !== '0').length)
const visibleList = computed(() => list.value.filter((c) => {
  if (onlySpoiler.value && String(c.spoiler) !== '1') return false
  if (onlyLinked.value && !(c.AID && String(c.AID) !== '0')) return false
  return true
}))
const activeUsers = computed(() => {
  const map = new Map<string, { name: string; photo: string; count: number }>()
  for (const c of list.value) {
    const name = c.nickname || c.username || '匿名'
    const hit = map.get(name)
    if (hit) hit.count++
    else map.set(name, { name, photo: c.photo || '', count: 1 })
  }
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 5)
})
function clearFilters() {
  onlySpoiler.value = false
  onlyLinked.value = false
}

const emojis = [
  '😀','😂','🤣','😊','😍','🤔','😜','😎',
  '👍','🔥','💯','⭐','🎉','❤️','😢','😡',
  '🥺','😱','🤗','😈','👻','🎃','💀','👽',
  '👋','✌️','🤞','👌','🤙','💪','🙏','💅',
  '🐱','🐶','🐼','🐸','🐷','🌹','🌸','🌺',
  '🍕','🍔','🌮','🍩','🎂','🍺','☕','🎵',
  '✨','💥','💫','🌈','⚡','🎶','🎈','🎊',
]

function emojiImageUrl(e: string): string {
  const code = e.codePointAt(0)
  if (!code) return ''
  return `https://cdn.jsdelivr.net/emojione/assets/3.1/png/32/${code.toString(16)}.png`
}

function insertEmoji(e: string) {
  commentText.value += e
}

async function postComment() {
  const text = commentText.value.trim()
  if (!text) return
  postingComment.value = true
  try {
    const j = await postJson(`/comment`, { comment: text, aid: '' })
    if (j.ok) {
      message.success(j.msg || j.message || '评论成功')
      commentText.value = ''
      loadData()
    } else {
      message.error(j.msg || j.message || '评论失败')
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    postingComment.value = false
  }
}

let _syncingUrl = false

watch(() => route.query, (q) => {
  if (route.name !== 'forum' || _syncingUrl) return
  const mode = String(q.mode || '')
  if (mode && modeOptions.some(m => m.value === mode)) {
    activeMode.value = mode
    if (!cachedList.value.length) loadData()
  }
}, { immediate: true })

onBeforeRouteLeave((_to, _from, next) => {
  if (list.value.length) {
    cachedList.value = [...list.value]
    cachedMode.value = activeMode.value
    cachedPage.value = currentPage.value
    cachedTotal.value = total.value
    scrollTop.value = mainScrollRef.value?.scrollTop || 0
  }
  next()
})

let _firstActivation = true

onActivated(() => {
  const q = route.query
  const mode = String(q.mode || '')

  if (mode && modeOptions.some(m => m.value === mode)) {
    if (_firstActivation) { _firstActivation = false; return }
    activeMode.value = mode
    cachedList.value = []
    syncUrl()
    loadData()
    return
  }

  if (_firstActivation) {
    _firstActivation = false
    if (!cachedList.value.length) loadData()
    return
  }

  if (cachedList.value.length > 0) {
    list.value = cachedList.value
    activeMode.value = cachedMode.value
    currentPage.value = cachedPage.value
    total.value = cachedTotal.value
    syncUrl()
    nextTick(() => {
      if (mainScrollRef.value) mainScrollRef.value.scrollTop = scrollTop.value
    })
  } else {
    loadData()
  }
})

function syncUrl() {
  _syncingUrl = true
  router.replace({ name: 'forum', query: { mode: activeMode.value } }).catch(() => {}).finally(() => { _syncingUrl = false })
}

async function loadData() {
  loading.value = true
  loadError.value = ''
  list.value = []
  try {
    const url = activeMode.value === 'mine'
      ? `/forum?my=1&page=${currentPage.value}`
      : `/forum/list?mode=${activeMode.value}&page=${currentPage.value}`
    const j = await getJson(url)
    if (j.ok) {
      list.value = j.list || []
      total.value = j.total || 0
    } else {
      loadError.value = j.msg || j.message || '获取评论失败'
    }
  } catch (e: any) {
    loadError.value = String(e?.message || e)
  } finally {
    loading.value = false
  }
}

function doPage(p: number) {
  currentPage.value = p
  mainScrollRef.value?.scrollTo({ top: 0 })
  loadData()
}

function onModeClick(mode: string) {
  if (mode === activeMode.value) return
  activeMode.value = mode
  currentPage.value = 1
  cachedList.value = []
  syncUrl()
  loadData()
}

function startReply(c: any) {
  if (replyingTo.value === c.CID) {
    replyingTo.value = null
    replyText.value = ''
    return
  }
  replyingTo.value = c.CID
  replyText.value = ''
}

async function postReply(cid: string) {
  const text = replyText.value.trim()
  if (!text) return
  postingReply.value = true
  try {
    const j = await postJson(`/comment`, { comment: text, aid: '', comment_id: cid })
    if (j.ok) {
      message.success(j.msg || j.message || '回复成功')
      replyText.value = ''
      replyingTo.value = null
      loadData()
    } else {
      message.error(j.msg || j.message || '回复失败')
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    postingReply.value = false
  }
}

function openMeta(id: number) {
  metaDialogNum.value = id
  metaDialogShow.value = true
}

function avatarUrl(photo: string) {
  if (!photo || photo.startsWith('nopic')) {
    return '/file/www.cdngwc.cc/media/users/nopic-null.gif?originUrl=https%3A%2F%2Fwww.cdngwc.cc%2Fmedia%2Fusers%2Fnopic-null.gif'
  }
  return `/file/www.cdngwc.cc/media/users/orig/${photo}?originUrl=${encodeURIComponent('https://www.cdngwc.cc/media/users/orig/' + photo)}`
}
</script>

<style scoped>
.jmz-serial-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.jmz-forum-layout {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: 12px;
  padding-right: 12px;
}

.jmz-forum-col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.jmz-forum-rail {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 0;
  overflow-y: auto;
  min-height: 0;
}

.jmz-forum-rail-panel {
  padding: 12px 14px;
  flex-shrink: 0;
}

.jmz-rail-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 650;
  color: var(--jmz-text);
}

.jmz-rail-title span {
  margin-left: auto;
  font-size: 10px;
  font-weight: 500;
  color: var(--jmz-text-3);
}

.jmz-rail-check {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 0;
}

.jmz-rail-count {
  margin-left: auto;
  font-size: 11px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}

.jmz-rail-tip {
  margin: 4px 0 8px;
  font-size: 10.5px;
  color: var(--jmz-text-3);
}

.jmz-rail-users {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.jmz-rail-user {
  display: flex;
  align-items: center;
  gap: 8px;
}

.jmz-rail-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--jmz-panel-2);
}

.jmz-rail-name {
  font-size: 11.5px;
  color: var(--jmz-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.jmz-rail-val {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--jmz-text-3);
  flex-shrink: 0;
}

.jmz-rail-empty {
  font-size: 11px;
  color: var(--jmz-text-3);
}

.jmz-rail-stat {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}

.jmz-rail-stat b {
  color: var(--jmz-text);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.jmz-serial-header {
  flex-shrink: 0;
  margin: 12px;
}
.jmz-forum-pagehead {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 2px 10px;
}
.jmz-forum-pagehead h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 750;
  color: var(--jmz-text);
}
.jmz-forum-pagehead p {
  margin: 5px 0 0;
  font-size: 11.5px;
  color: var(--jmz-text-3);
}

.jmz-serial-main {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 12px;
}

.jmz-forum-bar {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.jmz-forum-filter-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--jmz-border);
}
.jmz-forum-filter-count {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--jmz-text-3);
}
.jmz-forum-filter-clear {
  border: 0;
  background: transparent;
  color: #8fa7ff;
  font-size: 10.5px;
  cursor: pointer;
}

.jmz-forum-pager {
  display: flex;
  justify-content: center;
  align-items: center;
  flex-shrink: 0;
  width: 100%;
  grid-column: 1 / -1;
  padding: 8px 0 10px;
  margin-right: 0;
}

.jmz-forum-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.jmz-forum-mode-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid rgba(46, 46, 53, 0.7);
  background: transparent;
  color: var(--jmz-text-2);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s;
}
.jmz-forum-mode-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.jmz-forum-mode-btn:hover {
  background: rgba(46, 46, 53, 0.8);
  color: #c4c4d6;
}
.jmz-forum-mode-btn--active {
  background: #1a5cdb;
  color: #fff;
}

.jmz-forum-spin {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
}

.jmz-forum-card {
  display: flex;
  gap: 10px;
  padding: 12px;
  background: var(--jmz-panel);
  border-radius: 8px;
  border: 1px solid var(--jmz-border);
  margin-bottom: 10px;
}

.jmz-forum-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--jmz-panel-2);
}

.jmz-forum-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.jmz-forum-top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.jmz-forum-user {
  font-size: 13px;
  font-weight: 700;
  color: var(--jmz-text);
}

.jmz-forum-time {
  margin-left: auto;
  font-size: 11px;
  color: var(--jmz-text-3);
}

.jmz-forum-level {
  font-size: 11px;
  color: #6b9fff;
}

.jmz-forum-content {
  font-size: 13px;
  color: #c4c4d6;
  line-height: 1.5;
}

.jmz-forum-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}

.jmz-forum-likes {
  font-size: 12px;
  color: var(--jmz-text-3);
}

.jmz-forum-action-btn {
  font-size: 12px;
  color: var(--jmz-text-3);
  cursor: pointer;
  user-select: none;
}
.jmz-forum-action-btn:hover {
  color: #7d9bff;
}

.jmz-forum-aid {
  font-size: 12px;
  color: #7d9bff;
  cursor: pointer;
  font-weight: 600;
  margin-left: auto;
}
.jmz-forum-aid:hover {
  text-decoration: underline;
}

.jmt-cmt-form {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
}
.jmt-cmt-form-actions {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 2;
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.jmt-cmt-reply-box {
  margin-top: 8px;
  padding: 8px;
  background: #25252b;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jmt-cmt-reply-input-wrap {
  position: relative;
}
.jmt-cmt-reply-indicator {
  font-size: 12px;
  color: var(--jmz-text-2);
}
.jmt-cmt-reply-label {
  font-weight: 600;
}
.jmt-cmt-reply-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.jmt-cmt-input-wrap {
  position: relative;
}
.jmt-cmt-input-wrap :deep(.n-input__textarea-el) {
  padding-right: 86px;
  padding-bottom: 24px;
}
.jmt-cmt-emoji-btn {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 1;
}
.jmt-cmt-emoji-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 2px;
  max-height: 200px;
  overflow-y: auto;
  width: 260px;
  padding: 6px;
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
}
.jmt-cmt-emoji-item {
  cursor: pointer;
  width: 28px;
  height: 28px;
  text-align: center;
  padding: 2px;
  border-radius: 4px;
  object-fit: contain;
}
.jmt-cmt-emoji-item:hover {
  background: var(--jmz-border);
}
</style>
