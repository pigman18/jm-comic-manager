<template>
  <div class="jmz-cfg">
    <n-tabs v-model:value="activeGroup" animated size="small" class="jmz-cfg-tabs">
      <n-tab-pane name="basic" tab="基本设置">
        <div class="jmz-cfg-fields jmz-cfg-fields--grid">
          <template v-for="f in groups.basic" :key="f.key">
            <div :class="['jmz-cfg-field', { 'jmz-cfg-field--wide': isWide(f) }]">
              <label class="jmz-cfg-label">{{ f.label }}</label>

              <!-- 密码 -->
              <n-input
                v-if="f.type === 'password'"
                v-model:value="model[f.key]"
                type="password"
                show-password-on="click"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />

              <!-- 目录 / 文件 -->
              <div v-else-if="f.type === 'dir' || f.type === 'file'" class="jmz-cfg-browse">
                <n-input
                  v-model:value="model[f.key]"
                  :placeholder="f.placeholder || ''"
                  :disabled="saving"
                />
                <n-button size="small" @click="browse(f)" :disabled="saving">浏览</n-button>
              </div>

              <!-- 数字 -->
              <n-input-number
                v-else-if="f.type === 'number'"
                v-model:value="model[f.key]"
                :min="f.min"
                :max="f.max"
                :disabled="saving"
                style="width: 100%"
              />

              <!-- 布尔 -->
              <n-switch
                v-else-if="f.type === 'boolean'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />

              <!-- 字符串数组 -->
              <n-dynamic-tags
                v-else-if="f.type === 'string[]'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />

              <!-- 普通字符串 -->
              <n-input
                v-else
                v-model:value="model[f.key]"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />

            </div>
          </template>
        </div>
      </n-tab-pane>

      <n-tab-pane name="network" tab="网络设置">
        <div class="jmz-cfg-fields jmz-cfg-fields--grid">
          <template v-for="f in groups.network" :key="f.key">
            <div :class="['jmz-cfg-field', { 'jmz-cfg-field--wide': isWide(f) }]">
              <label class="jmz-cfg-label">{{ f.label }}</label>

              <n-input-number
                v-if="f.type === 'number'"
                v-model:value="model[f.key]"
                :min="f.min"
                :max="f.max"
                :disabled="saving"
                style="width: 100%"
              />
              <n-switch
                v-else-if="f.type === 'boolean'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />
              <!-- API 域名：单选列表 + 每行测试 + 追加新域名 -->
              <ApiHostField
                v-else-if="f.ui === 'api-hosts'"
                :model-value="model[f.key]"
                :active-host="model.apiHost"
                :proxy="model.proxy"
                :saving="saving"
                @update:model-value="(v: string[]) => (model[f.key] = v)"
                @update:active-host="(v: string) => (model.apiHost = v)"
              />
              <n-dynamic-tags
                v-else-if="f.type === 'string[]'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />
              <n-input
                v-else
                v-model:value="model[f.key]"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />

            </div>
          </template>
        </div>
      </n-tab-pane>

      <n-tab-pane name="advanced" tab="高级设置">
        <div class="jmz-cfg-fields">
          <template v-for="f in groups.advanced" :key="f.key">
            <div class="jmz-cfg-field jmz-cfg-field--row">
              <label class="jmz-cfg-label">{{ f.label }}</label>
              <n-switch
                v-if="f.type === 'boolean'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />
              <n-input
                v-else
                v-model:value="model[f.key]"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />
            </div>
          </template>
        </div>
      </n-tab-pane>

      <n-tab-pane name="download" tab="下载设置">
        <div class="jmz-cfg-fields jmz-cfg-fields--grid">
          <template v-for="f in groups.download" :key="f.key">
            <div :class="['jmz-cfg-field', { 'jmz-cfg-field--wide': isWide(f) }]">
              <label class="jmz-cfg-label">{{ f.label }}</label>
              <n-input-number
                v-if="f.type === 'number'"
                v-model:value="model[f.key]"
                :min="f.min"
                :max="f.max"
                :disabled="saving"
                style="width: 100%"
              />
              <n-switch
                v-else-if="f.type === 'boolean'"
                v-model:value="model[f.key]"
                :disabled="saving"
              />
              <n-input
                v-else
                v-model:value="model[f.key]"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />
            </div>
          </template>
        </div>
      </n-tab-pane>

      <n-tab-pane name="ai" tab="AI 助手">
        <div class="jmz-cfg-fields jmz-cfg-ai">
          <template v-for="f in groups.ai" :key="f.key">
            <!-- 开关类：行内 label + switch，紧凑一些 -->
            <div v-if="f.type === 'boolean'" class="jmz-cfg-field jmz-cfg-field--row jmz-cfg-field--wide jmz-cfg-ai-row">
              <div class="jmz-cfg-ai-label">
                <label class="jmz-cfg-label">{{ f.label }}</label>
                <span v-if="f.hint" class="jmz-cfg-hint">{{ f.hint }}</span>
              </div>
              <n-switch v-model:value="model[f.key]" :disabled="saving" />
            </div>

            <!-- 提示词：多行 -->
            <div v-else-if="f.type === 'text'" class="jmz-cfg-field jmz-cfg-field--wide">
              <label class="jmz-cfg-label">{{ f.label }}</label>
              <n-input
                v-model:value="model[f.key]"
                type="textarea"
                :autosize="{ minRows: 4, maxRows: 8 }"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />
              <span v-if="f.hint" class="jmz-cfg-hint">{{ f.hint }}</span>
            </div>

            <!-- 协议 / 地址 / 密钥 / 数字 -->
            <div v-else class="jmz-cfg-field" :class="{ 'jmz-cfg-field--wide': f.key === 'aiBaseUrl' }">
              <label class="jmz-cfg-label">{{ f.label }}</label>
              <n-select
                v-if="f.type === 'select'"
                v-model:value="model[f.key]"
                :options="f.options || []"
                :disabled="saving"
              />
              <n-input
                v-else-if="f.type === 'password'"
                v-model:value="model[f.key]"
                type="password"
                show-password-on="click"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />
              <n-input-number
                v-else-if="f.type === 'number'"
                v-model:value="model[f.key]"
                :min="f.min"
                :max="f.max"
                :disabled="saving"
                style="width: 100%"
              />
              <n-input
                v-else
                v-model:value="model[f.key]"
                :placeholder="f.placeholder || ''"
                :disabled="saving"
              />
              <span v-if="f.hint" class="jmz-cfg-hint">{{ f.hint }}</span>
            </div>
          </template>

          <slot name="ai-test" />
        </div>
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch, onMounted, computed } from 'vue'

export interface ConfigField {
  key: string
  label: string
  type: string
  group: string
  ui?: string
  placeholder?: string
  hint?: string
  options?: { label: string; value: string }[]
  requiresRestart?: boolean
  min?: number
  max?: number
}

const props = defineProps<{
  fields: ConfigField[]
  saving?: boolean
  initialValues?: Record<string, any>
}>()

const emit = defineEmits<{
  'update:model': [values: Record<string, any>]
}>()

const activeGroup = ref<'basic' | 'network' | 'advanced' | 'download' | 'ai'>('basic')
const model = reactive<Record<string, any>>({})

const groups = computed(() => {
  const out: Record<string, ConfigField[]> = { basic: [], network: [], advanced: [], download: [], ai: [] }
  for (const f of props.fields) {
    // ui=none 的字段只参与读写（例如 apiHost 由 api-hosts 列表单选产生），不单独渲染
    if (f.ui === 'none') continue
    if (out[f.group]) out[f.group].push(f)
  }
  return out
})

/** 初始化：用 schema 的默认类型补齐缺失值，避免 n-input-number 收到 undefined */
function hydrate(values?: Record<string, any>) {
  for (const f of props.fields) {
    let v = values?.[f.key]
    if (v === undefined || v === null) {
      if (f.type === 'string[]') v = []
      else if (f.type === 'boolean') v = false
      else if (f.type === 'number') v = null
      else v = ''
    }
    if (f.type === 'string[]' && !Array.isArray(v)) v = []
    model[f.key] = v
  }
}

onMounted(() => hydrate(props.initialValues))
watch(() => props.initialValues, (v) => hydrate(v), { deep: true })
watch(model, () => {
  // 只回传 schema 字段，避免把临时字段带出去
  const out: Record<string, any> = {}
  for (const f of props.fields) out[f.key] = model[f.key]
  emit('update:model', out)
}, { deep: true })

/** 需要占满整行的字段（可执行文件 / 标签数组 / API 域名列表） */
function isWide(f: ConfigField) {
  return f.type === 'file' || f.type === 'string[]' || f.ui === 'api-hosts'
}

async function browse(f: ConfigField) {
  const api = (window as any).ewvjs?.api
  if (!api) return
  const fn = f.type === 'dir' ? api.browseDir : api.browseFile
  if (typeof fn !== 'function') return
  const picked = await fn(model[f.key] || undefined).catch(() => '')
  if (picked) model[f.key] = picked
}

defineExpose({ getValues: () => {
  const out: Record<string, any> = {}
  for (const f of props.fields) out[f.key] = model[f.key]
  return out
} })
</script>

<style scoped>
.jmz-cfg-fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px;
}
.jmz-cfg-fields--grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px 18px;
  align-items: start;
}
.jmz-cfg-field--wide {
  grid-column: 1 / -1;
}
.jmz-cfg-tabs :deep(.n-tabs-nav) {
  margin-bottom: 4px;
}
.jmz-cfg-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jmz-cfg-field--row {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}
.jmz-cfg-label {
  font-size: 13px;
  color: #c4c4d6;
  font-weight: 500;
}
.jmz-cfg-browse {
  display: flex;
  gap: 8px;
}
.jmz-cfg-browse .n-input {
  flex: 1;
}
.jmz-cfg-hint {
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmz-cfg-ai {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 18px;
  align-items: start;
}
.jmz-cfg-ai-row {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 2px 0;
}
.jmz-cfg-ai-label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
</style>
