import { createRouter, createWebHashHistory } from 'vue-router'
// 侧栏各页全部静态引入：这些页面都是本地打包产物，拆成懒加载 chunk 后，
// 只要主进程/服务端一时忙（例如另一个页面正在拉数据），点侧栏就会卡在 chunk 下载上，
// 表现为“点了没反应”。本地应用不值得为这点体积做懒加载。
import CatalogPage from '@/pages/CatalogPage.vue'
import SetupPage from '@/pages/SetupPage.vue'
import HomePage from '@/pages/HomePage.vue'
import SearchPage from '@/pages/SearchPage.vue'
import WeekPage from '@/pages/WeekPage.vue'
import CategoryPage from '@/pages/CategoryPage.vue'
import SerialPage from '@/pages/SerialPage.vue'
import ForumPage from '@/pages/ForumPage.vue'
import PromoteListPage from '@/pages/PromoteListPage.vue'
import LatestPage from '@/pages/LatestPage.vue'
import FavoritesPage from '@/pages/FavoritesPage.vue'
import HistoryPage from '@/pages/HistoryPage.vue'
import AIPage from '@/pages/AIPage.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/setup', name: 'setup', component: SetupPage },
    { path: '/', name: 'catalog', component: CatalogPage },
    { path: '/home', name: 'home', component: HomePage },
    { path: '/search', name: 'search', component: SearchPage },
    { path: '/week', name: 'week', component: WeekPage },
    { path: '/category', name: 'category', component: CategoryPage },
    { path: '/serial', name: 'serial', component: SerialPage },
    { path: '/forum', name: 'forum', component: ForumPage },
    { path: '/promote-list', name: 'promote-list', component: PromoteListPage },
    { path: '/latest', name: 'latest', component: LatestPage },
    { path: '/favorites', name: 'favorites', component: FavoritesPage },
    { path: '/history', name: 'history', component: HistoryPage },
    { path: '/ai', name: 'ai', component: AIPage },
    {
      // 详情/元数据页体积大，仍保持懒加载（点卡片时才会用）
      path: '/detail/:num',
      name: 'detail',
      component: () => import('@/pages/DetailPage.vue'),
      props: true,
    },
    {
      path: '/meta/:num',
      name: 'meta',
      component: () => import('@/pages/OnlineMetaPage.vue'),
      props: true,
    },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
})

router.afterEach((to) => {
  if (to.name === 'setup') document.title = '初始化'
  else if (to.name === 'catalog') document.title = '本地管理'
  else if (to.name === 'home') document.title = '主站首页'
  else if (to.name === 'search') document.title = '漫画搜索'
  else if (to.name === 'week') document.title = '每周必看'
  else if (to.name === 'category') document.title = '分类排行'
  else if (to.name === 'serial') document.title = '每日连载'
  else if (to.name === 'forum') document.title = '评论区'
  else if (to.name === 'promote-list') document.title = '推广列表'
  else if (to.name === 'latest') document.title = '最新发布'
  else if (to.name === 'favorites') document.title = '收藏列表'
  else if (to.name === 'history') document.title = '阅读历史'
  else if (to.name === 'ai') document.title = 'AI 找本'
  else if (to.name === 'detail') document.title = `JM${to.params.num}`
  else if (to.name === 'meta') document.title = `JM${to.params.num} 元数据`
  else document.title = 'JM'
})
