<template>
  <div class="jmz-setup">
    <div class="jmz-setup-card">
      <div class="jmz-setup-head">
        <h1 class="jmz-setup-title">JM漫画管理器</h1>
        <p class="jmz-setup-sub">首次使用，请完成基础配置</p>
      </div>

      <div v-if="loading" class="jmz-setup-loading">
        <n-spin size="medium" />
      </div>

      <template v-else>
        <ConfigForm
          ref="formRef"
          :fields="fields"
          :initial-values="values"
          :saving="saving"
          @update:model="onModel"
        />

        <n-alert v-if="errorMsg" type="error" :show-icon="true" closable style="margin-top:14px" @close="errorMsg = ''">
          {{ errorMsg }}
        </n-alert>

        <div class="jmz-setup-foot">
          <div class="jmz-setup-foot-inner">
            <p class="jmz-setup-restart-tip">修改数据目录、端口、监听地址或代理后，保存会重启应用</p>
            <n-button type="primary" size="large" :loading="saving" :disabled="saving" @click="handleSave">
              保存并进入
            </n-button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useDialog, useMessage } from 'naive-ui'
import { getJson, postJson } from '@/api'
import ConfigForm, { type ConfigField } from '@/components/ConfigForm.vue'

const router = useRouter()
const dialog = useDialog()
const message = useMessage()
const formRef = ref<any>(null)
const fields = ref<ConfigField[]>([])
const values = ref<Record<string, any>>({})
const loading = ref(true)
const saving = ref(false)
const errorMsg = ref('')
let latest: Record<string, any> = {}

function onModel(v: Record<string, any>) {
  latest = v
}

async function load() {
  loading.value = true
  try {
    const j = await getJson('/config')
    if (j.ok) {
      fields.value = j.fields || []
      values.value = j.values || {}
      latest = { ...values.value }
    } else {
      errorMsg.value = j.message || '读取配置失败'
    }
  } catch (e: any) {
    errorMsg.value = String(e?.message || e)
  } finally {
    loading.value = false
  }
}

async function handleSave() {
  errorMsg.value = ''
  // 必填校验：数据目录
  const dataDir = String(latest.dataDir || '').trim()
  if (!dataDir) {
    errorMsg.value = '请选择数据目录'
    return
  }

  saving.value = true
  try {
    const j = await postJson('/config', { values: latest, setupCompleted: true })
    if (!j.ok) {
      errorMsg.value = j.message || '保存失败'
      return
    }
    // 端口/数据目录变更需要重启后端才能生效：提示用户重启应用
    const restartKeys = ['dataDir', 'port', 'host', 'proxy', 'debug']
    const needRestart = (j.saved || []).some((k: string) => restartKeys.includes(k))
    if (needRestart) {
      const action = await dialog.warning({
        title: '保存后需要重启应用',
        content: '你修改了数据目录、端口、监听地址或代理。点击“保存并重启”会立即重启应用；选择“暂不重启”则配置已保存，下次启动生效。',
        positiveText: '保存并重启',
        negativeText: '暂不重启',
      })
      if (action !== 'positive') {
        message.info('配置已保存，重启应用后生效')
        router.replace({ name: 'catalog' })
        return
      }
      const api = (window as any).ewvjs?.api
      if (api?.restartApp) {
        await api.restartApp()
        return
      }
      errorMsg.value = '配置已保存，但当前环境不支持自动重启，请手动重启应用'
      router.replace({ name: 'catalog' })
      return
    }
    router.replace({ name: 'catalog' })
  } catch (e: any) {
    errorMsg.value = String(e?.message || e)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.jmz-setup {
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #0e0f11;
  padding: 24px;
  box-sizing: border-box;
  overflow-y: auto;
}
.jmz-setup-card {
  width: 100%;
  max-width: 560px;
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  padding: 28px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
}
.jmz-setup-head {
  margin-bottom: 20px;
  text-align: center;
}
.jmz-setup-title {
  font-size: 22px;
  font-weight: 800;
  color: var(--jmz-text);
  margin: 0 0 6px;
  letter-spacing: -0.02em;
}
.jmz-setup-sub {
  font-size: 13px;
  color: var(--jmz-text-2);
  margin: 0;
}
.jmz-setup-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 180px;
}
.jmz-setup-foot {
  margin-top: 22px;
  display: flex;
  justify-content: center;
}
.jmz-setup-foot-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.jmz-setup-restart-tip {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--jmz-text-3);
  text-align: center;
}
.jmz-setup-foot .n-button {
  min-width: 180px;
}
</style>
