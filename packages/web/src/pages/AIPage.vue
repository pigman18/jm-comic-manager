<template>
  <div class="jmz-ai">
    <!-- 左：会话历史 -->
    <aside class="jmz-ai-history">
      <div class="jmz-ai-history-hd">
        <span>会话</span>
        <button type="button" class="jmz-ai-iconbtn" title="新建会话" :disabled="sending" @click="resetChat">
          <n-icon :component="AddOutline" size="15" />
        </button>
      </div>
      <div class="jmz-ai-history-body">
        <div v-if="!convs.length" class="jmz-ai-history-empty">暂无历史会话</div>
        <section v-for="g in historyGroups" :key="g.key" class="jmz-ai-history-group">
          <div class="jmz-ai-history-label">{{ g.label }}</div>
          <button
            v-for="cv in g.items"
            :key="cv.id"
            type="button"
            class="jmz-ai-history-item"
            :class="{ 'is-active': cv.id === activeConvId }"
            @click="selectConv(cv)"
          >
            <span class="jmz-ai-history-title xxx-text">{{ cv.title }}</span>
            <span class="jmz-ai-history-sub">{{ cv.subtitle }}</span>
            <span class="jmz-ai-history-time">{{ fmtConvTime(cv.updated) }}</span>
            <span class="jmz-ai-history-del" role="button" tabindex="0" title="删除会话" @click.stop="deleteConv(cv)" @keyup.enter.stop="deleteConv(cv)">×</span>
          </button>
        </section>
      </div>
    </aside>

    <!-- 中：对话 + 思考 -->
    <aside class="jmz-ai-chat">
      <div class="jmz-ai-chat-hd">
        <span class="jmz-ai-chat-hd__t">对话</span>
        <span class="jmz-ai-chat-hd__sp" />
        <span v-if="status?.model" class="jmz-ai-model" :title="status.model">{{ status.model }}</span>
      </div>

      <div ref="msgsEl" class="jmz-ai-msgs">
        <div v-if="!messages.length && !sending" class="jmz-ai-hello">
          <div class="jmz-ai-hello__t">想让我做什么？</div>
          <div class="jmz-ai-hello__d">找本、按剧情翻库、匹配第三方简介、直接下载或收藏都行。说人话就好，我会自己挑工具，在本地 {{ librarySizeText }} 条里动手。</div>
          <div class="jmz-ai-hello__chips">
            <button v-for="c in starterChips" :key="c" type="button" class="jmz-ai-chip" @click="quickSend(c)">{{ c }}</button>
          </div>
        </div>

        <div v-for="(m, i) in messages" :key="i" class="jmz-ai-msg" :class="{ 'jmz-ai-msg--user': m.role === 'user' }">
          <div v-if="m.role === 'user'" class="jmz-ai-msg__bubble jmz-ai-msg__bubble--user xxx-text">{{ m.content }}</div>
          <div v-else class="jmz-ai-msg__col">
            <div class="jmz-ai-msg__who">AI 助手</div>

            <!-- 思考过程：展开时实时滚动的模型内心独白，折叠时只留一行时长 -->
            <div v-if="m.thinking || m.steps?.length || m.streaming" class="think-box" :class="{ 'think-box--live': m.streaming }">
              <button type="button" class="think-box__hd" @click="m.thinkOpen = !m.thinkOpen">
                <n-icon :component="m.thinkOpen ? ChevronDownOutline : ChevronForwardOutline" size="12" class="think-box__chev" />
                <span>思考过程</span>
                <span class="think-box__dur">· {{ m.streaming ? secs(m.liveMs || 0) : formatThinkDuration(m.elapsedMs || 0) }}</span>
                <span class="think-box__sp" />
                <span v-if="m.steps?.length" class="think-box__steps">{{ m.steps.length }} 步</span>
                <span class="think-box__hint">{{ m.thinkOpen ? '收起' : '展开' }}</span>
              </button>
              <div v-if="m.thinkOpen" class="think-box__body">
                <div v-for="(s, si) in m.steps" :key="si" class="think-step">
                  <span class="think-step__dot" :class="s.ok ? 'think-step__dot--ok' : 'think-step__dot--err'">
                    <n-icon :component="s.ok ? CheckmarkOutline : AlertCircleOutline" size="10" />
                  </span>
                  <span class="think-step__label">{{ s.label }}</span>
                  <span v-if="s.detail" class="think-step__detail">{{ s.detail }}</span>
                  <span v-if="s.ok && s.count != null" class="think-step__count">{{ s.count }} 条</span>
                  <span v-if="!s.ok" class="think-step__err">{{ s.error || '失败' }}</span>
                  <span class="think-step__ms">{{ s.ms }} ms</span>
                </div>
                <pre v-if="m.thinking || m.streaming" class="think-pre" :class="{ 'is-live': m.streaming }">{{ m.thinking || '正在思考…' }}</pre>
              </div>
            </div>

            <div v-if="m.content" class="jmz-ai-msg__bubble jmz-ai-msg__bubble--ai">
              <div class="jmz-ai-line xxx-text">{{ plainText(m.content) }}</div>
            </div>

            <div v-if="m.error" class="jmz-ai-error">
              <n-icon :component="AlertCircleOutline" size="13" />
              <span class="xxx-text">{{ m.error }}</span>
              <button type="button" class="jmz-ai-link" @click="retry(m)">重试</button>
              <button v-if="!status?.configured" type="button" class="jmz-ai-link" @click="openSettings">去设置</button>
            </div>

            <div v-if="m.comics?.length" class="jmz-ai-msg__meta">
              给出 {{ m.comics.length }} 本 · 结果在右侧
              <button type="button" class="jmz-ai-link" @click="focusResults">定位</button>
            </div>
          </div>
        </div>
      </div>

      <div class="jmz-ai-composer">
        <div class="jmz-ai-inputbox" :class="{ 'jmz-ai-inputbox--disabled': !status?.configured }">
          <n-input
            v-model:value="draft"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            :placeholder="status?.configured ? '想让 AI 助手做什么？Enter 发送' : '还没配置 AI 服务，先去设置里填一下'"
            :disabled="sending || !status?.configured"
            :bordered="false"
            @keydown="onKeydown"
          />
          <div class="jmz-ai-inputbar">
            <button v-for="c in quickChips" :key="c" type="button" class="jmz-ai-chip jmz-ai-chip--sm" :disabled="sending || !status?.configured" @click="quickSend(c)">{{ c }}</button>
            <span class="jmz-ai-chat-hd__sp" />
            <button type="button" v-if="sending" class="jmz-ai-send jmz-ai-send--stop" @click="stopChat">
              <n-icon :component="StopCircleOutline" size="14" />
              <span>停止</span>
            </button>
            <button type="button" v-else class="jmz-ai-send" :disabled="!draft.trim() || !status?.configured" @click="send">
              <span>发送</span>
            </button>
          </div>
        </div>
        <div class="jmz-ai-footline">
          <span>Enter 发送 · Shift + Enter 换行</span>
          <span class="jmz-ai-chat-hd__sp" />
          <span v-if="status?.configured">本地库 {{ librarySizeText }} 条</span>
        </div>
      </div>
    </aside>

    <!-- 右：结果（复用通用漫画卡片） -->
    <section ref="resultsEl" class="jmz-ai-results">
      <div class="jmz-ai-results-hd">
        <span class="jmz-ai-results-hd__t">结果</span>
        <span class="jmz-ai-count">{{ results.length }} 本</span>
        <span class="jmz-ai-chat-hd__sp" />
        <n-button v-if="results.length" size="tiny" quaternary :disabled="!hasReadable" @click="onlyReadable = !onlyReadable">
          {{ onlyReadable ? '显示全部' : '只看已下载' }}
        </n-button>
        <n-button v-if="results.length" size="tiny" quaternary @click="results = []">清空</n-button>
      </div>

      <div class="jmz-ai-results-body">
        <div v-if="!results.length" class="jmz-ai-results-empty">
          <div class="jmz-ai-results-empty__t">结果会出现在这里</div>
          <div class="jmz-ai-results-empty__d">AI 检索到的作品会用和本地管理一样的卡片摆出来，点卡片看详情，可读的直接打开。</div>
        </div>

        <div v-else class="jmz-card-grid jmz-ai-grid">
          <ComicCard
            v-for="(c, i) in visibleResults"
            :key="c.id"
            :comic="c as any"
            :tone-class="cardToneClass(i)"
            :cover-ready="coverReady(c.id, c.cover)"
            :meta-open="openMeta"
            :filter-by-author="filterByAuthor"
            :on-cover-load="() => onCoverLoad(c.id)"
            :on-cover-err="(ev) => onCoverErr(ev, c.id)"
          />
        </div>
      </div>
    </section>

    <!-- 未配置 -->
    <div v-if="statusLoaded && !ready" class="jmz-ai-gate">
      <div class="jmz-ai-gate__card">
        <div class="jmz-ai-gate__title">AI 助手还没配置</div>
        <div class="jmz-ai-gate__desc">
          需要填好 API 地址和模型 ID，密钥可选（本地服务一般不需要）。提示词可以留空，走内置的。
        </div>
        <div class="jmz-ai-gate__need">
          <span v-for="k in ['API 地址', '模型 ID']" :key="k" class="jmz-ai-gate__item" :class="{ 'jmz-ai-gate__item--ok': !missing.includes(k) }">
            <span class="jmz-ai-gate__dot" />{{ k }}<span class="jmz-ai-gate__v">{{ missing.includes(k) ? '未填' : '已填' }}</span>
          </span>
          <span class="jmz-ai-gate__item" :class="{ 'jmz-ai-gate__item--ok': status?.hasKey }">
            <span class="jmz-ai-gate__dot" />API 密钥<span class="jmz-ai-gate__v">{{ status?.hasKey ? '已设置' : '未设置（可选）' }}</span>
          </span>
          <span class="jmz-ai-gate__item jmz-ai-gate__item--ok">
            <span class="jmz-ai-gate__dot" />提示词<span class="jmz-ai-gate__v">{{ status?.promptIsCustom ? '自定义' : '内置' }}</span>
          </span>
        </div>
        <div class="jmz-ai-gate__btns">
          <n-button type="primary" size="small" @click="openSettings">去设置里配置</n-button>
        </div>
        <div class="jmz-ai-gate__tip">配置只在本地使用；检索时只把作品标题 / 作者 / 标签发给模型，不会上传漫画文件。</div>
      </div>
    </div>
  </div>

  <MetaPageDialog v-model:show="metaDialogShow" :num="metaDialogNum" />
</template>

<script setup lang="ts">
import { ref, reactive, computed, inject, onMounted, onUnmounted, onActivated, nextTick, watch } from 'vue'
import type { Ref } from 'vue'
import { useRouter } from 'vue-router'
import { useMessage, useDialog } from 'naive-ui'
import { NIcon } from 'naive-ui'
import {
  AddOutline, CheckmarkOutline, AlertCircleOutline, ChevronDownOutline, ChevronForwardOutline,
  StopCircleOutline,
} from '@vicons/ionicons5'
import { getJson } from '@/api'
import { API } from '@/constants'
import { pageComicsRef } from '@/utils/pageComics'
import ComicCard from '@/components/ComicCard.vue'
import MetaPageDialog from '@/components/MetaPageDialog.vue'
import type { Comic } from '@/types'

interface AiStep {
  name: string
  label: string
  detail?: string
  count?: number | null
  ms: number
  ok: boolean
  error?: string
}

interface AiComic {
  id: number
  name: string
  cover?: string
  author?: string[]
  tags?: string[]
  canRead?: boolean
  inStore?: boolean
  total_views?: string
  likes?: string
  updateDate?: string
  displayKindLabel?: string
}

interface AiMessage {
  role: 'user' | 'assistant'
  content: string
  thinking?: string
  steps?: AiStep[]
  comics?: AiComic[]
  elapsedMs?: number
  liveMs?: number
  streaming?: boolean
  thinkOpen?: boolean
  error?: string
  query?: string
}

interface AiConv {
  id: string
  title: string
  subtitle: string
  updated: number
  messages: AiMessage[]
  results: AiComic[]
}

const CONV_STORAGE_KEY = 'jmz-ai-convs-v1'

const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const messages = ref<AiMessage[]>([])
const results = ref<AiComic[]>([])
const draft = ref('')
const sending = ref(false)
const onlyReadable = ref(false)
const convs = ref<AiConv[]>([])
const activeConvId = ref('')
const status = ref<any>(null)
const statusLoaded = ref(false)
const librarySize = ref(0)
const msgsEl = ref<HTMLElement | null>(null)
const resultsEl = ref<HTMLElement | null>(null)
const metaDialogShow = ref(false)
const metaDialogNum = ref(0)
let tick: any = null
let chatAbort: AbortController | null = null

/** 停止生成：断开 SSE 连接，后端会同步中断上游模型请求 */
function stopChat() {
  try { chatAbort?.abort() } catch { /* 已结束 */ }
}

// 必须是响应式：封面 load 回调之后要能触发重渲染把转圈摘掉
const coverLoaded = reactive<Record<number, boolean>>({})
const ready = computed(() => !!status.value && status.value.configured)
const missing = computed<string[]>(() => status.value?.missing || [])
const librarySizeText = computed(() => (librarySize.value ? librarySize.value.toLocaleString('zh-CN') : '本地库'))
const hasReadable = computed(() => results.value.some((c) => c.canRead))
const visibleResults = computed(() => (onlyReadable.value ? results.value.filter((c) => c.canRead) : results.value))
const historyGroups = computed(() => {
  const groups = new Map<string, { key: string; label: string; items: AiConv[] }>()
  const today = new Date()
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  const sorted = [...convs.value].sort((a, b) => b.updated - a.updated)
  for (const cv of sorted) {
    const diffDays = Math.floor((startToday - new Date(cv.updated).setHours(0, 0, 0, 0)) / 86400000)
    const key = diffDays <= 0 ? 'today' : diffDays === 1 ? 'yesterday' : 'older'
    const label = diffDays <= 0 ? '今天' : diffDays === 1 ? '昨天' : '更早'
    const hit = groups.get(key)
    if (hit) hit.items.push(cv)
    else groups.set(key, { key, label, items: [cv] })
  }
  return [...groups.values()]
})

// 顶部「下载全部」按当前页面正在展示的卡片走：把卡片区这批同步过去，
// 否则会拿到上一个页面留下的列表，点开下载的就不是这里的本
const currentPageComics = pageComicsRef('ai')
watch(visibleResults, (v) => { currentPageComics.value = v as any }, { immediate: true })
onActivated(() => { currentPageComics.value = visibleResults.value as any })

const starterChips = ['推荐冷门佳作', '找全彩长篇', '上次没看完的', '页数多的剧情本']
const quickChips = ['换一批', '只看已下载', '更冷门一点']

const openSettings = inject<() => void>('jmzOpenSettings', () => {
  message.info('请在右上角「设置」里配置 AI 助手')
})

function secs(ms: number) {
  return `${(ms / 1000).toFixed(1)}s`
}

/** 对齐治理助手的时长口径：1 分 20 秒而不是 80.0s */
function formatThinkDuration(ms: number) {
  if (!ms || !Number.isFinite(ms)) return '已思考 0 秒'
  const sec = Math.max(0, Math.round(ms / 1000))
  if (sec < 60) return `已思考 ${sec} 秒`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `已思考 ${m} 分${s ? ` ${s} 秒` : ''}`
}

// 模型偶尔还是吐 Markdown：去掉 ** 标记、剥掉 # 标题、表格行拍平成「a · b · c」、分隔线丢弃
function plainText(s: string) {
  return String(s || '')
    .split('\n')
    .map((line) => {
      let t = line.trim()
      if (!t) return ''
      if (/^```/.test(t)) return ''
      if (/^#{1,6}\s+/.test(t)) t = t.replace(/^#{1,6}\s+/, '')
      if (t.includes('|') && /^[\s:|\-]+$/.test(t)) return ''
      if (t.startsWith('|') && t.endsWith('|')) {
        t = t.slice(1, -1).split('|').map((x) => x.trim()).filter(Boolean).join(' · ')
      }
      return t.replace(/\*\*/g, '')
    })
    .join('\n')
}

function scrollBottom() {
  nextTick(() => {
    if (msgsEl.value) msgsEl.value.scrollTop = msgsEl.value.scrollHeight
  })
}

function resetChat() {
  saveCurrentConv()
  activeConvId.value = ''
  messages.value = []
  results.value = []
  draft.value = ''
  onlyReadable.value = false
}

function loadConvs() {
  try {
    const raw = localStorage.getItem(CONV_STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return
    convs.value = parsed.filter((c) => c && c.id && Array.isArray(c.messages)).slice(0, 30)
    if (convs.value.length) selectConv(convs.value[0], false)
  } catch { /* 本地数据损坏就忽略 */ }
}

function saveCurrentConv() {
  if (!messages.value.length && !results.value.length) return
  let id = activeConvId.value
  if (!id) {
    id = `c-${Date.now()}`
    activeConvId.value = id
  }
  const firstUser = messages.value.find((m) => m.role === 'user' && m.content)?.content || '新对话'
  const lastAi = [...messages.value].reverse().find((m) => m.role === 'assistant' && m.content)?.content || ''
  const title = firstUser.replace(/\s+/g, ' ').trim().slice(0, 24) || '新对话'
  const subtitle = results.value.length ? `${results.value.length} 本结果` : (lastAi.replace(/\s+/g, ' ').trim().slice(0, 18) || '空会话')
  const snapshot: AiConv = {
    id,
    title,
    subtitle,
    updated: Date.now(),
    messages: messages.value.map((m) => ({
      role: m.role,
      content: m.content,
      comics: m.comics,
      elapsedMs: m.elapsedMs,
      error: m.error,
      query: m.query,
    })),
    results: results.value,
  }
  const idx = convs.value.findIndex((c) => c.id === id)
  if (idx >= 0) convs.value[idx] = snapshot
  else convs.value.unshift(snapshot)
  convs.value = [...convs.value].sort((a, b) => b.updated - a.updated).slice(0, 30)
  try { localStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(convs.value)) } catch { /* 容量满时忽略 */ }
}

function selectConv(cv: AiConv, persistCurrent = true) {
  if (persistCurrent) saveCurrentConv()
  if (activeConvId.value === cv.id) return
  activeConvId.value = cv.id
  messages.value = JSON.parse(JSON.stringify(cv.messages || []))
  results.value = JSON.parse(JSON.stringify(cv.results || []))
  onlyReadable.value = false
  draft.value = ''
  nextTick(() => scrollBottom())
}

function deleteConv(cv: AiConv) {
  dialog.warning({
    title: '删除会话',
    content: `确定删除「${cv.title}」？该会话的本地记录将被移除。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => {
      convs.value = convs.value.filter((c) => c.id !== cv.id)
      if (activeConvId.value === cv.id) {
        activeConvId.value = ''
        messages.value = []
        results.value = []
      }
      try { localStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(convs.value)) } catch { /* 忽略 */ }
    },
  })
}

function fmtConvTime(ts: number) {
  const d = new Date(ts)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  if (sameDay) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function focusResults() {
  nextTick(() => resultsEl.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.shiftKey) return
  e.preventDefault()
  send()
}

function quickSend(text: string) {
  if (text === '只看已下载') {
    onlyReadable.value = true
    return
  }
  draft.value = text
  send()
}

/** 读 SSE：一行一条 data:，按事件回调 */
async function readStream(res: Response, onEvent: (ev: any) => void) {
  const reader = res.body?.getReader()
  if (!reader) throw new Error('浏览器没有拿到响应流')
  const decoder = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx = -1
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      for (const line of chunk.split('\n')) {
        const s = line.trim()
        if (!s.startsWith('data:')) continue
        const data = s.slice(5).trim()
        if (!data) continue
        try { onEvent(JSON.parse(data)) } catch { /* 坏包跳过 */ }
      }
    }
  }
}

async function send() {
  const text = draft.value.trim()
  if (!text || sending.value || !ready.value) return
  messages.value.push({ role: 'user', content: text })
  if (!activeConvId.value) activeConvId.value = `c-${Date.now()}`
  draft.value = ''
  sending.value = true
  const started = Date.now()

  const history = messages.value
    .filter((m) => m.content && !m.error)
    .map((m) => ({ role: m.role, content: m.content }))

  // 先挂一条正在流式输出的助手消息：思考、步骤、正文都往这条上追加。
  // 必须是 reactive：否则闭包里改的是原始对象，Vue 不重渲染，界面会一直停在「正在思考…」
  const live = reactive<AiMessage>({
    role: 'assistant', content: '', thinking: '', steps: [], comics: [],
    streaming: true, thinkOpen: true, liveMs: 0, query: text,
  })
  messages.value.push(live)
  tick = setInterval(() => {
    live.liveMs = Date.now() - started
  }, 200)
  scrollBottom()

  let donePayload: any = null
  chatAbort = new AbortController()
  try {
    const res = await fetch(`${API}/ai/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history }),
      signal: chatAbort.signal,
    })
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('application/json') || !res.body) {
      const j = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }))
      throw new Error(String(j.message || '请求失败'))
    }
    await readStream(res, (ev) => {
      if (ev.type === 'reason' && ev.text) {
        live.thinking = (live.thinking || '') + ev.text
        // 思考块里的 pre 跟着增量滚到底，模仿治理助手的实时阅读体验
        nextTick(() => {
          const pre = msgsEl.value?.querySelector('.think-box--live .think-pre') as HTMLElement | null
          if (pre) pre.scrollTop = pre.scrollHeight
        })
        scrollBottom()
      } else if (ev.type === 'text' && ev.text) {
        live.content = (live.content || '') + ev.text
        scrollBottom()
      } else if (ev.type === 'step' && ev.step) {
        live.steps = [...(live.steps || []), ev.step]
        scrollBottom()
      } else if (ev.type === 'cards' && Array.isArray(ev.comics)) {
        // show_comics 一执行就先铺卡片：不等整轮跑完
        for (const c of ev.comics) if (c.canRead) c.inStore = true
        live.comics = ev.comics
        results.value = ev.comics
        onlyReadable.value = false
        scrollBottom()
      } else if (ev.type === 'done') {
        donePayload = ev
      } else if (ev.type === 'error') {
        throw new Error(String(ev.message || '请求失败'))
      }
    })
    if (!donePayload) throw new Error('连接中断，没有拿到完整结果，点重试再来一次')

    live.content = String(donePayload.answer || live.content || '')
    live.steps = Array.isArray(donePayload.steps) ? donePayload.steps : live.steps
    // 以 show_comics 推来的卡片为准；只有 done 里带了新的一批才覆盖
    const doneComics = Array.isArray(donePayload.comics) ? donePayload.comics : []
    if (doneComics.length) live.comics = doneComics
    live.elapsedMs = Number(donePayload.elapsedMs) || Date.now() - started
    // 跑完自动收起思考：不跟正文抢版面，想看随时展开
    live.thinkOpen = false
    if (live.comics?.length) {
      // 可读必然意味着已收录（下载时一并写了 info），避免卡片出现「可读 + 未收录」
      for (const c of live.comics) if (c.canRead) c.inStore = true
      results.value = live.comics
      onlyReadable.value = false
      librarySize.value = Number(donePayload.librarySize) || librarySize.value
    }
  } catch (e: any) {
    if (chatAbort?.signal.aborted) {
      // 用户主动停止：不当成错误，保留已经流出来的内容
      live.content = (live.content || '') ? `${live.content}\n\n（已停止）` : '已停止。'
      live.thinkOpen = false
    } else {
      live.error = String(e?.message || e)
    }
  } finally {
    chatAbort = null
    live.streaming = false
    sending.value = false
    clearInterval(tick)
    tick = null
    scrollBottom()
    saveCurrentConv()
  }
}

function retry(m: AiMessage) {
  if (!m.query) return
  draft.value = m.query
  messages.value = messages.value.filter((x) => x !== m)
  send()
}

function openMeta(id: number) {
  if (!id) return
  metaDialogNum.value = id
  metaDialogShow.value = true
}

function filterByAuthor(name: string, ev?: Event) {
  ev?.stopPropagation?.()
  const a = String(name || '').trim()
  if (!a) return
  router.push({ name: 'catalog', query: { author: a, page: '1' } })
}

function cardToneClass(index: number) {
  return `tone-${(index % 4) + 1}`
}

function onCoverLoad(id: number) {
  if (id != null) coverLoaded[id] = true
}

function onCoverErr(ev: Event, id: number) {
  const el = ev?.target as HTMLElement
  if (el?.style) el.style.opacity = '0.25'
  onCoverLoad(id)
}

function coverReady(id: number, cover?: string) {
  return coverLoaded[id] || !String(cover || '').trim()
}

async function loadStatus() {
  try {
    const j = await getJson('/ai/status')
    if (j.ok) {
      status.value = j
      if (j.librarySize) librarySize.value = Number(j.librarySize)
    }
  } catch { /* 静默：空态会提示去设置 */ }
  finally { statusLoaded.value = true }
  // 本地库规模用于问候语：从状态接口拿不到就单独查一次
  if (!librarySize.value) {
    try {
      const j = await getJson('/comics?page=1&pageSize=1')
      if (j.ok && j.total) librarySize.value = Number(j.total)
    } catch { /* 忽略 */ }
  }
}

onMounted(() => {
  loadConvs()
  loadStatus()
})
watch(() => status.value?.configured, (v) => { if (v) loadStatus() })
onUnmounted(() => {
  if (tick) clearInterval(tick)
  saveCurrentConv()
})
</script>

<style scoped>
.jmz-ai {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  background: var(--jmz-bg);
  /* 右侧结果区按「一行 3 张卡」定宽，左侧对话吃掉剩余全部宽度 */
  --ai-card: clamp(168px, 12vw, 220px);
  --ai-gap: 12px;
}
.jmz-ai-chat {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--jmz-border);
  background: #0d0f14;
}
.jmz-ai-history {
  width: 158px;
  flex: none;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--jmz-border);
  background: #0b0d12;
}
.jmz-ai-history-hd {
  height: 44px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--jmz-border);
  font-size: 12px;
  color: var(--jmz-text-3);
}
.jmz-ai-history-hd > span { flex: 1; }
.jmz-ai-history-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 6px;
}
.jmz-ai-history-empty {
  padding: 20px 10px;
  text-align: center;
  font-size: 10.5px;
  color: var(--jmz-text-3);
}
.jmz-ai-history-group { margin-bottom: 10px; }
.jmz-ai-history-label {
  padding: 4px 6px;
  font-size: 10px;
  color: var(--jmz-text-3);
}
.jmz-ai-history-item {
  position: relative;
  width: 100%;
  display: block;
  padding: 7px 8px;
  margin-bottom: 3px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.jmz-ai-history-item:hover { background: #151a22; }
.jmz-ai-history-item.is-active {
  border-color: rgba(79, 124, 255, 0.38);
  background: rgba(79, 124, 255, 0.09);
}
.jmz-ai-history-title {
  display: block;
  padding-right: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--jmz-text-2);
}
.jmz-ai-history-sub {
  display: block;
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 9.5px;
  color: var(--jmz-text-3);
}
.jmz-ai-history-time {
  position: absolute;
  top: 7px;
  right: 7px;
  font-size: 9px;
  color: var(--jmz-text-3);
}
.jmz-ai-history-del {
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 14px;
  height: 14px;
  display: none;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  color: #ff9a9a;
  font-size: 11px;
  background: rgba(248, 113, 113, 0.12);
}
.jmz-ai-history-item:hover .jmz-ai-history-del { display: inline-flex; }
.jmz-ai-chat-hd {
  height: 44px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 0 14px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmz-ai-chat-hd__t {
  font-size: 12px;
  color: var(--jmz-text-3);
  letter-spacing: 0.4px;
}
.jmz-ai-chat-hd__sp { flex: 1; }
.jmz-ai-model {
  font-size: 11px;
  color: var(--jmz-text-3);
  border: 1px solid var(--jmz-border);
  border-radius: 999px;
  padding: 1px 8px;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-ai-iconbtn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--jmz-border);
  background: transparent;
  color: var(--jmz-text-2);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: none;
  transition: 0.15s;
}
.jmz-ai-iconbtn:hover:not(:disabled) {
  color: var(--jmz-text);
  border-color: var(--jmz-border-hi);
  background: rgba(255, 255, 255, 0.05);
}
.jmz-ai-iconbtn:disabled { opacity: 0.4; cursor: not-allowed; }

.jmz-ai-msgs {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 14px 4px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  scrollbar-width: thin;
  scrollbar-color: #2c313c transparent;
}
.jmz-ai-msgs::-webkit-scrollbar { width: 8px; }
.jmz-ai-msgs::-webkit-scrollbar-thumb { background: #2c313c; border-radius: 8px; }

.jmz-ai-hello {
  padding: 10px 2px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.jmz-ai-hello__t { font-size: 14px; font-weight: 600; padding-top: 10px; }
.jmz-ai-hello__d { font-size: 12px; color: var(--jmz-text-3); line-height: 1.7; }
.jmz-ai-hello__chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }

.jmz-ai-chip {
  border: 1px solid var(--jmz-border);
  background: var(--jmz-panel);
  color: var(--jmz-text-2);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11.5px;
  cursor: pointer;
  transition: 0.15s;
}
.jmz-ai-chip:hover:not(:disabled) { border-color: var(--jmz-border-hi); color: var(--jmz-text); }
.jmz-ai-chip:disabled { opacity: 0.45; cursor: not-allowed; }
.jmz-ai-chip--sm { padding: 2px 8px; font-size: 11px; }

.jmz-ai-msg { display: flex; flex-direction: column; }
.jmz-ai-msg--user { align-items: flex-end; }
.jmz-ai-msg__col { min-width: 0; display: flex; flex-direction: column; gap: 7px; }
.jmz-ai-msg__who { font-size: 11px; color: var(--jmz-text-3); }

.jmz-ai-msg__bubble {
  border-radius: var(--jmz-radius);
  padding: 9px 12px;
  font-size: 13px;
  line-height: 1.68;
  max-width: 100%;
  word-break: break-word;
}
.jmz-ai-msg__bubble--user {
  background: rgba(79, 124, 255, 0.16);
  border: 1px solid rgba(79, 124, 255, 0.32);
  color: var(--jmz-text);
  max-width: 86%;
  white-space: pre-wrap;
}
.jmz-ai-msg__bubble--ai {
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  color: var(--jmz-text-2);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.jmz-ai-line { white-space: pre-wrap; word-break: break-word; }

/* 思考过程：结构对齐治理助手（details 折叠 + 实时 pre + 时长） */
.think-box {
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.02);
  overflow: hidden;
}
.think-box--live { border-color: rgba(79, 124, 255, 0.36); }
.think-box__hd {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  background: transparent;
  border: 0;
  cursor: pointer;
  color: var(--jmz-accent-soft);
  font-size: 11.5px;
  font-weight: 700;
  text-align: left;
}
.think-box__hd:hover { color: var(--jmz-text); }
.think-box__chev { color: var(--jmz-text-3); flex: none; }
.think-box__dur { color: var(--jmz-text-3); font-weight: 400; font-variant-numeric: tabular-nums; }
.think-box__sp { flex: 1; }
.think-box__steps { color: var(--jmz-text-3); }
.think-box__hint { color: var(--jmz-text-3); font-size: 11px; }
.think-box__body {
  padding: 0 10px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.think-step {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  line-height: 1.55;
}
.think-step__dot { flex: none; position: relative; top: 1px; }
.think-step__dot--ok { color: var(--jmz-ok); }
.think-step__dot--err { color: var(--jmz-err); }
.think-step__label { color: var(--jmz-text-2); font-weight: 600; flex: none; }
.think-step__detail { color: var(--jmz-text-3); min-width: 0; }
.think-step__count { color: var(--jmz-accent-soft); flex: none; }
.think-step__err { color: var(--jmz-err); flex: 1 1 100%; }
.think-step__ms { margin-left: auto; color: var(--jmz-text-3); font-variant-numeric: tabular-nums; flex: none; }

.think-pre {
  margin: 2px 0 0;
  padding: 8px 9px;
  max-height: 170px;
  overflow-y: auto;
  border-radius: 6px;
  background: #0f1116;
  border: 1px solid var(--jmz-border);
  color: var(--jmz-text-3);
  font: 11.5px/1.6 ui-monospace, Consolas, 'Courier New', monospace;
  white-space: pre-wrap;
  word-break: break-word;
  scrollbar-width: thin;
}
.think-pre::-webkit-scrollbar { width: 6px; }
.think-pre::-webkit-scrollbar-thumb { background: #2c313c; border-radius: 6px; }
/* 流式中的光标：对齐治理助手的 is-live 闪烁块，不再放转圈 */
.think-pre.is-live::after {
  content: '▍';
  color: var(--jmz-accent-soft);
  animation: think-blink 1s step-end infinite;
}
@keyframes think-blink { 50% { opacity: 0; } }

.jmz-ai-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--jmz-err);
}
.jmz-ai-link {
  border: 0;
  background: transparent;
  color: var(--jmz-accent-soft);
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}
.jmz-ai-link:hover { text-decoration: underline; }
.jmz-ai-msg__meta { font-size: 11px; color: var(--jmz-text-3); }

.jmz-ai-composer {
  flex: none;
  border-top: 1px solid var(--jmz-border);
  padding: 10px 12px 9px;
  background: #0d0f14;
}
.jmz-ai-inputbox {
  border: 1px solid var(--jmz-border);
  border-radius: var(--jmz-radius);
  background: var(--jmz-panel);
  padding: 3px 6px 5px;
}
.jmz-ai-inputbox--disabled { opacity: 0.6; }
.jmz-ai-inputbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 6px 3px;
}
.jmz-ai-send {
  min-width: 56px;
  height: 26px;
  margin-left: 4px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid rgba(79, 124, 255, 0.5);
  background: rgba(79, 124, 255, 0.22);
  color: #d5e0ff;
  font-size: 11.5px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition: 0.15s;
}
.jmz-ai-send:hover:not(:disabled) { background: rgba(79, 124, 255, 0.32); }
.jmz-ai-send:disabled { opacity: 0.45; cursor: not-allowed; }
.jmz-ai-send--stop {
  border-color: rgba(255, 106, 106, 0.5);
  background: rgba(255, 106, 106, 0.18);
  color: #ffd2d2;
}
.jmz-ai-send--stop:hover { background: rgba(255, 106, 106, 0.28); }
.jmz-ai-footline {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
  font-size: 10.5px;
  color: var(--jmz-text-3);
}

.jmz-ai-results {
  flex: none;
  width: calc(var(--ai-card) * 3 + var(--ai-gap) * 2 + 28px);
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.jmz-ai-results-hd {
  height: 44px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmz-ai-results-hd__t { font-size: 12px; color: var(--jmz-text-3); letter-spacing: 0.4px; }
.jmz-ai-count {
  font-size: 11px;
  color: var(--jmz-accent-soft);
  border: 1px solid rgba(79, 124, 255, 0.32);
  border-radius: 999px;
  padding: 1px 8px;
}
.jmz-ai-results-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  scrollbar-width: thin;
  scrollbar-color: #2c313c transparent;
}
.jmz-ai-results-body::-webkit-scrollbar { width: 8px; }
.jmz-ai-results-body::-webkit-scrollbar-thumb { background: #2c313c; border-radius: 8px; }

.jmz-ai-results-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
}
.jmz-ai-results-empty__t { font-size: 12px; color: var(--jmz-text-2); }
.jmz-ai-results-empty__d { font-size: 11.5px; color: var(--jmz-text-3); line-height: 1.65; max-width: 440px; }

/* 复用通用卡片：固定 3 列铺满结果区（卡宽由 --ai-card 控制，比本地管理略小） */
.jmz-ai-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--ai-gap);
  align-content: start;
}

.jmz-ai-gate {
  position: absolute;
  inset: 0;
  background: rgba(10, 11, 14, 0.94);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 5;
}
.jmz-ai-gate__card {
  width: 520px;
  max-width: 90%;
  border: 1px solid var(--jmz-border);
  border-radius: var(--jmz-radius-lg);
  background: var(--jmz-panel);
  box-shadow: var(--jmz-shadow-2);
  padding: 22px 24px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.jmz-ai-gate__title { font-size: 15px; font-weight: 600; }
.jmz-ai-gate__desc { font-size: 12px; color: var(--jmz-text-3); line-height: 1.7; }
.jmz-ai-gate__need { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.jmz-ai-gate__item {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--jmz-text-2);
  border: 1px solid var(--jmz-border);
  border-radius: 999px;
  padding: 3px 9px;
}
.jmz-ai-gate__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--jmz-err);
}
.jmz-ai-gate__item--ok .jmz-ai-gate__dot { background: var(--jmz-ok); }
.jmz-ai-gate__v { color: var(--jmz-text-3); }
.jmz-ai-gate__btns { display: flex; gap: 8px; margin-top: 4px; }
.jmz-ai-gate__tip { font-size: 11px; color: var(--jmz-text-3); line-height: 1.6; }

@media (max-width: 1280px) {
  .jmz-ai { --ai-card: 140px; --ai-gap: 10px; }
}
</style>
