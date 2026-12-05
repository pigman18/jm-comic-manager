<template>
  <article
    :class="['jmz-card', toneClass, fetching ? 'jmz-card--fetching' : '']"
    role="button"
    tabindex="0"
    @click="metaOpen?.(comic.id)"
    @keyup.enter="metaOpen?.(comic.id)"
  >
    <div class="jmz-card-cover-wrap">
      <div v-show="!coverReady && !fetching" class="jmz-cover-spinner" aria-hidden="true">
        <n-spin size="small" />
      </div>
      <div v-if="fetching" class="jmz-card-fetching-mask">
        <n-spin size="small" />
      </div>
      <div v-if="comic.inStore" class="jmz-card-ribbon">已收录</div>
      <div v-else class="jmz-card-ribbon jmz-card-ribbon--new">未收录</div>
      <span v-if="comic.canRead" class="jmz-card-ribbon jmz-card-ribbon--read">可读</span>
      <img
        :ref="(el: any) => onCoverImg?.(el, comic.id, comic.cover)"
        class="jmz-card-cover xxx-img"
        :class="{ 'jmz-card-cover--show': coverReady }"
        :src="comic.cover || ''"
        :alt="comic.name"
        :loading="imgLoading"
        :fetchpriority="coverPriority"
        decoding="async"
        width="240"
        height="320"
        @load="onCoverLoad?.()"
        @error="onCoverErr?.($event)"
      />
      <div class="jmz-card-ops">
        <CardMetaBtn :comic="comic" />
        <CardBanBtn :comic="comic" :on-toggle="onBanToggle" />
        <CardDownloadBtn :comic="comic" />
        <CardReadBtn :comic="comic" :fetch-remote="fetchRemote" />
      </div>
    </div>
    <div class="jmz-card-body">
      <div class="jmz-card-num">JM{{ comic.id }}</div>
      <h2 class="jmz-card-title xxx-text" role="link" tabindex="0" @click.stop="metaOpen?.(comic.id)" @keyup.enter.stop="metaOpen?.(comic.id)">{{ comic.name }}</h2>
      <div v-if="comic.author?.length" class="jmz-card-author"><template v-for="(a, ai) in comic.author" :key="a"><span class="jmz-author-link xxx-text" role="link" tabindex="0" @click.stop="filterByAuthor?.(a, $event)" @keyup.enter.stop="filterByAuthor?.(a, $event)">{{ a }}</span><span v-if="ai < comic.author.length - 1" class="jmz-author-sep"> / </span></template></div>
      <div v-else class="jmz-card-author jmz-card-author--muted">作者未知</div>
      <div class="jmz-card-tags" aria-label="标签">
        <slot name="tags">
          <span
            v-for="t in (comic.tags || []).slice(0, 5)"
            :key="t"
            class="jmz-chip jmz-chip--click xxx-text"
            role="link"
            tabindex="0"
            @click.stop="handleTag(t, $event)"
            @keyup.enter.stop="handleTag(t, $event)"
          >{{ t }}</span>
          <span v-if="(comic.tags || []).length > 5" class="jmz-chip jmz-chip--more">+{{ (comic.tags || []).length - 5 }}</span>
          <span v-if="!comic.tags || !comic.tags.length" class="jmz-chip jmz-chip--ghost">无标签</span>
        </slot>
      </div>
      <div v-if="$slots.dates" class="jmz-card-dates"><slot name="dates" /></div>
      <div class="jmz-card-foot">
        <slot name="footer">
          <span class="jmz-card-foot-meta">
            <span v-if="kindLabel" class="jmz-card-kind xxx-text">{{ kindLabel }}</span>
            <span v-if="comic.total_views" class="jmz-card-pages"><n-icon :component="EyeOutline" size="13" style="vertical-align:-2px;margin-right:2px" />{{ comic.total_views }}</span>
            <span v-if="comic.likes" class="jmz-card-pages"><n-icon :component="HeartOutline" size="13" style="vertical-align:-2px;margin-right:2px" />{{ comic.likes }}</span>
            <span v-if="dateLabel" class="jmz-card-date">{{ dateLabel }}</span>
            <slot name="footer-extra" />
          </span>
          <span class="jmz-card-foot-actions">
            <span class="jmz-card-fav"><CardFavBtn :comic="comic" :favorited="favorited !== undefined ? favorited : !!comic.is_favorite" /></span>
            <span v-if="showStar" class="jmz-card-star" role="button" tabindex="0" @click.stop="toggleStar" @keyup.enter.stop="toggleStar"><n-icon v-if="starStore.isStarred(comic.id)" :component="Star" size="16" color="#facc15" /><n-icon v-else :component="StarOutline" size="16" /></span>
          </span>
        </slot>
      </div>
      <slot name="actions" />
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import type { Comic } from '@/types'
import CardDownloadBtn from './CardDownloadBtn.vue'
import CardReadBtn from './CardReadBtn.vue'
import CardFavBtn from './CardFavBtn.vue'
import CardMetaBtn from './CardMetaBtn.vue'
import CardBanBtn from './CardBanBtn.vue'
import { EyeOutline, HeartOutline, Star, StarOutline } from '@vicons/ionicons5'
import { useStarStore } from '@/stores/star'
import { useBanStore } from '@/stores/ban'

const starStore = useStarStore()
const banStore = useBanStore()
const router = useRouter()
onMounted(() => {
  starStore.checkStars([props.comic.id])
  banStore.checkBans([props.comic.id])
})

const props = withDefaults(defineProps<{
  comic: Comic
  toneClass?: string
  fetching?: boolean
  coverReady?: boolean
  metaOpen?: (id: number) => void
  filterByAuthor?: (name: string, ev: Event) => void
  filterByTag?: (tag: string, ev: Event) => void
  onCoverLoad?: () => void
  onCoverErr?: (ev: Event) => void
  onCoverImg?: (el: HTMLImageElement | null, n: number, coverUrl?: string) => void
  fetchRemote?: boolean
  favorited?: boolean
  onBanToggle?: () => void
  imgLoading?: 'lazy' | 'eager'
  coverPriority?: 'high' | 'low'
  showStar?: boolean
  showStatus?: boolean
}>(), {
  coverReady: false,
  fetchRemote: true,
  imgLoading: 'lazy',
  coverPriority: 'low',
  showStar: true,
  showStatus: true,
})

async function toggleStar() {
  await starStore.toggleStar(props.comic.id)
}

function handleTag(tag: string, ev?: Event) {
  ev?.stopPropagation?.()
  const t = String(tag || '').trim()
  if (!t) return
  if (props.filterByTag) {
    props.filterByTag(t, ev || new Event('click'))
    return
  }
  router.push({ name: 'catalog', query: { tags: t, page: '1' } })
}

function fmtDate(ts: any): string {
  if (ts == null || ts === '') return ''
  const n = Number(ts)
  if (Number.isFinite(n)) {
    const d = new Date(n * 1000)
    const Y = d.getFullYear()
    const M = String(d.getMonth() + 1).padStart(2, '0')
    const D = String(d.getDate()).padStart(2, '0')
    return `${Y}-${M}-${D}`
  }
  return String(ts).slice(0, 10)
}

const kindLabel = computed(() => {
  const c = props.comic
  return c.displayKindLabel || c.category?.title || c.kind || ''
})

const dateLabel = computed(() => {
  return props.comic.updateDate || fmtDate(props.comic.update_at)
})
</script>

<style scoped>
.jmz-card {
  width: 100%;
  min-width: 0;
  max-width: none;
  display: flex;
  flex-direction: column;
  border-radius: var(--jmz-radius);
  background: var(--jmz-panel);
  border: 1px solid var(--jmz-border);
  overflow: hidden;
  cursor: pointer;
  outline: none;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease,
    box-shadow 0.16s ease;
}
.jmz-card:hover,
.jmz-card:focus-visible {
  background: var(--jmz-panel-2);
  border-color: var(--jmz-border-hi);
  transform: translateY(-2px);
  box-shadow: var(--jmz-shadow-2);
}
.jmz-card--fetching {
  opacity: 0.6;
  pointer-events: none;
}

.jmz-card-cover-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--jmz-panel-2);
  border-bottom: 1px solid var(--jmz-border);
}

/* 封面操作按钮：hover 时淡入，避免常驻遮挡画面 */
.jmz-card-ops {
  position: absolute;
  inset: 0;
  z-index: 4;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.16s ease;
}
.jmz-card:hover .jmz-card-ops,
.jmz-card:focus-within .jmz-card-ops {
  opacity: 1;
}
.jmz-card-ops > * {
  pointer-events: auto;
}
@media (hover: none) {
  .jmz-card-ops {
    opacity: 1;
    pointer-events: auto;
  }
}

.jmz-cover-spinner {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.jmz-card-ribbon {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  padding: 3px 9px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.4;
  background: var(--jmz-accent);
  color: #fff;
  pointer-events: none;
}
.jmz-card-ribbon--new {
  background: rgba(18, 20, 26, 0.78);
  color: var(--jmz-text-2);
  border: 1px solid rgba(255, 255, 255, 0.09);
}
.jmz-card-ribbon--read {
  left: auto;
  right: 8px;
  background: var(--jmz-ok);
  color: #04231a;
}

.jmz-card-fetching-mask {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(10, 11, 14, 0.72);
}

.jmz-card-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
  transition: opacity 0.25s;
}
.jmz-card-cover--show {
  opacity: 1;
}

.jmz-card-body {
  padding: 11px 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  min-width: 0;
}

.jmz-card-num {
  font-size: 10px;
  font-weight: 700;
  color: var(--jmz-text-3);
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}

.jmz-card-title {
  font-size: 13px;
  font-weight: 650;
  color: var(--jmz-text);
  margin: 0;
  line-height: 1.42;
  min-height: 2.84em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.jmz-card-author {
  font-size: 11.5px;
  color: var(--jmz-accent-soft);
  font-weight: 600;
  min-height: 1.35em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmz-card-author--muted {
  color: var(--jmz-text-3);
  font-weight: 500;
}
.jmz-author-link { color: inherit; }
.jmz-author-sep { color: inherit; text-decoration: none; white-space: pre; }

.jmz-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 1px;
}

.jmz-card-foot {
  display: flex;
  flex-wrap: nowrap;
  gap: 8px;
  margin-top: auto;
  padding-top: 7px;
  border-top: 1px solid rgba(255, 255, 255, 0.045);
  font-size: 10px;
  color: var(--jmz-text-3);
  align-items: center;
}

.jmz-card-foot-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.jmz-card-foot-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  margin-left: auto;
}

.jmz-card-kind {
  color: var(--jmz-accent-soft);
  font-weight: 600;
}

.jmz-card-pages {
  font-variant-numeric: tabular-nums;
}

.jmz-card-date {
  font-variant-numeric: tabular-nums;
  color: var(--jmz-text-3);
}
.jmz-card-dates {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10px;
  color: var(--jmz-text-3);
  min-height: 2.2em;
}
.jmz-date b {
  color: var(--jmz-text-2);
  font-weight: 700;
}
.jmz-date--muted { color: var(--jmz-text-3); }
.jmz-card-star {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--jmz-text-3);
  flex: none;
}
.jmz-card-star:hover { background: rgba(255, 255, 255, 0.05); color: var(--jmz-text-2); }
.jmz-card-fav { display: inline-flex; flex: none; }
</style>
