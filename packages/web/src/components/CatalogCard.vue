<template>
  <article
    :class="['jmz-card', toneClass]"
    role="button"
    tabindex="0"
    @click="metaOpen?.(comic.id)"
    @keyup.enter="metaOpen?.(comic.id)"
  >
    <div class="jmz-card-cover-wrap">
      <div v-show="!coverReady" class="jmz-cover-spinner" aria-hidden="true">
        <n-spin size="small" />
      </div>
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
      <span v-if="comic.canRead" class="jmz-card-ribbon">可读</span>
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
        <slot name="tags" />
      </div>
      <div class="jmz-card-dates">
        <slot name="dates" />
      </div>
      <div class="jmz-card-foot">
        <slot name="footer">
          <span class="jmz-card-kind xxx-text">{{ comic.displayKindLabel }}</span>
          <span v-if="comic.total_views" class="jmz-card-pages">
            <n-icon :component="EyeOutline" size="13" style="vertical-align:-2px;margin-right:2px" />{{ comic.total_views }}
          </span>
          <span v-if="comic.likes" class="jmz-card-pages" style="margin-left:6px">
            <n-icon :component="HeartOutline" size="13" style="vertical-align:-2px;margin-right:2px" />{{ comic.likes }}
          </span>
          <span style="margin-left:auto;cursor:pointer;line-height:1" role="button" tabindex="0" @click.stop="toggleStar" @keyup.enter.stop="toggleStar"><n-icon v-if="starStore.isStarred(comic.id)" :component="Star" size="16" color="#facc15" /><n-icon v-else :component="StarOutline" size="16" /></span>
        </slot>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import type { Comic } from '@/types'
import CardMetaBtn from './CardMetaBtn.vue'
import CardBanBtn from './CardBanBtn.vue'
import CardDownloadBtn from './CardDownloadBtn.vue'
import CardReadBtn from './CardReadBtn.vue'
import { EyeOutline, HeartOutline, Star, StarOutline } from '@vicons/ionicons5'
import { useStarStore } from '@/stores/star'

const starStore = useStarStore()

const props = defineProps<{
  comic: Comic
  toneClass?: string
  coverReady: boolean
  imgLoading?: 'lazy' | 'eager'
  coverPriority?: 'high' | 'low'
  metaOpen?: (id: number) => void
  filterByAuthor?: (name: string, ev: Event) => void
  onCoverImg?: (el: HTMLImageElement | null, n: number, coverUrl?: string) => void
  onCoverLoad?: () => void
  onCoverErr?: (ev: Event) => void
  fetchRemote?: boolean
  onBanToggle?: () => void
}>()

async function toggleStar() {
  await starStore.toggleStar(props.comic.id)
}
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

.jmz-card-cover-wrap {
  position: relative;
  aspect-ratio: 3 / 4;
  background: var(--jmz-panel-2);
  border-bottom: 1px solid var(--jmz-border);
  flex-shrink: 0;
  overflow: hidden;
}

/* 封面操作按钮：hover 时淡入 */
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
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  background: rgba(10, 11, 14, 0.72);
  color: var(--jmz-accent-soft);
}
.jmz-card-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  position: relative;
  z-index: 2;
  opacity: 0;
  transition: opacity 0.28s ease;
}
.jmz-card-cover--show {
  opacity: 1;
}
.jmz-card-ribbon {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 4;
  font-size: 11px;
  font-weight: 700;
  padding: 4px 9px;
  border-radius: 6px;
  background: var(--jmz-ok);
  color: #04231a;
  pointer-events: none;
}

.jmz-card-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 11px 12px 12px;
  gap: 5px;
  min-height: 0;
}
.jmz-card-num {
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--jmz-text-3);
  letter-spacing: 0.04em;
}
.jmz-card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.42;
  min-height: 2.84em;
  color: var(--jmz-text);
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
  min-height: 20px;
  align-content: flex-start;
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
.jmz-date--muted {
  color: var(--jmz-text-3);
}
.jmz-card-foot {
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.045);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 10px;
  color: var(--jmz-text-3);
}
.jmz-card-kind {
  font-weight: 600;
  color: var(--jmz-accent-soft);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-card-pages {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--jmz-text-3);
}
</style>
