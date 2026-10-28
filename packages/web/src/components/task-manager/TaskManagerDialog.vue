<template>
  <n-modal
    v-model:show="model"
    class="tm-modal"
    :mask-closable="false"
    style="width:95vw;max-width:1100px;height:92vh"
  >
    <div class="tm-shell" :style="cssVars">
      <header class="tm-header">
        <span class="tm-title">下载任务</span>
        <div class="tm-toolbar">
          <div class="tm-group">
            <n-tooltip trigger="hover">
              <template #trigger>
                <n-button quaternary circle size="medium" type="primary" @click="openAdd">
                  <template #icon><n-icon :component="AddCircle" size="20" /></template>
                </n-button>
              </template>
              添加下载
            </n-tooltip>
          </div>
          <div class="tm-group">
            <n-tooltip trigger="hover">
              <template #trigger>
                <n-button quaternary circle size="medium" type="success" :disabled="!selectedIds.length" @click="onStart">
                  <template #icon><n-icon :component="CaretForwardCircle" size="20" /></template>
                </n-button>
              </template>
              开始 / 重试任务
            </n-tooltip>
            <n-tooltip trigger="hover">
              <template #trigger>
                <n-button quaternary circle size="medium" type="warning" :disabled="!selectedIds.length" @click="onPause">
                  <template #icon><n-icon :component="PauseCircle" size="20" /></template>
                </n-button>
              </template>
              暂停任务
            </n-tooltip>
            <n-tooltip trigger="hover">
              <template #trigger>
                <n-button quaternary circle size="medium" type="error" :disabled="!selectedIds.length" @click="showRemove = true">
                  <template #icon><n-icon :component="TrashBin" size="20" /></template>
                </n-button>
              </template>
              删除任务
            </n-tooltip>
          </div>
          <div class="tm-group tm-group--search">
            <n-select
              v-if="labelOptions.length"
              class="tm-label-select"
              size="small"
              clearable
              filterable
              placeholder="全部标签"
              :value="labelFilter === 'all' ? null : labelFilter"
              :options="labelOptions"
              @update:value="(v: string | null) => (labelFilter = v ?? 'all')"
            />
            <n-input v-model:value="keyword" size="small" clearable placeholder="搜索名称 / 编码">
              <template #prefix><n-icon :component="SearchOutline" /></template>
            </n-input>
          </div>
        </div>
        <n-button quaternary circle size="small" class="tm-close" title="关闭" @click="model = false">
          <template #icon><n-icon :component="CloseOutline" size="20" /></template>
        </n-button>
      </header>

      <div class="tm-chips">
        <button
          type="button"
          class="tm-chip"
          :class="{ 'tm-chip--active': statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          全部<span class="tm-chip-n">{{ tasksStore.tasks.length }}</span>
        </button>
        <button
          v-for="s in tasksStore.statuses"
          :key="s.status"
          type="button"
          class="tm-chip"
          :class="{ 'tm-chip--active': statusFilter === s.status }"
          @click="statusFilter = statusFilter === s.status ? 'all' : s.status"
        >
          {{ s.label }}<span class="tm-chip-n">{{ statusCounts[s.status] || 0 }}</span>
        </button>
      </div>

      <div class="tm-main">
        <TaskTable
          class="tm-content"
          :tasks="filteredTasks"
          :selected-ids="selectedIds"
          :sort-key="sortKey"
          :sort-order="sortOrder"
          @update:selected-ids="selectedIds = $event"
          @open="onOpen"
          @retry="onRetry"
          @sort="onSort"
        />
      </div>

      <footer class="tm-footer">
        <TaskStatusBar :tasks="tasksStore.tasks" />
        <span v-if="selectedIds.length" class="tm-selected">已选中 {{ selectedIds.length }} 项</span>
      </footer>
    </div>
  </n-modal>

  <n-modal v-model:show="showAdd" :mask-closable="false" style="width:90vw;max-width:600px">
    <n-card title="添加下载任务" style="width:100%">
      <AddTaskForm ref="addFormRef" :loading="addSubmitting" @submit="handleAdd" @close="closeAdd" />
    </n-card>
  </n-modal>

  <n-modal v-model:show="showRemove" preset="card" title="确认删除" style="width:400px" :bordered="false">
    <n-text>确定要删除选中的下载任务吗？</n-text>
    <n-checkbox v-model:checked="removeFiles" style="margin-top:12px">同时删除本地文件</n-checkbox>
    <template #footer>
      <n-space justify="end">
        <n-button @click="showRemove = false">取消</n-button>
        <n-button type="error" @click="onRemove">删除</n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { ref, computed, inject, watch, nextTick, provide, type Ref } from 'vue'
import {
  NCard, NIcon, NModal, NInput, NSelect, NButton, NSpace, NText, NCheckbox, NTooltip,
  useThemeVars,
} from 'naive-ui'
import {
  AddCircle, CaretForwardCircle, CloseOutline, PauseCircle, SearchOutline, TrashBin,
} from '@vicons/ionicons5'
import type { StatusDef, TaskItem } from '@/types'
import { postJson } from '@/api'
import { useJmTasksStore } from '@/stores/jmTasks'
import { useZipReader } from '@/composables/useZipReader'
import AddTaskForm from './AddTaskForm.vue'
import TaskStatusBar from './TaskStatusBar.vue'
import TaskTable from './TaskTable.vue'

const model = defineModel<boolean>('show', { required: true })

const tasksStore = useJmTasksStore()
const themeVars = useThemeVars()
const { openComic } = useZipReader()
const sendWs = inject<(msg: string) => void>('sendWs', () => {})
const harmonyEnabled = inject<Ref<boolean>>('harmonyEnabled', ref(false))
const applyHarmony = inject<() => void>('applyHarmony', () => {})

// 状态定义：转发给子组件（原包通过 provide('statuses') 注入）
const statusesRef = computed<StatusDef[]>(() => tasksStore.statuses as StatusDef[])
provide('statuses', statusesRef)

const cssVars = computed(() => ({
  '--tm-card': themeVars.value.cardColor,
  '--tm-body': themeVars.value.bodyColor,
  '--tm-text1': themeVars.value.textColor1,
  '--tm-text2': themeVars.value.textColor2,
  '--tm-text3': themeVars.value.textColor3,
  '--tm-border': themeVars.value.borderColor,
  '--tm-divider': themeVars.value.dividerColor,
  '--tm-table': themeVars.value.tableColor,
  '--tm-table-hover': themeVars.value.tableColorHover,
  '--tm-primary': themeVars.value.primaryColor,
  '--tm-error': themeVars.value.errorColor,
}))

// ── 筛选 / 排序 ──────────────────────────────────────
const statusFilter = ref('all')
const labelFilter = ref('all')
const keyword = ref('')
const sortKey = ref('addedDate')
const sortOrder = ref<'asc' | 'desc'>('desc')

function onSort(key: string) {
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortOrder.value = (key === 'addedDate' || key === 'completedDate') ? 'desc' : 'asc'
  }
}

const STATUS_ORDER: Record<string, number> = {
  downloading: 0, waiting: 1, paused: 2, error: 3, completed: 4,
}

// chips 计数
const statusCounts = computed<Record<string, number>>(() => {
  const m: Record<string, number> = {}
  for (const t of tasksStore.tasks) m[t.status] = (m[t.status] || 0) + 1
  return m
})
const labelCounts = computed(() => {
  const m = new Map<string, number>()
  for (const t of tasksStore.tasks) for (const l of t.labels || []) m.set(l, (m.get(l) || 0) + 1)
  return m
})
const labelOptions = computed(() =>
  [...labelCounts.value.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ label: `${name} (${count})`, value: name }))
)

const filteredTasks = computed<TaskItem[]>(() => {
  void tasksStore._taskVersion
  let list = tasksStore.tasks
  if (statusFilter.value !== 'all') list = list.filter((t) => t.status === statusFilter.value)
  if (labelFilter.value !== 'all') list = list.filter((t) => (t.labels || []).includes(labelFilter.value))
  const kw = keyword.value.trim().toLowerCase()
  if (kw) {
    list = list.filter((t) =>
      String(t.name || '').toLowerCase().includes(kw) || String(t.number).includes(kw)
    )
  }
  const dir = sortOrder.value === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    let r = 0
    switch (sortKey.value) {
      case 'name': r = String(a.name || '').localeCompare(String(b.name || '')); break
      case 'status': r = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9); break
      case 'progress': r = (Number(a.progress) || 0) - (Number(b.progress) || 0); break
      case 'completedDate': r = (a.completedDate || 0) - (b.completedDate || 0); break
      case 'addedDate':
      default: r = (a.addedDate || 0) - (b.addedDate || 0); break
    }
    return r * dir
  })
})

// ── 选中 ─────────────────────────────────────────────
const selectedIds = ref<number[]>([])

// ── 删除确认 ─────────────────────────────────────────
const showRemove = ref(false)
const removeFiles = ref(false)

// ── 添加弹窗 ─────────────────────────────────────────
const showAdd = ref(false)
const addSubmitting = ref(false)
const addFormRef = ref<InstanceType<typeof AddTaskForm> | null>(null)

function openAdd() {
  showAdd.value = true
  addFormRef.value?.reset()
}
function closeAdd() {
  showAdd.value = false
  addFormRef.value?.reset()
}

async function handleAdd(payload: any) {
  addSubmitting.value = true
  try {
    if (payload.type === 'query') {
      const { number, episodes, cover, title, tags, withMeta } = payload
      for (const ep of episodes) {
        await postJson(`/comics/${number}/download`, {
          episodeNumber: Number(ep.id),
          downloadLabel: '',
          coverUrl: cover,
          title,
          episodeTitle: ep.name,
          tags,
          withMeta,
        })
      }
    } else {
      const { numbers, withMeta } = payload
      await Promise.all(numbers.map((num: number) => postJson(`/comics/${num}/batch-add`, { withMeta })))
    }
    closeAdd()
  } finally {
    addSubmitting.value = false
  }
}

// ── 任务操作 ─────────────────────────────────────────
function onStart() {
  selectedIds.value.forEach((id) => sendWs(JSON.stringify({ type: 'start', id })))
}
function onPause() {
  selectedIds.value.forEach((id) => sendWs(JSON.stringify({ type: 'pause', id })))
}
function onRetry(id: number) {
  sendWs(JSON.stringify({ type: 'start', id }))
}
function onRemove() {
  selectedIds.value.forEach((id) => sendWs(JSON.stringify({ type: 'remove', id, deleteFiles: removeFiles.value })))
  selectedIds.value = []
  showRemove.value = false
  removeFiles.value = false
}
function onOpen(id: number) {
  const task = tasksStore.tasks.find((t) => t.id === id)
  const n = task?.number ?? id
  openComic(n, String(n), task?.name || `JM${n}`)
}

// 打开弹窗时重新应用和谐模式（缩略图是动态渲染的）
watch(model, (show) => {
  if (show && harmonyEnabled.value) nextTick(() => applyHarmony())
})
</script>

<style scoped>
.tm-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--tm-card);
  border: 1px solid var(--tm-divider);
  border-radius: 10px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
}
.tm-header {
  height: 56px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 10px 0 16px;
  border-bottom: 1px solid var(--tm-divider);
  background: var(--tm-card);
}
.tm-close { flex-shrink: 0; color: var(--tm-text2); }
.tm-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: var(--tm-text1);
  white-space: nowrap;
  flex-shrink: 0;
}
.tm-title::before {
  content: '';
  width: 3px;
  height: 16px;
  border-radius: 2px;
  background: var(--tm-primary);
}
.tm-toolbar {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.tm-group {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-left: 12px;
  border-left: 1px solid var(--tm-border);
  flex-shrink: 0;
}
.tm-group:first-child { border-left: none; padding-left: 0; }
.tm-group--search {
  flex: 1;
  min-width: 0;
  justify-content: flex-end;
  gap: 8px;
}
.tm-group--search .n-input {
  flex: 1 1 auto;
  width: auto;
  min-width: 96px;
  max-width: 320px;
}
.tm-label-select { width: 122px; flex-shrink: 0; }

/* 筛选 chips 行 */
.tm-chips {
  height: 42px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  overflow-x: auto;
  overflow-y: hidden;
  border-bottom: 1px solid var(--tm-divider);
  background: var(--tm-card);
  scrollbar-width: thin;
}
.tm-chip {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 11px;
  font-size: 12px;
  font-family: inherit;
  color: var(--tm-text2);
  background: transparent;
  border: 1px solid var(--tm-border);
  border-radius: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s, background-color 0.15s, border-color 0.15s;
}
.tm-chip:hover {
  color: var(--tm-text1);
  border-color: color-mix(in srgb, var(--tm-primary) 55%, transparent);
}
.tm-chip--active {
  color: var(--tm-primary);
  background: color-mix(in srgb, var(--tm-primary) 18%, transparent);
  border-color: color-mix(in srgb, var(--tm-primary) 60%, transparent);
}
.tm-chip-n {
  font-size: 11px;
  color: var(--tm-text3);
  font-variant-numeric: tabular-nums;
}
.tm-chip--active .tm-chip-n { color: var(--tm-primary); }

.tm-main {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.tm-content { flex: 1; min-width: 0; }

.tm-footer {
  height: 32px;
  flex-shrink: 0;
  border-top: 1px solid var(--tm-divider);
  display: flex;
  align-items: center;
  padding: 0 12px 0 14px;
  background: var(--tm-card);
}
.tm-selected {
  margin-left: auto;
  font-size: 12px;
  color: var(--tm-primary);
  white-space: nowrap;
}
</style>
