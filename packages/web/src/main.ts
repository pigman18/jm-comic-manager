import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './assets/app.css'
import './assets/reader-overlay.css'

// 开发阶段：所有图片统一置为空白，避免真实封面/插图进入调试截图
if (import.meta.env.DEV) {
  document.documentElement.classList.add('jmz-dev-blank-img')
}

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')
