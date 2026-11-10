<template>
  <n-form label-placement="top">
    <n-radio-group v-model:value="mode" class="tm-mode-radio">
      <n-radio-button value="query">查询添加</n-radio-button>
      <n-radio-button value="batch">批量添加</n-radio-button>
    </n-radio-group>

    <template v-if="mode === 'query'">
      <n-form-item label="JM 编码" required>
        <n-input v-model:value="addNumber" placeholder="输入 JM 编码" :disabled="loading" @keyup.enter="fetchInfo" />
      </n-form-item>
      <n-button @click="fetchInfo" :loading="addLoading" :disabled="!addNumber.trim()">查询</n-button>
      <template v-if="fetchedInfo">
        <div class="tm-add-preview">
          <img v-if="fetchedInfo.cover" class="tm-add-cover xxx-img" width="52" height="52" :src="fetchedInfo.cover" alt="" />
          <div class="tm-add-detail">
            <div class="tm-add-title">JM{{ fetchedInfo.id }} <span class="xxx-text">{{ fetchedInfo.name }}</span></div>
            <n-tag v-if="fetchedInfo.allDone" type="success" size="small">已完成</n-tag>
            <div v-else-if="fetchedInfo.series.length > 1" class="tm-add-ep-label">{{ fetchedInfo.series.length }} 话</div>
            <div v-else class="tm-add-ep-label">单集漫画</div>
          </div>
        </div>
        <div v-if="fetchedInfo.series.length > 1" class="tm-ep-list">
          <div class="tm-ep-head">
            <n-checkbox v-model:checked="allChecked" :indeterminate="epSomeChecked" />全选
          </div>
          <div v-for="ep in fetchedInfo.series" :key="ep.id" class="tm-ep-row">
            <n-checkbox v-model:checked="epChecked[ep.id]" />
            <span class="tm-ep-num">JM{{ ep.id }}</span>
            <span class="tm-ep-title xxx-text">{{ ep.name }}</span>
            <span v-if="ep.done" class="tm-ep-done"><n-tag type="success" size="small">已完成</n-tag></span>
          </div>
        </div>
        <n-checkbox v-model:checked="withMeta" style="margin-top:10px">附带作品信息</n-checkbox>
      </template>
    </template>

    <template v-else>
      <n-form-item label="JM 编码（每行一个，支持标题行）">
        <n-input v-model:value="batchText" type="textarea" placeholder="501488&#10;501489&#10;501490" :rows="6" />
      </n-form-item>
      <n-space>
        <n-button @click="pickFile">选择文件</n-button>
        <input ref="fileInput" type="file" accept=".txt,text/plain" style="display:none" @change="onFilePicked" />
        <span v-if="batchCount" class="tm-batch-count">共解析到 {{ batchCount }} 个 JM 编码</span>
      </n-space>
      <n-checkbox v-model:checked="withMetaBatch" style="margin-top:10px">附带作品信息</n-checkbox>
    </template>

    <div class="tm-add-footer">
      <n-space justify="end">
        <n-button @click="emit('close')" :disabled="loading">取消</n-button>
        <n-button type="primary" :loading="loading" :disabled="!canSubmit" @click="onSubmit">添加</n-button>
      </n-space>
    </div>
  </n-form>
</template>

<script setup lang="ts">
import { ref, reactive, computed } from 'vue'
import { postJson } from '@/api'

const props = defineProps<{ loading?: boolean }>()
const emit = defineEmits<{
  submit: [payload: Record<string, any>]
  close: []
}>()

const mode = ref<'query' | 'batch'>('query')

// --- 查询添加 ---
const addNumber = ref('')
const addLoading = ref(false)
const withMeta = ref(true)

interface SeriesInfo { id: string; name: string; done?: boolean }
interface FetchedInfo {
  id: number
  name: string
  cover: string
  series: SeriesInfo[]
  allDone?: boolean
  tags?: string[]
}

const fetchedInfo = ref<FetchedInfo | null>(null)
const epChecked = reactive<Record<string, boolean>>({})

const epAllChecked = computed(() => {
  const eps = fetchedInfo.value?.series
  return eps ? eps.every((e) => epChecked[e.id]) : false
})
const epSomeChecked = computed(() => {
  const eps = fetchedInfo.value?.series
  return eps ? eps.some((e) => epChecked[e.id]) && !epAllChecked.value : false
})
const allChecked = computed({
  get: () => epAllChecked.value,
  set: (val: boolean) => {
    for (const ep of fetchedInfo.value?.series || []) epChecked[ep.id] = val
  },
})

async function fetchInfo() {
  const num = addNumber.value.trim()
  if (!num) return
  addLoading.value = true
  fetchedInfo.value = null
  try {
    const j = await postJson(`/comics/${num}/fetch-meta`)
    if (!j.ok) throw new Error(j.msg || j.message || '查询失败')
    // 接口返回 { comic: {...}, allDone }
    const c = j.comic || {}
    const series: SeriesInfo[] = Array.isArray(c.series) ? c.series : []
    fetchedInfo.value = {
      id: Number(c.id) || Number(num),
      name: String(c.name || ''),
      cover: String(c.cover || ''),
      series,
      allDone: !!j.allDone,
      tags: Array.isArray(c.tags) ? c.tags : [],
    }
    for (const ep of series) if (!ep.done) epChecked[ep.id] = true
  } catch {
    fetchedInfo.value = null
  } finally {
    addLoading.value = false
  }
}

// --- 批量添加 ---
const batchText = ref('')
const fileInput = ref<HTMLInputElement>()
const withMetaBatch = ref(true)

function pickFile() { fileInput.value?.click() }

function onFilePicked(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => { batchText.value = (reader.result as string) || '' }
  reader.readAsText(file)
  input.value = ''
}

function extractNumbers(text: string): number[] {
  const nums: number[] = []
  for (const line of text.split('\n')) {
    const digits = line.trim().replace(/\D/g, '')
    if (!digits) continue
    const n = Number(digits)
    if (Number.isFinite(n) && n > 0) nums.push(n)
  }
  return nums
}
const batchNumbers = computed(() => extractNumbers(batchText.value))
const batchCount = computed(() => batchNumbers.value.length)

// --- 通用 ---
const canSubmit = computed(() => {
  if (props.loading) return false
  if (mode.value === 'query') {
    const info = fetchedInfo.value
    if (!info) return false
    if (info.series.length > 1) return Object.values(epChecked).some(Boolean)
    return !info.allDone
  }
  return batchNumbers.value.length > 0
})

function onSubmit() {
  if (mode.value === 'query') {
    const info = fetchedInfo.value!
    const eps = info.series.length > 1
      ? info.series.filter((e) => epChecked[e.id])
      : info.allDone ? [] : [{ id: String(info.id), name: '' }]
    emit('submit', {
      type: 'query',
      number: info.id,
      episodes: eps,
      cover: info.cover,
      title: info.name,
      tags: info.tags,
      withMeta: withMeta.value,
    })
  } else {
    emit('submit', { type: 'batch', numbers: batchNumbers.value, withMeta: withMetaBatch.value })
  }
}

function reset() {
  mode.value = 'query'
  addNumber.value = ''
  fetchedInfo.value = null
  batchText.value = ''
}
defineExpose({ reset })
</script>

<style scoped>
.tm-mode-radio { margin-bottom: 12px; }

.tm-add-preview {
  display: flex;
  gap: 12px;
  margin-top: 12px;
  padding: 10px;
  background: var(--tm-body);
  border-radius: 6px;
  border: 1px solid var(--tm-border);
}
.tm-add-cover {
  width: 52px;
  height: 52px;
  object-fit: cover;
  border-radius: 4px;
  background: var(--tm-table);
  flex-shrink: 0;
}
.tm-add-detail {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.tm-add-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--tm-text1);
  margin-bottom: 4px;
}
.tm-add-ep-label {
  font-size: 12px;
  color: var(--tm-text2);
}
.tm-ep-list {
  margin-top: 10px;
  border: 1px solid var(--tm-border);
  border-radius: 6px;
  background: var(--tm-body);
  max-height: 180px;
  overflow-y: auto;
}
.tm-ep-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--tm-border);
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--tm-body);
}
.tm-ep-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 13px;
  border-bottom: 1px solid var(--tm-border);
  overflow: hidden;
}
.tm-ep-row:last-child { border-bottom: none; }
.tm-ep-num { font-weight: 700; color: var(--tm-text2); font-variant-numeric: tabular-nums; }
.tm-ep-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--tm-text1);
}
.tm-ep-done { margin-left: auto; flex-shrink: 0; display: flex; }
.tm-batch-count { font-size: 12px; color: var(--tm-text2); align-self: center; }
.tm-add-footer { margin-top: 16px; }
</style>
