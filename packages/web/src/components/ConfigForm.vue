<template>
  <div class="jmz-cfg jmz-cfg--nav">
    <!-- 左侧分组导航 -->
    <aside class="jmz-cfg-nav">
      <div class="jmz-cfg-nav-grp">通用</div>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'basic' }" @click="activeGroup = 'basic'">基本设置</button>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'network' }" @click="activeGroup = 'network'">网络设置</button>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'advanced' }" @click="activeGroup = 'advanced'">高级设置</button>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'download' }" @click="activeGroup = 'download'">下载设置</button>
      <div class="jmz-cfg-nav-grp">智能</div>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'ai' }" @click="activeGroup = 'ai'">AI 助手</button>
      <div class="jmz-cfg-nav-grp">自动化</div>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'scraper' }" @click="activeGroup = 'scraper'"><span class="jmz-cfg-nav-dot" :class="autoDot" />作品简介刮削</button>
      <button type="button" class="jmz-cfg-nav-item" :class="{ on: activeGroup === 'ingest' }" @click="activeGroup = 'ingest'"><span class="jmz-cfg-nav-dot" :class="ingestDot" />作品入库</button>
    </aside>

    <!-- 右侧内容区（各页常驻挂载，切换导航不丢表单改动） -->
    <section class="jmz-cfg-content">
      <div v-show="activeGroup === 'basic'" class="jmz-cfg-fields jmz-cfg-fields--grid">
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

      <div v-show="activeGroup === 'network'" class="jmz-cfg-fields jmz-cfg-fields--grid">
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

      <div v-show="activeGroup === 'advanced'" class="jmz-cfg-fields">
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

      <div v-show="activeGroup === 'download'" class="jmz-cfg-fields jmz-cfg-fields--grid">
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

      <div v-show="activeGroup === 'ai'" class="jmz-cfg-fields jmz-cfg-ai">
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

      <!-- 自动化面板常驻挂载：切到别的导航项再点保存时，saveActive 仍能落盘 -->
      <div v-show="activeGroup === 'scraper'" class="jmz-cfg-panel"><slot name="automation" /></div>
      <div v-show="activeGroup === 'ingest'" class="jmz-cfg-panel"><slot name="ingest" /></div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch, onMounted, computed } from 'vue'
import { useAutomationStore } from '@/stores/automation'
import { useIngestStore } from '@/stores/ingest'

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

const activeGroup = ref<'basic' | 'network' | 'advanced' | 'download' | 'ai' | 'scraper' | 'ingest'>('basic')

// 导航上的运行状态圆点：运行中/已启用为绿，其余灰
const autoStore = useAutomationStore()
const ingestStore = useIngestStore()
const autoDot = computed(() => (autoStore.status === 'running' || autoStore.settings?.enabled ? 'is-on' : 'is-off'))
const ingestDot = computed(() => (ingestStore.status === 'running' || ingestStore.settings?.enabled ? 'is-on' : 'is-off'))

/** 供设置弹窗从外部指定默认导航项（如详情空态「去刮削源设置」、抽屉「去设置」） */
function setGroup(name?: string) {
  // 旧入口映射：刮削源现在并入「作品简介刮削」；automation 也落到这一页
  if (name === 'scrapers' || name === 'automation') { activeGroup.value = 'scraper'; return }
  const allowed = ['basic', 'network', 'advanced', 'download', 'ai', 'scraper', 'ingest']
  if (name && allowed.includes(name)) {
    activeGroup.value = name as typeof activeGroup.value
  }
}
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

defineExpose({ setGroup, getValues: () => {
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
/* 左侧分组导航 + 右侧内容区 */
.jmz-cfg--nav {
  display: flex;
  height: 100%;
  min-height: 0;
}
.jmz-cfg-nav {
  width: 200px;
  flex: none;
  border-right: 1px solid #1d2028;
  background: #0f1116;
  padding: 12px 10px;
  overflow-y: auto;
}
.jmz-cfg-nav-grp {
  padding: 12px 10px 6px;
  font-size: 11.5px;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #565c69;
}
.jmz-cfg-nav-grp:first-child {
  padding-top: 2px;
}
.jmz-cfg-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #9aa0ae;
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  position: relative;
  white-space: nowrap;
}
.jmz-cfg-nav-item:hover {
  background: #15181f;
  color: #c9cfdb;
}
.jmz-cfg-nav-item.on {
  background: rgba(79, 124, 255, 0.13);
  color: #e9ebf0;
  font-weight: 600;
}
.jmz-cfg-nav-item.on::before {
  content: '';
  position: absolute;
  left: -10px;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 2px;
  background: #4f7cff;
}
.jmz-cfg-nav-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: #30c48d;
  box-shadow: 0 0 8px rgba(48, 196, 141, 0.7);
}
.jmz-cfg-nav-dot.is-off {
  background: #4a4f5c;
  box-shadow: none;
}
.jmz-cfg-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px;
  display: flex;
  flex-direction: column;
}
.jmz-cfg-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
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
  font-size: 13.5px;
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
  font-size: 12.5px;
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
