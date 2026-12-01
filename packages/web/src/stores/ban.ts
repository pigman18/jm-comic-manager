import { defineStore } from 'pinia'
import { ref } from 'vue'
import { postJson } from '@/api'

export const useBanStore = defineStore('ban', () => {
  const allBannedIds = ref<Set<number>>(new Set())
  const knownIds = new Set<number>()
  const pendingIds = new Set<number>()
  let timer: ReturnType<typeof setTimeout> | null = null

  function isBanned(id: number): boolean {
    return allBannedIds.value.has(id)
  }

  async function flushCheck() {
    timer = null
    const ids = [...pendingIds]
    pendingIds.clear()
    if (!ids.length) return
    try {
      const j = await postJson('/bans/check', { ids })
      if (j.ok && Array.isArray(j.bannedIds)) {
        const s = new Set(allBannedIds.value)
        for (const id of j.bannedIds) s.add(id)
        allBannedIds.value = s
        for (const id of ids) knownIds.add(id)
      }
    } catch { /* ignore */ }
  }

  function checkBans(ids: number[]) {
    for (const id of ids) {
      if (knownIds.has(id) || pendingIds.has(id)) continue
      pendingIds.add(id)
    }
    if (pendingIds.size && !timer) timer = setTimeout(flushCheck, 0)
  }

  async function toggleBan(comicId: number) {
    try {
      const j = await postJson(`/comics/${comicId}/ban`)
      if (j.ok) {
        const s = new Set(allBannedIds.value)
        if (j.banned) {
          s.add(comicId)
        } else {
          s.delete(comicId)
        }
        allBannedIds.value = s
      }
      return j.banned === true
    } catch { return false }
  }

  function reset() {
    allBannedIds.value = new Set()
    knownIds.clear()
    pendingIds.clear()
    if (timer) { clearTimeout(timer); timer = null }
  }

  return { allBannedIds, isBanned, checkBans, toggleBan, reset }
})
