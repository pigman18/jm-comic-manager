<template>
  <n-modal
    v-model:show="model"
    :mask-closable="false"
    style="width:min(1100px,95vw)"
  >
    <div class="jmz-dialog tm-shell" :style="cssVars">
      <header class="jmz-dialog__head">
        <button type="button" class="tm-ib tm-ib--gear" title="打开设置" @click="emit('open-settings')">
          <n-icon :component="SettingsOutline" size="17" />
        </button>
        <span class="jmz-dialog__title">下载任务</span>
        <span class="jmz-dialog__count">{{ tasksStore.tasks.length }} 个任务</span>
        <span class="jmz-dialog__spacer" />
        <div class="tm-group">
          <button type="button" class="tm-ib tm-ib--add" title="添加下载" @click="openAdd">
            <n-icon :component="AddCircle" size="18" />
          </button>
        </div>
        <div class="tm-group">
          <button type="button" class="tm-ib tm-ib--start" title="开始 / 重试任务" :disabled="!selectedIds.length" @click="onStart">
            <n-icon :component="CaretForwardCircle" size="18" />
          </button>
          <button type="button" class="tm-ib tm-ib--pause" title="暂停任务" :disabled="!selectedIds.length" @click="onPause">
            <n-icon :component="PauseCircle" size="18" />
          </button>
          <button type="button" class="tm-ib tm-ib--del" title="删除任务" :disabled="!selectedIds.length" @click="showRemove = true">
            <n-icon :component="TrashBin" size="18" />
          </button>
        </div>
        <button type="button" class="jmz-dialog__close" title="关闭" @click="model = false">
          <n-icon :component="CloseOutline" size="18" />
        </button>
      </header>

      <div class="jmz-dialog-tabs">
        <button
          type="button"
          class="jmz-dialog-tab"
          :class="{ 'jmz-dialog-tab--active': statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          全部<span class="jmz-dialog-tab__n">{{ tasksStore.tasks.length }}</span>
        </button>
        <button
          v-for="s in tasksStore.statuses"
          :key="s.status"
          type="button"
          class="jmz-dialog-tab"
          :class="{ 'jmz-dialog-tab--active': statusFilter === s.status }"
          @click="statusFilter = statusFilter === s.status ? 'all' : s.status"
        >
          {{ s.label }}<span class="jmz-dialog-tab__n">{{ statusCounts[s.status] || 0 }}</span>
        </button>
      </div>

      <div class="jmz-dialog__body">
        <div class="tm-toolbar">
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
          <n-input v-model:value="keyword" size="small" clearable placeholder="搜索名称 / 编码" class="tm-search">
            <template #prefix><n-icon :component="SearchOutline" /></template>
          </n-input>
          <span class="jmz-dialog__spacer" />
          <span class="tm-hint">共 {{ tasksStore.tasks.length }} 个任务</span>
        </div>

        <div class="tm-tablewrap">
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
      </div>

      <footer class="jmz-dialog__foot">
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
  NCard, NIcon, NModal, NInput, NSelect, NButton, NSpace, NText, NCheckbox,
  useThemeVars,
} from 'naive-ui'
import {
  AddCircle, CaretForwardCircle, CloseOutline, PauseCircle, SearchOutline, SettingsOutline, TrashBin,
} from '@vicons/ionicons5'
import type { StatusDef, TaskItem } from '@/types'
import { postJson } from '@/api'
import { useJmTasksStore } from '@/stores/jmTasks'
import { useZipReader } from '@/composables/useZipReader'
import AddTaskForm from './AddTaskForm.vue'
import TaskStatusBar from './TaskStatusBar.vue'
import TaskTable from './TaskTable.vue'

const model = defineModel<boolean>('show', { required: true })
const emit = defineEmits<{ 'open-settings': [] }>()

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
  height: min(760px, 88vh);
}
.tm-close { flex-shrink: 0; color: var(--jmz-text-2); }
.tm-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.tm-ib {
  width: 28px;
  height: 28px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--jmz-border);
  border-radius: 50%;
  background: transparent;
  color: var(--jmz-text-2);
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}
.tm-ib:hover:not(:disabled) {
  color: var(--jmz-text);
  border-color: var(--jmz-border-hi);
  background: rgba(255, 255, 255, 0.05);
}
.tm-ib:disabled { opacity: 0.45; cursor: not-allowed; }
.tm-ib--add { color: var(--jmz-accent-soft); }
.tm-ib--start { color: var(--jmz-ok); }
.tm-ib--pause { color: var(--jmz-warn); }
.tm-ib--del { color: var(--jmz-err); }
.tm-ib--gear { color: var(--jmz-text-3); margin-right: 2px; }
.tm-ib--gear:hover:not(:disabled) { color: var(--jmz-text); }

/* 表头上方的搜索行（外壳统一后，搜索从标题栏移到内容区） */
.tm-toolbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}
.tm-search {
  flex: 1 1 auto;
  max-width: 320px;
  min-width: 120px;
}
.tm-label-select { width: 140px; flex-shrink: 0; }
.tm-hint {
  font-size: 11px;
  color: var(--jmz-text-3);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* 表格：与设置窗同宽的 1px 边框 + 6px 圆角面板 */
.tm-tablewrap {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  border-radius: var(--jmz-radius-sm);
}
.tm-content { flex: 1; min-width: 0; height: 100%; }

.tm-selected {
  margin-left: auto;
  font-size: 12px;
  color: var(--tm-primary);
  white-space: nowrap;
}
</style>
