import { reactive, type Ref } from 'vue'
import type { Comic } from '@/types'

/**
 * 每个页面独立登记自己当前的卡片列表，按路由名分桶。
 *
 * 之前所有页面共用 App 里的一个 ref，列表是异步加载的：切到别的页面后，
 * 上一个页面迟到的响应仍会把全局列表覆盖掉，导致顶部「下载全部」拿到
 * 的始终是本地管理那一页。分桶后迟到响应只写自己那一桶，互不干扰。
 */
const buckets = reactive<Record<string, Comic[]>>({})

/** 页面内当普通 ref 用：读/写都落到自己这一桶 */
export function pageComicsRef(key: string): Ref<Comic[]> {
  return {
    get value() {
      return buckets[key] || []
    },
    set value(v: Comic[]) {
      buckets[key] = Array.isArray(v) ? v : []
    },
  } as unknown as Ref<Comic[]>
}

/** 顶部栏 / 下载弹窗按当前路由取列表 */
export function comicsOfRoute(routeName: unknown): Comic[] {
  return buckets[String(routeName)] || []
}

export { buckets as pageComicsBuckets }
