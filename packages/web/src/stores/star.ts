import { defineStore } from 'pinia'
import { ref } from 'vue'
import { postJson } from '@/api'

export const useStarStore = defineStore('star', () => {
  const allStarredIds = ref<Set<number>>(new Set())
  const knownIds = new Set<number>()
  const pendingIds = new Set<number>()
  let timer: ReturnType<typeof setTimeout> | null = null

  function isStarred(id: number): boolean {
    return allStarredIds.value.has(id)
  }

  async function flushCheck() {
    timer = null
    const ids = [...pendingIds]
    pendingIds.clear()
    if (!ids.length) return
    try {
      const j = await postJson('/stars/check', { ids })
      if (j.ok && Array.isArray(j.starredIds)) {
        const s = new Set(allStarredIds.value)
        for (const id of j.starredIds) s.add(id)
        allStarredIds.value = s
        for (const id of ids) knownIds.add(id)
      }
    } catch { /* ignore */ }
  }

  function checkStars(ids: number[]) {
    for (const id of ids) {
      if (knownIds.has(id) || pendingIds.has(id)) continue
      pendingIds.add(id)
    }
    if (pendingIds.size && !timer) timer = setTimeout(flushCheck, 0)
  }

  async function toggleStar(comicId: number) {
    try {
      const j = await postJson(`/comics/${comicId}/star`)
      if (j.ok) {
        const s = new Set(allStarredIds.value)
        if (j.starred) {
          s.add(comicId)
        } else {
          s.delete(comicId)
        }
        allStarredIds.value = s
      }
      return j.starred === true
    } catch { return false }
  }

  function reset() {
    allStarredIds.value = new Set()
    knownIds.clear()
    pendingIds.clear()
    if (timer) { clearTimeout(timer); timer = null }
  }

  return { allStarredIds, isStarred, checkStars, toggleStar, reset }
})
