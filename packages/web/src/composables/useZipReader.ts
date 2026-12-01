import { ref } from 'vue'
import { API } from '@/constants'
import JSZip from 'jszip'

export function useZipReader() {
  const readerError = ref('')
  let overlay: HTMLDivElement | null = null
  let pages: string[] = []
  let currentIndex = 0
  let zoom = 1

  function onKeydown(e: KeyboardEvent) {
    if (!overlay) return
    if (e.key === 'Escape') { closeOverlay(); return }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); return }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1); return }
    if (e.key === 'Home') { e.preventDefault(); goTo(0); return }
    if (e.key === 'End') { e.preventDefault(); goTo(pages.length - 1); return }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); changeZoom(0.1); return }
    if (e.key === '-') { e.preventDefault(); changeZoom(-0.1); return }
    if (e.key === '0') { e.preventDefault(); fitPage() }
  }

  function updateView() {
    if (!overlay) return
    const img = overlay.querySelector('#jmz-reader-img') as HTMLImageElement
    const countEl = overlay.querySelector('#jmz-reader-count') as HTMLElement
    const pageInput = overlay.querySelector('#jmz-reader-page-input') as HTMLInputElement
    const progress = overlay.querySelector('#jmz-reader-progress-fill') as HTMLElement
    const zoomEl = overlay.querySelector('#jmz-reader-zoom-label') as HTMLElement
    const prevBtn = overlay.querySelector('#jmz-reader-prev') as HTMLButtonElement
    const nextBtn = overlay.querySelector('#jmz-reader-next') as HTMLButtonElement
    const thumbs = overlay.querySelectorAll<HTMLButtonElement>('[data-page]')
    if (img) img.src = pages[currentIndex] || ''
    if (countEl) countEl.textContent = `${currentIndex + 1} / ${pages.length}`
    if (pageInput && document.activeElement !== pageInput) pageInput.value = String(currentIndex + 1)
    if (progress) progress.style.width = `${pages.length > 1 ? (currentIndex / (pages.length - 1)) * 100 : 100}%`
    if (zoomEl) zoomEl.textContent = `${Math.round(zoom * 100)}%`
    if (prevBtn) prevBtn.disabled = currentIndex <= 0
    if (nextBtn) nextBtn.disabled = currentIndex >= pages.length - 1
    thumbs.forEach((b) => b.classList.toggle('is-active', Number(b.dataset.page) === currentIndex))
    const active = overlay.querySelector('.jmz-reader-thumbs [data-page].is-active') as HTMLElement | null
    active?.scrollIntoView({ block: 'nearest' })
  }

  function goTo(index: number) {
    currentIndex = Math.min(Math.max(0, index), Math.max(0, pages.length - 1))
    updateView()
  }
  function step(delta: number) { goTo(currentIndex + delta) }
  function changeZoom(delta: number) {
    zoom = Math.min(3, Math.max(0.5, Math.round((zoom + delta) * 10) / 10))
    applyZoom()
  }
  function fitPage() { zoom = 1; applyZoom() }
  function applyZoom() {
    const img = overlay?.querySelector('#jmz-reader-img') as HTMLImageElement
    if (!img) return
    img.style.maxWidth = zoom <= 1 ? '100%' : 'none'
    img.style.maxHeight = zoom <= 1 ? 'calc(100vh - 176px)' : 'none'
    img.style.width = zoom <= 1 ? 'auto' : `${Math.round(zoom * 100)}%`
    const zoomEl = overlay?.querySelector('#jmz-reader-zoom-label') as HTMLElement
    if (zoomEl) zoomEl.textContent = `${Math.round(zoom * 100)}%`
  }

  function closeOverlay() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    if (overlay) { overlay.remove(); overlay = null }
    pages.forEach(u => URL.revokeObjectURL(u))
    pages = []
    document.removeEventListener('keydown', onKeydown)
  }

  async function openComic(albumNum: number, zipKey: string, title: string) {
    closeOverlay()
    readerError.value = ''
    zoom = 1

    // 1. 询问服务端是否走浏览器阅读
    const body = zipKey != null && String(zipKey) !== String(albumNum)
      ? { episodeNumber: Number(zipKey) }
      : {}
    try {
      const r = await fetch(`${API}/comics/${albumNum}/open-viewer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const j = await r.json().catch(() => ({}))
      if (j.useBrowser) {
        await openZipInBrowser(albumNum, zipKey, title)
        return
      }
      if (!j.ok) readerError.value = j.message || `打开失败 (${r.status})`
    } catch (e: any) {
      readerError.value = String(e?.message || e)
    }
  }

  async function openZipInBrowser(albumNum: number, zipKey: string, title: string) {
    // 2. 获取 ZIP 文件
    const url = `${API}/comics/${albumNum}/zip-file/${zipKey}`
    let res
    try {
      res = await fetch(url)
    } catch (e: any) {
      readerError.value = String(e?.message || e)
      return
    }
    if (!res.ok) {
      readerError.value = `无法加载压缩包 (${res.status})`
      return
    }

    // 3. 用 JSZip 解析
    const buf = await res.arrayBuffer()
    let zip
    try {
      zip = await JSZip.loadAsync(buf)
    } catch {
      readerError.value = 'ZIP 解析失败'
      return
    }

    // 4. 收集图片
    const paths: string[] = []
    zip.forEach((rel, entry) => {
      if (entry.dir) return
      if (/\.(jpe?g|png|webp|gif|bmp)$/i.test(rel)) paths.push(rel)
    })
    paths.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    if (!paths.length) {
      readerError.value = '压缩包内没有图片'
      return
    }

    // 5. 提取为 Blob URL
    pages = []
    for (const name of paths) {
      try {
        const blob = await zip.files[name].async('blob')
        pages.push(URL.createObjectURL(blob))
      } catch { /* 略过损坏的图片 */ }
    }
    if (!pages.length) {
      readerError.value = '无法读取图片'
      return
    }

    currentIndex = 0
    renderOverlay(title)
  }

  function renderOverlay(title: string) {
    overlay = document.createElement('div')
    overlay.className = 'jmz-reader-overlay'
    const thumbs = pages.map((src, i) => `<button type="button" class="jmz-reader-thumb${i === 0 ? ' is-active' : ''}" data-page="${i}" title="第 ${i + 1} 页"><img src="${src}" alt="" loading="lazy" /><span>${i + 1}</span></button>`).join('')
    overlay.innerHTML = `
      <div class="jmz-reader-shell">
        <header class="jmz-reader-top">
          <button class="jmz-reader-close" title="关闭 (Esc)">✕</button>
          <div class="jmz-reader-title-wrap">
            <span class="jmz-reader-title">${escapeHtml(title)}</span>
            <span class="jmz-reader-count" id="jmz-reader-count">1 / ${pages.length}</span>
          </div>
          <span class="jmz-reader-sep"></span>
          <button class="jmz-reader-tool" id="jmz-reader-zoom-out" title="缩小 (-)">−</button>
          <span class="jmz-reader-zoom" id="jmz-reader-zoom-label">100%</span>
          <button class="jmz-reader-tool" id="jmz-reader-zoom-in" title="放大 (+)">＋</button>
          <button class="jmz-reader-tool jmz-reader-tool--wide" id="jmz-reader-fit" title="适应窗口 (0)">适应</button>
          <button class="jmz-reader-tool" id="jmz-reader-fullscreen" title="全屏">⛶</button>
        </header>
        <div class="jmz-reader-body">
          <aside class="jmz-reader-thumbs" aria-label="页面缩略图">${thumbs}</aside>
          <main class="jmz-reader-stage">
            <button class="jmz-reader-nav" id="jmz-reader-prev" title="上一页">‹</button>
            <div class="jmz-reader-viewport">
              <img class="jmz-reader-img" id="jmz-reader-img" src="${pages[0] || ''}" alt="" />
            </div>
            <button class="jmz-reader-nav" id="jmz-reader-next" title="下一页">›</button>
          </main>
        </div>
        <footer class="jmz-reader-foot">
          <span class="jmz-reader-keyhint">← / → 翻页 · +/− 缩放 · Esc 关闭</span>
          <span class="jmz-reader-foot-sp"></span>
          <label class="jmz-reader-jump">跳至
            <input id="jmz-reader-page-input" type="number" min="1" max="${pages.length}" value="1" />
            / ${pages.length}
          </label>
          <div class="jmz-reader-progress"><span id="jmz-reader-progress-fill"></span></div>
        </footer>
      </div>
    `
    document.body.appendChild(overlay)

    updateView()
    overlay.querySelector('.jmz-reader-close')?.addEventListener('click', closeOverlay)
    overlay.querySelector('#jmz-reader-prev')?.addEventListener('click', () => step(-1))
    overlay.querySelector('#jmz-reader-next')?.addEventListener('click', () => step(1))
    overlay.querySelector('#jmz-reader-zoom-out')?.addEventListener('click', () => changeZoom(-0.1))
    overlay.querySelector('#jmz-reader-zoom-in')?.addEventListener('click', () => changeZoom(0.1))
    overlay.querySelector('#jmz-reader-fit')?.addEventListener('click', fitPage)
    overlay.querySelector('#jmz-reader-fullscreen')?.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      else overlay?.requestFullscreen?.().catch(() => {})
    })
    overlay.querySelectorAll<HTMLButtonElement>('[data-page]').forEach((b) => {
      b.addEventListener('click', () => goTo(Number(b.dataset.page)))
    })
    const pageInput = overlay.querySelector('#jmz-reader-page-input') as HTMLInputElement | null
    pageInput?.addEventListener('change', () => goTo(Number(pageInput.value) - 1))
    pageInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); goTo(Number(pageInput.value) - 1); pageInput.blur() }
    })
    document.addEventListener('keydown', onKeydown)
  }

  return { openComic, readerError, closeOverlay }
}

function escapeHtml(s: string): string {
  const d = document.createElement('div')
  d.textContent = s
  return d.innerHTML
}
