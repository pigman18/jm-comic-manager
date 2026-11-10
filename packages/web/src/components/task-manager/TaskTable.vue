<template>
  <div class="tm-table">
    <div class="tm-body">
      <div class="tm-canvas">
        <div class="tm-head">
          <div class="tm-hcell tm-hcell--check">
            <input ref="headerCheckboxRef" type="checkbox" :checked="allChecked" @change="onToggleAll" />
          </div>
          <div class="tm-hcell tm-hcell--name" @click="onSort('name')">
            名称<span class="tm-sort">{{ sortMark('name') }}</span>
          </div>
          <div class="tm-hcell tm-hcell--status" @click="onSort('status')">
            状态<span class="tm-sort">{{ sortMark('status') }}</span>
          </div>
          <div class="tm-hcell tm-hcell--progress" @click="onSort('progress')">
            进度 / 速度<span class="tm-sort">{{ sortMark('progress') }}</span>
          </div>
          <div class="tm-hcell tm-hcell--time tm-hcell--added" @click="onSort('addedDate')">
            添加时间<span class="tm-sort">{{ sortMark('addedDate') }}</span>
          </div>
          <div class="tm-hcell tm-hcell--time tm-hcell--done" @click="onSort('completedDate')">
            完成时间<span class="tm-sort">{{ sortMark('completedDate') }}</span>
          </div>
        </div>

        <template v-if="tasks.length">
          <div
            v-for="(task, i) in tasks"
            :key="task.id"
            class="tm-row"
            :class="{ 'tm-row--selected': isSelected(task.id) }"
            :title="task.name || `JM${task.number}`"
            @click="onRowClick(task.id, i, $event)"
          >
            <div class="tm-cell tm-cell--check">
              <input type="checkbox" :checked="isSelected(task.id)" style="pointer-events:none" />
            </div>
            <div class="tm-cell tm-cell--name">
              <img v-if="task.coverBase64" class="tm-thumb xxx-img" width="30" height="30" :src="task.coverBase64" alt="" />
              <span
                class="tm-name"
                :class="{ 'tm-name--link': task.status === 'completed' }"
                @click.stop="onNameClick(task)"
              >{{ displayName(task) }}</span>
            </div>
            <div class="tm-cell tm-cell--status">
              <div class="tm-status-line">
                <n-tag :type="statusType(task.status)" size="small">{{ statusLabel(task.status) }}</n-tag>
                <n-button
                  v-if="task.status === 'error'"
                  size="tiny"
                  type="warning"
                  secondary
                  class="tm-retry"
                  @click.stop="emit('retry', task.id)"
                >重试</n-button>
              </div>
              <span
                v-if="task.status !== 'completed' && task.stepStatus"
                class="tm-step"
                :style="task.stepStatus.color ? { color: task.stepStatus.color } : {}"
              >{{ maskText(task.stepStatus.label) }}</span>
              <span v-else-if="task.status === 'error' && task.error" class="tm-step tm-error">{{ maskText(task.error) }}</span>
            </div>
            <div class="tm-cell tm-cell--progress">
              <div class="tm-bar-track">
                <div class="tm-bar-fill" :style="{ width: Math.min(pct(task), 100) + '%' }" />
                <span class="tm-pct">{{ pct(task) }}%</span>
              </div>
              <div class="tm-size">{{ sizeText(task) }}<template v-if="speedText(task) !== '-'"> · {{ speedText(task) }}</template></div>
            </div>
            <div class="tm-cell tm-cell--time tm-cell--added">{{ formatDateTime(task.addedDate) }}</div>
            <div class="tm-cell tm-cell--time tm-cell--done">{{ task.completedDate ? formatDateTime(task.completedDate) : '-' }}</div>
          </div>
        </template>
        <div v-else class="tm-empty">暂无下载任务</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, watch, type Ref } from 'vue'
import type { StatusDef, TaskItem } from '@/types'
import { formatDateTime, formatSize } from '@/utils/format'

const props = defineProps<{
  tasks: TaskItem[]
  selectedIds: number[]
  sortKey: string
  sortOrder: 'asc' | 'desc'
}>()

const emit = defineEmits<{
  'update:selectedIds': [ids: number[]]
  open: [id: number]
  retry: [id: number]
  sort: [key: string]
}>()

const statuses = inject<Ref<StatusDef[]>>('statuses', { value: [] } as unknown as Ref<StatusDef[]>)
const harmonyEnabled = inject<Ref<boolean>>('harmonyEnabled', ref(false))
const harmonyText = inject<(t: string) => string>('harmonyText', (t: string) => t)

const STATUS_TYPE: Record<string, 'default' | 'info' | 'success' | 'warning' | 'error'> = {
  downloading: 'info',
  waiting: 'info',
  paused: 'warning',
  completed: 'success',
  error: 'error',
}

function statusType(s: string) { return STATUS_TYPE[s] || 'default' }
function statusLabel(s: string) { return statuses.value.find((x) => x.status === s)?.label || s }
function displayName(task: TaskItem) {
  const name = task.name || `JM${task.number}`
  return harmonyEnabled.value ? harmonyText(name) : name
}
function maskText(s?: string) {
  if (!s) return s
  return harmonyEnabled.value ? harmonyText(s) : s
}

function pct(task: TaskItem) { return Math.round(Math.min(Number(task.progress) || 0, 1) * 100) }

function sizeText(task: TaskItem) {
  return task.totalSize > 0 || task.downloadedSize > 0
    ? `${formatSize(task.downloadedSize)} / ${formatSize(task.totalSize)}`
    : '-'
}

function speedText(task: TaskItem) {
  if (task.status === 'downloading') {
    if (task.speed > 0) return `${formatSize(task.speed)}/s`
    const elapsed = (Date.now() - task.addedDate) / 1000
    if (task.downloadedSize > 0 && elapsed > 0) return `${formatSize(task.downloadedSize / elapsed)}/s`
    return '-'
  }
  return task.status === 'completed' ? '已完成' : '-'
}

function isSelected(id: number) { return props.selectedIds.includes(id) }

const allChecked = computed(() => props.tasks.length > 0 && props.selectedIds.length === props.tasks.length)
const someChecked = computed(() => props.selectedIds.length > 0 && !allChecked.value)

const headerCheckboxRef = ref<HTMLInputElement | null>(null)
watch(someChecked, (v) => { if (headerCheckboxRef.value) headerCheckboxRef.value.indeterminate = v }, { immediate: true })

function onToggleAll(e: Event) {
  const checked = (e.target as HTMLInputElement).checked
  emit('update:selectedIds', checked ? props.tasks.map((t) => t.id) : [])
}

function onRowClick(id: number, index: number, ev: MouseEvent) {
  if (ev.shiftKey && props.selectedIds.length) {
    const ids = props.tasks.map((t) => t.id)
    const last = ids.indexOf(props.selectedIds[props.selectedIds.length - 1])
    const cur = index
    const [a, b] = last <= cur ? [last, cur] : [cur, last]
    emit('update:selectedIds', ids.slice(a, b + 1))
    return
  }
  const next = [...props.selectedIds]
  const i = next.indexOf(id)
  if (i >= 0) next.splice(i, 1)
  else next.push(id)
  emit('update:selectedIds', next)
}

function onNameClick(task: TaskItem) {
  if (task.status === 'completed') emit('open', task.id)
}

function sortMark(key: string) {
  if (props.sortKey !== key) return ''
  return props.sortOrder === 'asc' ? ' ▲' : ' ▼'
}
function onSort(key: string) { emit('sort', key) }
</script>

<style scoped>
.tm-table {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.tm-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.tm-canvas {
  min-width: 780px;
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.tm-head {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  height: 34px;
  border-bottom: 1px solid var(--tm-border);
  background: var(--tm-table);
  flex-shrink: 0;
}
.tm-hcell {
  padding: 0 8px;
  font-weight: 600;
  font-size: 0.74rem;
  letter-spacing: 0.2px;
  color: var(--tm-text2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;
  box-sizing: border-box;
  user-select: none;
  transition: color 0.15s;
}
.tm-hcell:hover { color: var(--tm-text1); }
.tm-hcell--check { width: 36px; display: flex; align-items: center; justify-content: center; }
.tm-hcell--name { flex: 1; min-width: 200px; cursor: pointer; }
.tm-hcell--status { width: 150px; cursor: pointer; }
.tm-hcell--progress { width: 150px; cursor: pointer; }
.tm-hcell--time { width: 122px; cursor: pointer; }
.tm-sort { color: var(--tm-primary); }

.tm-row {
  display: flex;
  align-items: center;
  height: 42px;
  box-sizing: border-box;
  color: var(--tm-text1);
  background: var(--tm-table);
  border-bottom: 1px solid color-mix(in srgb, var(--tm-border) 45%, transparent);
  user-select: none;
  cursor: pointer;
  transition: background-color 0.12s;
}
.tm-row:hover { background: var(--tm-table-hover); }
.tm-row--selected,
.tm-row--selected:hover {
  background: color-mix(in srgb, var(--tm-primary) 20%, transparent);
  box-shadow: inset 3px 0 0 var(--tm-primary);
}

.tm-cell {
  padding: 0 8px;
  box-sizing: border-box;
  flex-shrink: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.tm-cell--check { width: 36px; display: flex; align-items: center; justify-content: center; }
.tm-cell--name { flex: 1; min-width: 200px; display: flex; align-items: center; gap: 8px; font-size: 0.78rem; }
.tm-thumb {
  width: 30px;
  height: 30px;
  object-fit: cover;
  border-radius: 4px;
  flex-shrink: 0;
  background: var(--tm-body);
}
.tm-name {
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: normal;
  line-height: 1.2;
  word-break: break-all;
}
.tm-name--link { color: var(--tm-primary); cursor: pointer; }
.tm-name--link:hover { text-decoration: underline; }

.tm-cell--status {
  width: 150px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 3px;
}
.tm-status-line { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.tm-status-line :deep(.n-tag) { flex-shrink: 0; }
.tm-step {
  max-width: 100%;
  font-size: 0.7rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--tm-text2);
}
.tm-error { color: var(--tm-error); }
.tm-retry { flex-shrink: 0; }

.tm-cell--progress { width: 150px; display: flex; flex-direction: column; justify-content: center; gap: 3px; }
.tm-bar-track {
  position: relative;
  height: 14px;
  background: color-mix(in srgb, var(--tm-border) 85%, transparent);
  border-radius: 4px;
  overflow: hidden;
  display: flex;
  align-items: center;
}
.tm-bar-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0;
  background: var(--tm-primary);
  border-radius: 4px;
  transition: width 0.3s ease;
}
.tm-pct {
  position: relative;
  z-index: 1;
  width: 100%;
  text-align: center;
  font-size: 0.66rem;
  line-height: 1;
  color: #fff;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 0 3px rgba(0, 0, 0, 0.55);
}
.tm-size {
  font-size: 0.62rem;
  color: var(--tm-text3);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tm-cell--time { width: 122px; font-size: 0.72rem; color: var(--tm-text2); }

.tm-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
  font-size: 0.85rem;
  color: var(--tm-text3);
}

.tm-head input[type='checkbox'],
.tm-cell--check input[type='checkbox'] {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--tm-primary);
  cursor: pointer;
}
</style>
