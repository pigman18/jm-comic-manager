<template>
  <div class="jmz-host-list">
    <n-radio-group
      :value="activeHost"
      :disabled="saving"
      class="jmz-host-group"
      @update:value="onSelect"
    >
      <div
        v-for="h in hosts"
        :key="h"
        class="jmz-host-row"
        :class="{ 'is-active': h === activeHost }"
      >
        <n-radio :value="h" class="jmz-host-radio" />
        <n-text class="jmz-host-text" :depth="h === activeHost ? 1 : 2">{{ h }}</n-text>

        <n-tooltip v-if="state[h]" trigger="hover">
          <template #trigger>
            <n-tag
              size="small"
              :bordered="false"
              :type="state[h]?.ok ? 'success' : 'error'"
              class="jmz-host-tag"
            >{{ state[h]?.ok ? '可用' : '不可用' }}</n-tag>
          </template>
          <span>{{ state[h]?.message }}</span>
        </n-tooltip>

        <n-text v-if="state[h]" depth="3" class="jmz-host-ms">{{ msLabel(h) }}</n-text>
        <n-text v-if="state[h] && !state[h]?.ok" depth="3" class="jmz-host-reason">{{ state[h]?.message }}</n-text>

        <n-button
          size="tiny"
          quaternary
          :loading="testing[h]"
          :disabled="saving || testing[h]"
          @click="onTest(h)"
        >测试</n-button>

        <n-button
          size="tiny"
          quaternary
          type="error"
          :disabled="saving || hosts.length <= 1"
          @click="onRemove(h)"
        >删除</n-button>
      </div>
    </n-radio-group>

    <div class="jmz-host-add">
      <n-input
        v-model:value="draft"
        size="small"
        placeholder="输入新域名，如 https://www.example.cc"
        :disabled="saving"
        @keyup.enter="onAdd"
      />
      <n-button size="small" :disabled="saving || !draft.trim()" @click="onAdd">添加域名</n-button>
    </div>

    <n-text depth="3" class="jmz-host-hint">
      选中即为当前生效的 API 域名；「测试」会用 114514 的信息查询接口验证连通性，并按上面填写的代理即时生效（无需先保存）
    </n-text>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed } from 'vue'
import { postJson } from '@/api'

const props = defineProps<{
  modelValue?: string[]
  activeHost?: string
  /** 当前表单里填写的代理（可能是尚未保存的草稿值） */
  proxy?: string
  saving?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [v: string[]]
  'update:activeHost': [v: string]
}>()

interface ProbeResult {
  ok: boolean
  message: string
  ms: number
}

const draft = ref('')
const testing = reactive<Record<string, boolean>>({})
const state = reactive<Record<string, ProbeResult | undefined>>({})

const hosts = computed(() => Array.isArray(props.modelValue) ? props.modelValue : [])

/** 与后端 config-schema.normalizeHost 保持一致：补协议、去尾斜杠 */
function normalizeHost(raw: string): string {
  let s = String(raw || '').trim()
  if (!s) return ''
  if (!/^http(s)?:\/\//i.test(s)) s = `https://${s}`
  return s.replace(/\/+$/, '')
}

function onSelect(v: string | number) {
  emit('update:activeHost', String(v))
}

/** 测试用时展示：超过 1 秒显示秒，否则显示毫秒 */
function msLabel(h: string): string {
  const ms = state[h]?.ms
  if (!ms || ms < 0) return ''
  return ms >= 1000 ? `用时 ${(ms / 1000).toFixed(2)} s` : `用时 ${Math.round(ms)} ms`
}

function onAdd() {
  const h = normalizeHost(draft.value)
  if (!h) return
  if (hosts.value.includes(h)) {
    draft.value = ''
    return
  }
  emit('update:modelValue', [...hosts.value, h])
  if (!props.activeHost) emit('update:activeHost', h)
  draft.value = ''
}

function onRemove(h: string) {
  if (hosts.value.length <= 1) return
  const next = hosts.value.filter((x) => x !== h)
  emit('update:modelValue', next)
  if (props.activeHost === h) emit('update:activeHost', next[0] || '')
  delete state[h]
}

async function onTest(h: string) {
  if (testing[h]) return
  testing[h] = true
  try {
    const started = Date.now()
    const j = await postJson('/config/test-api-host', { host: h, proxy: String(props.proxy || '').trim() })
    state[h] = {
      ok: !!j.ok,
      message: String(j.message || (j.ok ? '可用' : '不可用')),
      ms: Number(j.durationMs) || (Date.now() - started),
    }
  } catch (e: any) {
    state[h] = { ok: false, message: String(e?.message || e), ms: 0 }
  } finally {
    testing[h] = false
  }
}
</script>

<style scoped>
.jmz-host-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* n-radio-group 默认是行内横向排列，这里必须改成纵向铺满，否则多个域名会挤成一行 */
.jmz-host-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.jmz-host-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
  box-sizing: border-box;
}
.jmz-host-row.is-active {
  border-color: var(--jmz-accent, #4f7cff);
}
.jmz-host-radio {
  flex: none;
}
.jmz-host-text {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-host-tag {
  flex: none;
}
.jmz-host-ms {
  flex: none;
  font-size: 11px;
  white-space: nowrap;
}
.jmz-host-reason {
  flex: none;
  max-width: 220px;
  font-size: 11px;
  color: #e88080;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-host-add {
  display: flex;
  gap: 8px;
}
.jmz-host-add .n-input {
  flex: 1;
}
.jmz-host-hint {
  font-size: 12.5px;
}
</style>
