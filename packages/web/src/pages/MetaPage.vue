<template>
  <div :class="['jmz-meta', { 'jmz-meta--page': !dialog, 'jmz-meta--dialog': dialog }]">
    <div v-if="!dialog" class="jmz-meta-head">
      <n-button quaternary @click="goBack">
        <template #icon><n-icon :component="ArrowBackOutline" /></template>
      </n-button>
      <span class="jmz-meta-head-title xxx-text" v-if="comic">{{ comic.name }}</span>
      <span class="jmz-meta-head-title" v-else>JM{{ albumNum }}</span>
    </div>

    <div class="jmz-meta-body">
      <n-spin :show="loading">
        <div class="jmt-meta-inner" :class="{ 'jmt-meta-inner--split': dialog }">
          <template v-if="comic">
            <aside v-if="dialog" class="jmt-dialog-left">
              <div class="jmt-dlg-eyebrow">
                <span class="jmt-dlg-dot" />
                <span class="jmt-dlg-eyebrow-label">作品详情</span>
                <span class="jmt-dlg-state" :class="{ 'jmt-dlg-state--on': comic.inStore || !fetchRemote }">{{ comic.inStore || !fetchRemote ? '在库' : '在线' }}</span>
                <slot name="info-suffix" />
              </div>

              <div class="jmt-dlg-hero">
                <div
                  v-if="!harmonyEnabled && comic.cover"
                  class="jmt-dlg-hero-bg"
                  :style="{ backgroundImage: `url(${comic.cover})` }"
                />
                <div class="jmt-dlg-hero-shade" />
                <div class="jmt-dlg-hero-inner">
                  <div class="jmt-dlg-cover-wrap">
                    <div v-if="!coverLoaded" class="jmt-cover-spinner"><n-spin size="small" /></div>
                    <img ref="coverRef" class="jmt-dlg-cover xxx-img" :src="comic.cover || ''" :alt="comic.name" @load="coverLoaded = true" @error="coverLoaded = true" />
                  </div>
                  <div class="jmt-dlg-hero-main">
                    <h1 class="xxx-text">{{ comic.name }}</h1>
                  </div>
                </div>
              </div>

              <div class="jmt-dlg-fields">
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">禁漫车：</span>
                  <div class="jmt-dlg-value jmt-dlg-mono">JM{{ comic.id }}</div>
                </div>
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">作品：</span>
                  <div class="jmt-dlg-value">
                    <template v-if="comic.works?.length">
                      <span v-for="w in visibleWorks" :key="w" class="jmt-dlg-link xxx-text" role="link" tabindex="0" @click="onWorkClick(w, $event)" @keyup.enter="onWorkClick(w, $event)">{{ w }}</span>
                      <span v-if="comic.works.length > SHOW_LIMIT" class="jmt-dlg-more" role="button" tabindex="0" @click="expandWorks = !expandWorks" @keyup.enter="expandWorks = !expandWorks">{{ expandWorks ? '收起' : `+${comic.works.length - SHOW_LIMIT}` }}</span>
                    </template>
                    <span v-else class="jmt-dlg-muted">—</span>
                  </div>
                </div>
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">登场人物：</span>
                  <div class="jmt-dlg-value">
                    <template v-if="comic.actors?.length">
                      <span v-for="a in visibleActors" :key="a" class="jmt-dlg-link xxx-text" role="link" tabindex="0" @click="onActorClick(a, $event)" @keyup.enter="onActorClick(a, $event)">{{ a }}</span>
                      <span v-if="comic.actors.length > SHOW_LIMIT" class="jmt-dlg-more" role="button" tabindex="0" @click="expandActors = !expandActors" @keyup.enter="expandActors = !expandActors">{{ expandActors ? '收起' : `+${comic.actors.length - SHOW_LIMIT}` }}</span>
                    </template>
                    <span v-else class="jmt-dlg-muted">—</span>
                  </div>
                </div>
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">分类标签：</span>
                  <div class="jmt-dlg-value jmt-dlg-tags">
                    <template v-if="comic.tags?.length">
                      <span v-for="t in visibleTags" :key="t" class="jmt-dlg-tag xxx-text" role="link" tabindex="0" @click="onTagClick(t, $event)" @keyup.enter="onTagClick(t, $event)">{{ t }}</span>
                      <span v-if="comic.tags.length > SHOW_LIMIT" class="jmt-dlg-more" role="button" tabindex="0" @click="expandTags = !expandTags" @keyup.enter="expandTags = !expandTags">{{ expandTags ? '收起' : `+${comic.tags.length - SHOW_LIMIT}` }}</span>
                    </template>
                    <span v-else class="jmt-dlg-muted">—</span>
                  </div>
                </div>
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">作者：</span>
                  <div class="jmt-dlg-value jmt-dlg-tags">
                    <template v-if="comic.author?.length">
                      <span v-for="a in visibleAuthor" :key="a" class="jmt-dlg-tag jmt-dlg-author-tag xxx-text" role="link" tabindex="0" @click="onAuthorClick(a, $event)" @keyup.enter="onAuthorClick(a, $event)">{{ a }}</span>
                      <span v-if="comic.author.length > SHOW_LIMIT" class="jmt-dlg-more" role="button" tabindex="0" @click="expandAuthor = !expandAuthor" @keyup.enter="expandAuthor = !expandAuthor">{{ expandAuthor ? '收起' : `+${comic.author.length - SHOW_LIMIT}` }}</span>
                    </template>
                    <span v-else class="jmt-dlg-muted">—</span>
                  </div>
                </div>
                <div class="jmt-dlg-field jmt-dlg-field--desc">
                  <span class="jmt-dlg-label">叙述：</span>
                  <div class="jmt-dlg-desc-wrap">
                    <div class="jmt-dlg-desc xxx-text">{{ comic.description || '主站无简介，暂无其他来源。' }}</div>
                  </div>
                </div>
                <div class="jmt-dlg-field">
                  <span class="jmt-dlg-label">更新时间：</span>
                  <div class="jmt-dlg-value">{{ fmtTime(comic.addtime) || '—' }}</div>
                </div>
              </div>

              <div v-if="comic.price > 0" class="jmt-dlg-redeem">
                <n-button v-if="comic.purchased && comic.purchased !== 'false'" size="tiny" disabled>
                  <template #icon><img :src="coinIcon" style="width:12px;height:12px;vertical-align:-2px" /></template>
                  已兑换
                </n-button>
                <template v-else>
                  <n-button size="tiny" @click="onRedeem">
                    <template #icon><img :src="coinIcon" style="width:12px;height:12px;vertical-align:-2px" /></template>
                    需要 {{ comic.price }}
                  </n-button>
                  <span class="xxx-text" style="font-size:11px;opacity:.6;margin-left:6px">当前 {{ userStore.memberInfo?.coin ?? 0 }}</span>
                </template>
              </div>

              <div class="jmt-dlg-stats">
                <div class="jmt-dlg-stat"><b>{{ fmtCount(comic.total_views) }}</b><span>浏览</span></div>
                <div class="jmt-dlg-stat"><b>{{ fmtCount(comic.likes) }}</b><span>喜欢</span></div>
                <div class="jmt-dlg-stat"><b>{{ fmtCount(commentTotal || comic.comment_total) }}</b><span>评论</span></div>
                <div class="jmt-dlg-stat"><b>{{ zipRows.length }}</b><span>章节</span></div>
              </div>
            </aside>

            <div class="jmt-dialog-right" :class="{ 'jmt-dialog-right--page': !dialog }">
            <div v-if="!dialog" class="jmt-meta-hero">
              <div class="jmt-meta-cover-wrap">
                <div v-if="!coverLoaded" class="jmt-cover-spinner"><n-spin size="small" /></div>
                <img ref="coverRef" class="jmt-meta-cover xxx-img" :src="comic.cover || ''" :alt="comic.name" @load="coverLoaded = true" @error="coverLoaded = true" />
              </div>
                <div class="jmt-meta-info">
                <p class="jmt-meta-tags">
                  <span class="xxx-text">禁漫车：JM{{ comic.id }}</span>
                  <span class="xxx-text">{{ comic.displayKindLabel }}</span>
                </p>
                <div class="jmt-meta-chips"><span style="font-size:14px;color:#c4c4d6;margin-right:2px">作品：</span><span v-for="w in visibleWorks" :key="w" class="jmz-chip jmz-chip--click xxx-text" role="link" tabindex="0" @click="onWorkClick(w, $event)" @keyup.enter="onWorkClick(w, $event)">{{ w }}</span><span v-if="comic.works?.length > SHOW_LIMIT" class="jmz-chip jmz-chip--click xxx-text" role="button" tabindex="0" @click="expandWorks = !expandWorks" @keyup.enter="expandWorks = !expandWorks">{{ expandWorks ? '收起' : `+${comic.works.length - SHOW_LIMIT}` }}</span></div>
                <div class="jmt-meta-chips"><span style="font-size:14px;color:#c4c4d6;margin-right:2px">登场人物：</span><span v-for="a in visibleActors" :key="a" class="jmz-chip jmz-chip--click xxx-text" role="link" tabindex="0" @click="onActorClick(a, $event)" @keyup.enter="onActorClick(a, $event)">{{ a }}</span><span v-if="comic.actors?.length > SHOW_LIMIT" class="jmz-chip jmz-chip--click xxx-text" role="button" tabindex="0" @click="expandActors = !expandActors" @keyup.enter="expandActors = !expandActors">{{ expandActors ? '收起' : `+${comic.actors.length - SHOW_LIMIT}` }}</span></div>
                <div class="jmt-meta-chips">
                  <span style="font-size:14px;color:#c4c4d6;margin-right:2px">分类标签：</span>
                  <span v-for="t in visibleTags" :key="t" class="jmz-chip jmz-chip--click xxx-text" role="link" tabindex="0" @click="onTagClick(t, $event)" @keyup.enter="onTagClick(t, $event)">{{ t }}</span>
                  <span v-if="comic.tags?.length > SHOW_LIMIT" class="jmz-chip jmz-chip--click xxx-text" role="button" tabindex="0" @click="expandTags = !expandTags" @keyup.enter="expandTags = !expandTags">{{ expandTags ? '收起' : `+${comic.tags.length - SHOW_LIMIT}` }}</span>
                </div>
                <div class="jmt-meta-chips"><span style="font-size:14px;color:#c4c4d6;margin-right:2px">作者：</span><span v-for="a in visibleAuthor" :key="a" class="jmz-chip jmz-chip--click xxx-text" role="link" tabindex="0" @click="onAuthorClick(a, $event)" @keyup.enter="onAuthorClick(a, $event)">{{ a }}</span><span v-if="comic.author?.length > SHOW_LIMIT" class="jmz-chip jmz-chip--click xxx-text" role="button" tabindex="0" @click="expandAuthor = !expandAuthor" @keyup.enter="expandAuthor = !expandAuthor">{{ expandAuthor ? '收起' : `+${comic.author.length - SHOW_LIMIT}` }}</span></div>
                <p v-if="comic.description" class="jmt-meta-desc xxx-text">叙述：{{ comic.description }}</p>
                <p v-else class="jmt-meta-desc xxx-text">叙述：主站无简介，暂无其他来源。</p>
                <div v-if="comic" class="jmt-meta-stats">
                  <span class="jmz-stat-item xxx-text">更新时间：{{ fmtTime(comic.addtime) }}</span>
                  <span v-if="comic.total_views" class="jmz-stat-item xxx-text" style="margin-left:8px">
                    <n-icon :component="EyeOutline" size="14" style="vertical-align:-2px;margin-right:3px" />{{ comic.total_views }}
                  </span>
                  <span v-if="comic.likes" class="jmz-stat-item xxx-text" style="margin-left:8px">
                    <n-icon :component="HeartOutline" size="14" style="vertical-align:-2px;margin-right:3px" />{{ comic.likes }}
                  </span>
                </div>
                <div v-if="comic.price > 0" class="jmt-meta-redeem">
                  <n-button v-if="comic.purchased && comic.purchased !== 'false'" size="tiny" disabled>
                    <template #icon><img :src="coinIcon" style="width:12px;height:12px;vertical-align:-2px" /></template>
                    已兑换
                  </n-button>
                  <template v-else>
                    <n-button size="tiny" @click="onRedeem">
                      <template #icon><img :src="coinIcon" style="width:12px;height:12px;vertical-align:-2px" /></template>
                      需要 {{ comic.price }}
                    </n-button>
                    <span class="xxx-text" style="font-size:11px;opacity:.6;margin-left:6px">当前 {{ userStore.memberInfo?.coin ?? 0 }}</span>
                  </template>
                </div>
              </div>
            </div>
            <div v-if="!dialog && previewImages.length" class="jmt-meta-previews">
              <div class="jmt-prev-title">预览图</div>
              <div class="jmt-prev-grid">
                <img v-for="(img, i) in previewImages" :key="i" class="jmt-prev-img xxx-img" :src="img" :alt="`预览 ${i + 1}`" />
              </div>
            </div>
            <div v-if="dialog" class="jmt-dialog-rhead">
              <div class="jmt-dialog-seg" role="tablist">
                <button type="button" :class="{ on: activeTab === 'eps' }" role="tab" :aria-selected="activeTab === 'eps'" @click="activeTab = 'eps'">
                  章节列表 <em>{{ zipRows.length }}</em>
                </button>
                <button type="button" :class="{ on: activeTab === 'desc' }" role="tab" :aria-selected="activeTab === 'desc'" @click="activeTab = 'desc'">
                  简介 <em>{{ descCount }}</em>
                </button>
                <button type="button" :class="{ on: activeTab === 'comments' }" role="tab" :aria-selected="activeTab === 'comments'" @click="activeTab = 'comments'">
                  评论区 <em>{{ commentTotal || comic?.comment_total || 0 }}</em>
                </button>
              </div>
              <div v-if="activeTab === 'comments'" class="jmt-cmt-sortbar">
                <button type="button" :class="{ on: commentSort === 'new' }" @click="shiftCommentSort('new')">最新</button>
                <button type="button" :class="{ on: commentSort === 'old' }" @click="shiftCommentSort('old')">最早</button>
                <button type="button" :class="{ on: commentSort === 'likes' }" @click="shiftCommentSort('likes')">最多赞</button>
              </div>
              <span v-if="activeTab === 'eps'" class="jmt-dialog-hint">已下载 {{ readyTotal }} 话</span>
              <span v-else-if="activeTab === 'desc'" class="jmt-dialog-hint">{{ descCount ? `${descCount} 个来源` : '未匹配到来源' }}</span>
            </div>
            <div v-else class="jmt-meta-tabs">
              <span :class="['jmt-meta-tab', { 'jmt-meta-tab--active': activeTab === 'eps' }]" @click="activeTab = 'eps'">章节列表</span>
              <span :class="['jmt-meta-tab', { 'jmt-meta-tab--active': activeTab === 'desc' }]" @click="activeTab = 'desc'">简介<span v-if="descCount" style="margin-left:4px;opacity:.6">({{ descCount }})</span></span>
              <span :class="['jmt-meta-tab', { 'jmt-meta-tab--active': activeTab === 'comments' }]" @click="activeTab = 'comments'">漫画评论<span v-if="comic?.comment_total" style="margin-left:4px;opacity:.6">({{ comic?.comment_total }})</span></span>
            </div>
            <section v-if="activeTab === 'eps'" class="jmt-meta-zip">
              <div class="jmt-ep-list-header">
                <div class="jmt-ep-list-header-left">
                  <n-checkbox v-model:checked="showReadable" size="small">可读</n-checkbox>
                  <n-input v-model:value="filterText" placeholder="筛选章节" size="tiny" clearable class="jmt-ep-filter" />
                </div>
                <div class="jmt-ep-list-header-right">
                  <n-checkbox v-model:checked="withMeta" size="small">附带作品信息</n-checkbox>
                  <n-button size="tiny" :disabled="!showDownloadAll" @click="downloadAllMissing">全部下载</n-button>
                </div>
              </div>
              <div v-if="filteredRows.length" class="jmt-ep-table-wrap">
                <table class="jmt-ep-table">
                  <thead>
                    <tr>
                      <th class="jmt-ep-col-chk">
                        <n-checkbox
                          size="small"
                          :checked="allSelected"
                          :indeterminate="someSelected"
                          :disabled="!selectableRows.length"
                          @update:checked="toggleSelectAll"
                        />
                      </th>
                      <th class="jmt-ep-col-no">章节</th>
                      <th>标题</th>
                      <th class="jmt-ep-col-st">状态</th>
                      <th class="jmt-ep-col-act">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in filteredRows" :key="row.zipKey" class="jmt-ep-tr">
                      <td>
                        <n-checkbox
                          size="small"
                          :checked="selectedKeys.has(row.zipKey)"
                          :disabled="!rowSelectable(row)"
                          @update:checked="() => toggleSelect(row.zipKey)"
                        />
                      </td>
                      <td class="jmt-ep-no xxx-text">{{ row.epNo }}</td>
                      <td class="jmt-ep-title-cell xxx-text">{{ row.epTitle }}</td>
                      <td>
                        <template v-if="dlUi(row).kind === 'ready'">
                          <n-tag v-if="isRead(row.zipKey)" size="small" type="success" bordered>已读</n-tag>
                          <n-tag v-else size="small" type="success" bordered>已下载</n-tag>
                        </template>
                        <n-tag v-else-if="dlUi(row).kind === 'queued'" size="small" type="info" bordered>{{ (dlUi(row) as any).label || '排队中' }}</n-tag>
                        <span v-else-if="dlUi(row).kind === 'connect'" class="jmt-ep-muted">{{ (dlUi(row) as any).stepText || '准备中' }}</span>
                        <span v-else-if="dlUi(row).kind === 'pct'" class="jmt-ep-prog">
                          <span class="jmt-ep-prog-head">
                            <span class="jmt-ep-prog-label">{{ (dlUi(row) as any).label || '下载中' }}</span>
                            <b class="jmt-ep-prog-pct">{{ (dlUi(row) as any).indeterminate ? '…' : `${(dlUi(row) as any).pct}%` }}</b>
                          </span>
                          <span class="jmz-dl-track" :class="{ 'jmz-dl-track--busy': (dlUi(row) as any).indeterminate }">
                            <span v-if="!(dlUi(row) as any).indeterminate" class="jmz-dl-fill" :style="{ width: `${(dlUi(row) as any).pct}%` }" />
                          </span>
                          <span class="jmt-ep-pct">{{ (dlUi(row) as any).bytes }}</span>
                        </span>
                        <span v-else-if="dlUi(row).kind === 'error'" class="jmt-ep-err">{{ (dlUi(row) as any).msg || '下载失败' }}</span>
                        <span v-else class="jmt-ep-muted">未下载</span>
                      </td>
                      <td class="jmt-ep-act-cell">
                        <n-button v-if="dlUi(row).kind === 'ready'" size="tiny" type="primary" @click="onRead(row)">阅读</n-button>
                        <n-button v-else-if="dlUi(row).kind === 'idle'" size="tiny" @click="postDownload(row.zipKey, row.label)">下载</n-button>
                        <n-button v-else-if="dlUi(row).kind === 'error'" size="tiny" type="error" quaternary @click="postDownload(row.zipKey, row.label)">重试</n-button>
                        <span v-else class="jmt-ep-muted">—</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div v-if="filteredRows.length" class="jmt-ep-foot">
                <span>共 <b>{{ filteredRows.length }}</b> 话</span>
                <span v-if="dialog" class="jmt-ep-foot-dot">·</span>
                <span>已下载 <b>{{ readyCount }}</b></span>
                <span v-if="dialog" class="jmt-ep-foot-dot">·</span>
                <span v-if="!dialog">已读 <b>{{ readCount }}</b></span>
                <span>已选 <b>{{ selectedActionCount }}</b></span>
                <span class="jmt-ep-foot-sp" />
                <n-button size="tiny" quaternary :disabled="!selectedActionCount" @click="clearSelection">清除</n-button>
                <n-button size="tiny" type="primary" :disabled="!selectedActionCount" @click="downloadSelected">下载选中</n-button>
              </div>
              <n-empty v-else description="无 ZIP 项" style="padding:20px 0" />
            </section>
            <section v-else-if="activeTab === 'desc'" class="jmt-meta-desc">
              <ComicDescriptions
                :descriptions="descriptions"
                :sources="scrapeSources"
                :checks="scrapeChecks"
                :logs="scrapeLogs"
                :progress="scrapeProgress"
                :running="scrapeRunning"
                :busy="scraping"
                @scrape="runScrape"
                @manual="openManual"
                @settings="openSettings('scrapers')"
              />
            </section>
            <section v-else class="jmt-meta-comments">
              <div class="jmt-cmt-form">
                <div v-if="dialog" class="jmt-cmt-who">
                  <span class="jmt-cmt-myavatar">{{ myInitial }}</span>
                  <b class="xxx-text">{{ myName }}</b>
                  <span v-if="myLevel" class="jmt-cmt-mylv xxx-text">{{ myLevel }}</span>
                  <span class="jmt-cmt-note">友善交流，剧透请标注</span>
                </div>
                <div class="jmt-cmt-input-wrap">
                  <n-input v-model:value="commentText" class="jmt-cmt-main-input" type="textarea" :placeholder="dialog ? '说说你对这本的看法…' : '发表评论'" :disabled="postingComment" :maxlength="500" :autosize="dialog ? { minRows: 3, maxRows: 3 } : { minRows: 2, maxRows: 4 }" />
                </div>
                <div class="jmt-cmt-form-actions">
                  <n-popover trigger="click" placement="bottom-start">
                    <template #trigger>
                      <n-button quaternary size="tiny" class="jmt-cmt-emoji-btn" title="表情">
                        <template #icon><n-icon :component="HappyOutline" size="17" /></template>
                      </n-button>
                    </template>
                    <div class="jmt-cmt-emoji-grid" style="background:var(--jmz-panel);border:1px solid var(--jmz-border);border-radius:6px">
                      <img v-for="e in emojis" :key="e" :src="emojiImageUrl(e)" :alt="e" class="jmt-cmt-emoji-item" @click="insertEmoji(e)" />
                    </div>
                  </n-popover>
                  <span v-if="dialog" class="jmt-cmt-count">{{ commentText.length }} / 500</span>
                  <n-button class="jmt-cmt-send" type="primary" :disabled="!commentText.trim()" :loading="postingComment" @click="postComment">发表</n-button>
                </div>
              </div>
              <div v-if="!dialog" class="jmt-cmt-header">
                <div style="flex:1" />
                <n-pagination :page="commentPage" :page-count="Math.max(commentPages, 1)" :page-size="1" size="small" :disabled="commentsLoading" @update:page="goCommentPage" />
                <div style="flex:1" />
              </div>
              <div class="jmt-cmt-list">
                <div ref="cmtListRef" class="jmt-cmt-scroll">
                  <div style="min-height:80px">
                  <RegionError v-if="commentsError" :message="commentsError" :loading="commentsLoading" @retry="loadComments(commentPage)" />
                  <template v-else-if="comments.length">
                  <div v-for="c in sortedComments" :key="c.CID" class="jmt-cmt-card">
                    <img :src="avatarUrl(c.photo)" alt="" class="jmt-cmt-avatar-img" />
                    <div class="jmt-cmt-body">
                      <div class="jmt-cmt-top">
                        <span class="jmt-cmt-user xxx-text">{{ c.nickname || c.username }}</span>
                        <span v-if="c.expinfo?.level_name" class="jmt-cmt-level xxx-text">{{ c.expinfo.level_name }}</span>
                        <n-tag v-if="c.spoiler === '1'" size="tiny" type="warning" bordered>含剧透</n-tag>
                        <span class="jmt-cmt-time">{{ fmtCommentTime(c.addtime || c.update_at) }}</span>
                      </div>
                      <div class="jmt-cmt-content" v-html="harmonyEnabled ? '**' : c.content"></div>
                      <div class="jmt-cmt-actions">
                        <span class="jmt-cmt-action-btn" role="button" tabindex="0" @click="startReply(c)" @keyup.enter="startReply(c)">回复</span>
                        <span class="jmt-cmt-likes"><n-icon :component="ThumbsUpOutline" size="12" /> {{ c.likes || 0 }}</span>
                        <span v-if="c.replys?.length" class="jmt-cmt-reply-toggle" @click="toggleReplies(c)">{{ expandedReply(c) ? '收起回复' : `${c.replys.length} 条回复` }}</span>
                      </div>
                      <div v-if="replyingTo === c.CID" class="jmt-cmt-reply-box">
                        <div class="jmt-cmt-reply-indicator">回复 @<span class="xxx-text">{{ c.nickname || c.username }}</span></div>
                        <div class="jmt-cmt-reply-input-wrap">
                          <n-input v-model:value="replyText" type="textarea" placeholder="输入回复内容" :disabled="postingReply" :autosize="{ minRows: 2, maxRows: 4 }" />
                          <n-popover trigger="click" placement="bottom-end">
                            <template #trigger>
                              <n-button quaternary size="tiny" class="jmt-cmt-emoji-btn">
                                <template #icon><n-icon :component="HappyOutline" size="18" /></template>
                              </n-button>
                            </template>
                            <div class="jmt-cmt-emoji-grid" style="background:var(--jmz-panel);border:1px solid var(--jmz-border);border-radius:6px">
                              <img v-for="e in emojis" :key="e" :src="emojiImageUrl(e)" :alt="e" class="jmt-cmt-emoji-item" @click="replyText += e" />
                            </div>
                          </n-popover>
                        </div>
                        <div class="jmt-cmt-reply-actions">
                          <n-button size="tiny" quaternary @click="replyingTo = null">取消</n-button>
                          <n-button size="tiny" type="primary" :disabled="!replyText.trim()" :loading="postingReply" @click="postReply(c.CID)">回复</n-button>
                        </div>
                      </div>
                      <div v-if="expandedReply(c) && c.replys?.length" class="jmt-cmt-replies">
                        <div v-for="r in c.replys" :key="r.CID" class="jmt-cmt-reply">
                          <img :src="avatarUrl(r.photo)" alt="" class="jmt-cmt-reply-avatar" />
                          <div class="jmt-cmt-reply-body">
                            <span class="jmt-cmt-reply-user xxx-text">{{ r.nickname || r.username }}</span>
                            <span class="jmt-cmt-reply-text" v-html="harmonyEnabled ? '**' : r.content"></span>
                            <div class="jmt-cmt-reply-foot">
                              <span class="jmt-cmt-reply-time">{{ fmtCommentTime(r.addtime) }}</span>
                              <span class="jmt-cmt-action-btn" role="button" tabindex="0" @click="startReply(r)" @keyup.enter="startReply(r)">回复</span>
                            </div>
                            <div v-if="replyingTo === r.CID" class="jmt-cmt-reply-box">
                              <div class="jmt-cmt-reply-indicator">回复 @<span class="xxx-text">{{ r.nickname || r.username }}</span></div>
                              <div class="jmt-cmt-reply-input-wrap">
                                <n-input v-model:value="replyText" type="textarea" placeholder="输入回复内容" :disabled="postingReply" :autosize="{ minRows: 2, maxRows: 4 }" />
                                <n-popover trigger="click" placement="bottom-end">
                                  <template #trigger>
                                    <n-button quaternary size="tiny" class="jmt-cmt-emoji-btn">
                                      <template #icon><n-icon :component="HappyOutline" size="18" /></template>
                                    </n-button>
                                  </template>
                                  <div class="jmt-cmt-emoji-grid" style="background:var(--jmz-panel);border:1px solid var(--jmz-border);border-radius:6px">
                                    <img v-for="e in emojis" :key="e" :src="emojiImageUrl(e)" :alt="e" class="jmt-cmt-emoji-item" @click="replyText += e" />
                                  </div>
                                </n-popover>
                              </div>
                              <div class="jmt-cmt-reply-actions">
                                <n-button size="tiny" quaternary @click="replyingTo = null">取消</n-button>
                                <n-button size="tiny" type="primary" :disabled="!replyText.trim()" :loading="postingReply" @click="postReply(r.CID)">回复</n-button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
                <n-empty v-if="!commentsLoading && !comments.length && !commentsError" description="暂无评论" />
                  </div>
                </div>
                <div v-if="commentsLoading" class="jmt-cmt-loading">
                  <n-spin size="medium" />
                </div>
              </div>
              <footer v-if="dialog" class="jmt-cmt-foot">
                <span class="jmt-cmt-foot-count">共 {{ commentTotal }} 条</span>
                <div class="jmt-cmt-pages">
                  <button type="button" :disabled="commentPage === 1 || commentsLoading" @click="goCommentPage(commentPage - 1)">‹</button>
                  <template v-for="it in commentPageItems" :key="it.key">
                    <button v-if="it.page" type="button" :class="{ on: it.page === commentPage }" @click="goCommentPage(it.page)">{{ it.label }}</button>
                    <span v-else class="jmt-cmt-page-gap">{{ it.label }}</span>
                  </template>
                  <button type="button" :disabled="commentPage === Math.max(commentPages, 1) || commentsLoading" @click="goCommentPage(commentPage + 1)">›</button>
                </div>
                <span class="jmt-cmt-foot-per">每页 10 条</span>
              </footer>
            </section>
            </div>
        </template>
        <div v-else-if="loading" class="jmt-meta-loading" />
        <n-empty v-else description="未找到该漫画" />
      </div>
      </n-spin>
    </div>

    <n-modal
      v-model:show="manualOpen"
      preset="card"
      title="手动补录简介"
      style="width: 560px; max-width: 94vw"
      :mask-closable="!savingManual"
    >
      <div class="jmt-manual">
        <n-input
          v-model:value="manualContent"
          type="textarea"
          placeholder="粘贴简介正文…"
          :autosize="{ minRows: 6, maxRows: 12 }"
        />
        <n-input v-model:value="manualUrl" size="small" placeholder="原始页面地址（可选，http/https）" />
        <div class="jmt-manual-hint">会以「手动补录」作为来源写入这本作品；重复补录覆盖上一条，不占用其他来源的 tab。</div>
      </div>
      <template #footer>
        <div class="jmt-manual-foot">
          <n-button size="small" :disabled="savingManual" @click="manualOpen = false">取消</n-button>
          <n-button size="small" type="primary" :loading="savingManual" :disabled="savingManual || !manualContent.trim()" @click="saveManual">保存</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, inject, nextTick, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useMessage, useDialog } from 'naive-ui'
import { ArrowBackOutline, EyeOutline, HeartOutline, ThumbsUpOutline, HappyOutline } from '@vicons/ionicons5'
import coinIcon from '@/assets/icons/JCOIN-01.png'
import { getJson, postJson } from '@/api'
import { useZipReader } from '@/composables/useZipReader'
import RegionError from '@/components/RegionError.vue'
import ComicDescriptions from '@/components/ComicDescriptions.vue'
import { useJmLiveStore } from '@/stores/jmLive'
import { useReadStore } from '@/stores/reads'
import { useUserStore } from '@/stores/user'
import type { Comic, ComicDescription, ComicScrapeLog, ZipStatus } from '@/types'

const props = withDefaults(defineProps<{
  num?: string
  dialog?: boolean
  fetchRemote?: boolean
  disableDefaultChip?: boolean
}>(), {
  fetchRemote: true
})
const emit = defineEmits<{
  close: []
  'title-changed': [title: string]
  'work-click': [work: string, event: MouseEvent | KeyboardEvent]
  'author-click': [author: string, event: MouseEvent | KeyboardEvent]
  'tag-click': [tag: string, event: MouseEvent | KeyboardEvent]
  'actor-click': [actor: string, event: MouseEvent | KeyboardEvent]
}>()

const route = useRoute()
const router = useRouter()
const message = useMessage()
const nDialog = useDialog()
const applyHarmony = inject<(() => void) | undefined>('applyHarmony', undefined)
const harmonyEnabled = inject<Ref<boolean>>('harmonyEnabled', ref(false))
const live = useJmLiveStore()
const { openComic } = useZipReader()
const withMeta = ref(true)
const activeTab = ref('eps')

const cmtListRef = ref<HTMLElement | null>(null)
const comments = ref<any[]>([])
const commentsLoading = ref(false)
const commentsError = ref('')
const commentSort = ref<'new' | 'old' | 'likes'>('new')
const sortedComments = computed(() => {
  const rows = [...comments.value]
  if (commentSort.value === 'likes') {
    return rows.sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0))
  }
  const parseTime = (v: any) => {
    const n = Date.parse(String(v || '').replace(/-/g, '/'))
    return Number.isFinite(n) ? n : 0
  }
  return rows.sort((a, b) => {
    const d = parseTime(a.addtime || a.update_at) - parseTime(b.addtime || b.update_at)
    return commentSort.value === 'old' ? d : -d
  })
})
function shiftCommentSort(v: 'new' | 'old' | 'likes') {
  commentSort.value = v
  cmtListRef.value?.scrollTo({ top: 0 })
}
const commentText = ref('')
const postingComment = ref(false)
const commentPage = ref(1)
const commentTotal = ref(0)
const commentPages = computed(() => Math.ceil(commentTotal.value / 10))
type CommentPageItem = { key: string; label: string; page: number | null }
const commentPageItems = computed<CommentPageItem[]>(() => {
  const total = Math.max(commentPages.value, 1)
  const cur = Math.min(Math.max(commentPage.value, 1), total)
  if (total <= 10) {
    return Array.from({ length: total }, (_, i) => ({ key: String(i + 1), label: String(i + 1), page: i + 1 }))
  }
  const pages = new Set<number>([1, total])
  for (let p = cur - 3; p <= cur + 3; p++) {
    if (p >= 1 && p <= total) pages.add(p)
  }
  const sorted = [...pages].sort((a, b) => a - b)
  const items: CommentPageItem[] = []
  let prev = 0
  for (const p of sorted) {
    if (p - prev > 1) items.push({ key: `gap-${p}`, label: '…', page: null })
    items.push({ key: String(p), label: String(p), page: p })
    prev = p
  }
  return items
})
const expandedCids = ref<Set<string>>(new Set())
const coverLoaded = ref(false)
const SHOW_LIMIT = 8
const expandAuthor = ref(false)
const expandTags = ref(false)
const expandWorks = ref(false)
const expandActors = ref(false)
const replyingTo = ref<string | null>(null)
const replyText = ref('')
const postingReply = ref(false)

function avatarUrl(photo: string) {
  if (!photo || photo.startsWith('nopic')) {
    return '/file/www.cdngwc.cc/media/users/nopic-null.gif?originUrl=https%3A%2F%2Fwww.cdngwc.cc%2Fmedia%2Fusers%2Fnopic-null.gif'
  }
  return `/file/www.cdngwc.cc/media/users/orig/${photo}?originUrl=${encodeURIComponent('https://www.cdngwc.cc/media/users/orig/' + photo)}`
}

function expandedReply(c: any) {
  return expandedCids.value.has(String(c.CID))
}
function toggleReplies(c: any) {
  const s = new Set(expandedCids.value)
  const id = String(c.CID)
  if (s.has(id)) s.delete(id); else s.add(id)
  expandedCids.value = s
}

async function loadComments(page?: number) {
  const aid = albumNum.value
  if (!Number.isFinite(aid)) return
  const p = page ?? commentPage.value
  commentsLoading.value = true
  commentsError.value = ''
  try {
    const j = await getJson(`/forum?aid=${aid}&page=${p}`)
    if (j.ok) {
      comments.value = j.list || []
      commentTotal.value = Number(j.total) || 0
      commentPage.value = p
    } else {
      commentsError.value = j.msg || j.message || '加载评论失败'
    }
  } catch (e: any) {
    commentsError.value = String(e?.message || e)
  } finally {
    commentsLoading.value = false
  }
}

function goCommentPage(p: number) {
  commentPage.value = p
  cmtListRef.value?.scrollTo({ top: 0 })
  loadComments(p)
}

async function postComment() {
  const text = commentText.value.trim()
  if (!text) return
  const aid = albumNum.value
  if (!Number.isFinite(aid)) return
  postingComment.value = true
  try {
    const j = await postJson(`/comment`, { comment: text, aid })
    if (j.ok) {
      message.success(j.msg || j.message || '评论成功')
      commentText.value = ''
      loadComments()
    } else {
      message.error(j.msg || j.message || '评论失败')
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    postingComment.value = false
  }
}

function startReply(c: any) {
  if (replyingTo.value === c.CID) {
    replyingTo.value = null
    replyText.value = ''
    return
  }
  replyingTo.value = c.CID
  replyText.value = ''
}

async function postReply(cid: string) {
  const text = replyText.value.trim()
  if (!text) return
  const aid = albumNum.value
  if (!Number.isFinite(aid)) return
  postingReply.value = true
  try {
    const j = await postJson(`/comment`, { comment: text, aid, comment_id: cid })
    if (j.ok) {
      message.success(j.msg || j.message || '回复成功')
      replyText.value = ''
      replyingTo.value = null
      loadComments()
    } else {
      message.error(j.msg || j.message || '回复失败')
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    postingReply.value = false
  }
}

function fmtCommentTime(ts: string | undefined): string {
  if (!ts) return ''
  const n = Number(ts)
  const d = Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date(ts)
  if (!Number.isFinite(d.getTime())) return ts
  const Y = d.getFullYear()
  const M = String(d.getMonth() + 1).padStart(2, '0')
  const D = String(d.getDate()).padStart(2, '0')
  return `${Y}-${M}-${D}`
}

const emojis = [
  '😀','😂','🤣','😊','😍','🤔','😜','😎',
  '👍','🔥','💯','⭐','🎉','❤️','😢','😡',
  '🥺','😱','🤗','😈','👻','🎃','💀','👽',
  '👋','✌️','🤞','👌','🤙','💪','🙏','💅',
  '🐱','🐶','🐼','🐸','🐷','🌹','🌸','🌺',
  '🍕','🍔','🌮','🍩','🎂','🍺','☕','🎵',
  '✨','💥','💫','🌈','⚡','🎶','🎈','🎊',
]

function emojiImageUrl(e: string): string {
  const code = e.codePointAt(0)
  if (!code) return ''
  return `https://cdn.jsdelivr.net/emojione/assets/3.1/png/32/${code.toString(16)}.png`
}
function insertEmoji(e: string) {
  commentText.value += e
}

const filterText = ref('')
const showReadable = ref(false)

const filteredRows = computed(() => {
  let rows = zipRows.value
  if (showReadable.value) {
    rows = rows.filter(r => r.st?.exists)
  }
  if (filterText.value) {
    const q = filterText.value.toLowerCase()
    rows = rows.filter(r => r.epTitle.toLowerCase().includes(q) || r.zipKey.includes(q))
  }
  return rows
})

const albumNum = computed(() => Math.floor(Number(props.num || route.params.num)))
const readStore = useReadStore()
const userStore = useUserStore()
const myName = computed(() => userStore.memberInfo?.username || userStore.storedUsername || '我')
const myLevel = computed(() => userStore.memberInfo?.level_name || '')
const myInitial = computed(() => String(myName.value || '我').slice(0, 1).toUpperCase())

function isRead(zipKey: string) {
  return readStore.isRead(Number(zipKey))
}

const loading = ref(true)
const comic = ref<Comic | null>(null)
/** 简介按来源汇总（JM 主站 + 刮削源），弹窗右侧「简介」tab 使用 */
const descriptions = ref<ComicDescription[]>([])
const descCount = computed(() => (descriptions.value || []).filter((d) => String(d?.content || '').trim()).length)
/** 刮削源统计与单本运行记录（简介空态面板用） */
const scrapeSources = ref<{
  total: number
  enabled: number
  checked: number
  list: { id: string; label: string; enabled: boolean }[]
}>({ total: 0, enabled: 0, checked: 0, list: [] })
const scrapeChecks = ref<ComicDescription[]>([])
const scrapeLogs = ref<ComicScrapeLog[]>([])
const scraping = ref(false)
/** 当前这本的逐源刮削进度（全局 WS 推送，别的本的进度不混进来） */
const scrapeProgress = computed(() => {
  const p = live.scrapeProgress
  if (!p || Number(p.comicId) !== albumNum.value) return null
  return p
})
/** 这本当前正在并行刮削的源 id 列表（用于逐源显示加载态） */
const scrapeRunning = computed(() => live.scrapeRunning[albumNum.value] || [])
watch(scrapeProgress, (p) => {
  if (!p) return
  // 服务端每次都带上本轮已完成的全部记录，直接覆盖，不逐条追加
  if (Array.isArray(p.logs)) scrapeLogs.value = p.logs as ComicScrapeLog[]
}, { flush: 'sync' })
const manualOpen = ref(false)
const manualContent = ref('')
const manualUrl = ref('')
const savingManual = ref(false)
const openSettings = inject<(tab?: string) => void>('jmzOpenSettings', () => {})
const previewImages = computed(() => (comic.value?.images || []).slice(1))
const visibleAuthor = computed(() => expandAuthor.value ? (comic.value?.author || []) : (comic.value?.author || []).slice(0, SHOW_LIMIT))
const visibleTags = computed(() => expandTags.value ? (comic.value?.tags || []) : (comic.value?.tags || []).slice(0, SHOW_LIMIT))
const visibleWorks = computed(() => expandWorks.value ? (comic.value?.works || []) : (comic.value?.works || []).slice(0, SHOW_LIMIT))
const visibleActors = computed(() => expandActors.value ? (comic.value?.actors || []) : (comic.value?.actors || []).slice(0, SHOW_LIMIT))
const coverRef = ref<HTMLImageElement | null>(null)

watch(coverRef, (el) => {
  if (el && el.complete && el.naturalWidth > 0) coverLoaded.value = true
})

const zipStatus = ref<Record<string, ZipStatus>>({})
const pend = ref<Set<string>>(new Set())

function addPending(k: string) { const n = new Set(pend.value); n.add(String(k)); pend.value = n }
function delPending(k: string) {
  if (!pend.value.has(String(k))) return
  const n = new Set(pend.value); n.delete(String(k)); pend.value = n
}

async function loadScrapeStatus(n: number) {
  try {
    const j = await getJson(`/comics/${n}/scrape-status`)
    if (!j?.ok) return
    scrapeLogs.value = Array.isArray(j.logs) ? j.logs : []
    scrapeChecks.value = Array.isArray(j.checks) ? j.checks : []
    if (j.sources) {
      scrapeSources.value = {
        total: Number(j.sources.total) || 0,
        enabled: Number(j.sources.enabled) || 0,
        checked: Number(j.sources.checked) || 0,
        list: Array.isArray(j.sources.list) ? j.sources.list : [],
      }
    }
  } catch {
    // 记录读不到不影响详情；空态仍会显示“未尝试”
  }
}

/** 底层自动按「标题 / 作者」在各源站内搜索，不需要用户填品番或地址 */
async function runScrape() {
  const n = albumNum.value
  if (!Number.isFinite(n) || n < 1 || scraping.value) return
  scraping.value = true
  // 新一轮开始先清掉上一轮记录和进度，避免旧行和新行混在一起
  scrapeLogs.value = []
  live.clearScrapeProgress()
  try {
    const j = await postJson(`/comics/${n}/scrape-desc`, {})
    if (!j?.ok) throw new Error(j?.message || '刮削失败')
    descriptions.value = Array.isArray(j.descriptions) ? j.descriptions : descriptions.value
    scrapeLogs.value = Array.isArray(j.logs) ? j.logs : []
    scrapeChecks.value = Array.isArray(j.checks) ? j.checks : []
    if (j.sources) {
      scrapeSources.value = {
        total: Number(j.sources.total) || 0,
        enabled: Number(j.sources.enabled) || 0,
        checked: Number(j.sources.checked) || 0,
        list: Array.isArray(j.sources.list) ? j.sources.list : [],
      }
    }
    const hit = descriptions.value.some((d) => String(d?.source || '') !== 'jm' && String(d?.content || '').trim())
    if (hit) {
      message.success('已刮到简介')
    } else {
      message.warning('这次没有匹配到简介，看下方逐源记录')
    }
  } catch (e: any) {
    message.error(String(e?.message || e))
    void loadScrapeStatus(n)
  } finally {
    scraping.value = false
  }
}

function openManual() {
  manualContent.value = ''
  manualUrl.value = ''
  manualOpen.value = true
}

async function saveManual() {
  const n = albumNum.value
  const content = manualContent.value.trim()
  if (!Number.isFinite(n) || n < 1 || !content || savingManual.value) return
  savingManual.value = true
  try {
    const j = await postJson(`/comics/${n}/descriptions`, {
      content,
      url: manualUrl.value.trim(),
    })
    if (!j?.ok) throw new Error(j?.message || '保存失败')
    descriptions.value = Array.isArray(j.descriptions) ? j.descriptions : descriptions.value
    manualOpen.value = false
    message.success('已补录简介')
  } catch (e: any) {
    message.error(String(e?.message || e))
  } finally {
    savingManual.value = false
  }
}

async function loadDetail(silent = false) {
  const n = albumNum.value
  if (!Number.isFinite(n) || n < 1) return
  if (!silent) loading.value = true
  try {
    if (props.fetchRemote !== false) {
      const j = await postJson(`/comics/${n}/fetch-meta`)
      if (!j.ok) throw new Error(j.msg || j.message || '加载失败')
      comic.value = j.comic
      descriptions.value = Array.isArray(j.descriptions) ? j.descriptions : []
      if (j.comic) emit('title-changed', `${j.comic.name || ''}`)
      zipStatus.value = j.zipStatus || {}
    } else {
      const j = await getJson(`/comics/${n}`)
      if (!j.ok || !j.comic) throw new Error(j.msg || j.message || '加载失败')
      comic.value = j.comic
      descriptions.value = Array.isArray(j.descriptions) ? j.descriptions : []
      if (j.comic) emit('title-changed', `${j.comic.name || ''}`)
      zipStatus.value = j.zipStatus || {}
    }
    const ids = [albumNum.value]
    if (comic.value?.series?.length) {
      ids.push(...comic.value.series.map((e: any) => Number(e.id)))
    }
    readStore.checkReads(ids)
    if (comic.value?.comment_total) commentTotal.value = Number(comic.value.comment_total) || commentTotal.value
    void loadScrapeStatus(n)
    if (props.dialog && !comments.value.length && !commentsLoading.value) void loadComments(1)
    const base = zipStatus.value
    const ws = live.zipByKey
    for (const k of new Set([...Object.keys(base), ...Object.keys(ws)])) {
      if (pend.value.has(k) && ((ws[k]?.exists || base[k]?.exists) || ws[k]?.download?.status === 'waiting')) delPending(k)
    }
  } catch (e: any) {
    if (!silent) { message.error(String(e?.message || e)); comic.value = null }
  } finally {
    if (!silent) loading.value = false
    await nextTick()
    applyHarmony?.()
  }
}

watch(() => props.num || route.params.num, (num) => {
  const n = Math.floor(Number(num))
  if (Number.isFinite(n) && n >= 1) {
    emit('title-changed', `JM${n}`)
    coverLoaded.value = false
  }
  void loadDetail(false)
}, { immediate: true })
watch(albumNum, (num) => { if (Number.isFinite(num) && num >= 1) live.clearZipByKey() }, { immediate: true })
watch(activeTab, (tab) => { if (tab === 'comments') loadComments() })

interface ZipRow {
  zipKey: string; num: number; epNo: number; zipLabel: string; epTitle: string; label: string; st: ZipStatus
}

const zipStatusMerged = computed(() => {
  if (!comic.value) return {}
  const c = comic.value
  const eps = Array.isArray(c.series) && c.series.length ? c.series : null
  const nums = eps ? eps.map(e => Number(e.id)).filter(n => Number.isFinite(n)) : [Number(c.id)].filter(n => Number.isFinite(n))
  const base = zipStatus.value || {}
  const ws = live.zipByKey
  const z: Record<string, ZipStatus> = {}
  for (const num of nums) {
    const sk = String(num)
    const b = base[sk] || {}
    const w = ws[sk] || {}
    z[sk] = { exists: 'exists' in w ? w.exists : b.exists, download: 'download' in w ? w.download : b.download }
  }
  return z
})

const zipRows = computed<ZipRow[]>(() => {
  if (!comic.value) return []
  const c = comic.value
  const z = zipStatusMerged.value
  const eps = Array.isArray(c.series) && c.series.length ? c.series : null
  const nums = eps ? eps.map(e => Number(e.id)).filter(n => Number.isFinite(n)) : [Number(c.id)].filter(n => Number.isFinite(n))
  return nums.map((num, idx) => {
    const sk = String(num)
    const st = z[sk] || {}
    const ep = eps?.find(e => Number(e.id) === num)
    const epNo = idx + 1
    const siteName = (ep ? String(ep.name ?? '') : String(c.name ?? '')).trim() || `第 ${epNo} 话`
    const zipLabel = `JM${num}`
    return { zipKey: sk, num, epNo, zipLabel, epTitle: siteName, label: [zipLabel, siteName].filter(Boolean).join(' '), st }
  })
})

const showDownloadAll = computed(() => {
  const rows = zipRows.value
  if (!rows.length) return false
  return rows.some((r) => !r.st?.exists)
})

const STEP_LABEL: Record<string, string> = {
  download_page: '下载页', captcha: '验证码', real_link: '获取链接',
  download: '写入文件', cloud_flare_cookie: '访问校验', login_page: '登录页',
  login_api: '登录接口', login_meiman: '门户', info_page: '信息页', file: '文件',
}

function stepLabel(step?: string, stepState?: string) {
  if (!step) return ''
  const name = STEP_LABEL[step] || String(step).replace(/_/g, ' ')
  if (stepState === 'start' || stepState === 'running') return `正在${name}`
  if (stepState === 'success') return `${name}完成`
  if (stepState === 'error') return `${name}失败`
  return name
}

function dlUi(row: ZipRow) {
  const sk = String(row.zipKey)
  const st = row.st
  if (st?.exists) return { kind: 'ready' } as const
  const d = st?.download
  const stText = stepLabel(d?.step, d?.stepState)
  if (d?.status === 'error') return { kind: 'error', msg: String(d.error || '下载失败'), stepText: stText } as const
  const run = d?.status === 'running' || d?.status === 'start'
  if (run) {
    const t = Number(d.total); const c = Number(d.complete)
    if (Number.isFinite(t) && t > 0) {
      const pct = Math.min(100, Math.round((c / t) * 100))
      return { kind: 'pct', pct, label: stText || '下载中', bytes: `${fmtBytes(c)} / ${fmtBytes(t)}`, indeterminate: false } as const
    }
    if (Number.isFinite(c) && c > 0) return { kind: 'pct', pct: 0, label: stText || '下载中', bytes: `${fmtBytes(c)}（总长未知）`, indeterminate: true } as const
    return { kind: 'connect', stepText: stText || '准备中' } as const
  }
  if (d?.status === 'waiting') return { kind: 'queued', label: stText || '排队中' } as const
  if (d?.status === 'done' && !st?.exists) return { kind: 'idle' } as const
  if (pend.value.has(sk)) return { kind: 'queued', label: '排队中' } as const
  return { kind: 'idle' } as const
}

const posting = new Set<string>()
async function postDownload(zipKey: string, label: string, silent = false) {
  if (posting.has(zipKey)) return
  posting.add(zipKey)
  const n = albumNum.value
  addPending(zipKey)
  try {
    const j = await postJson(`/comics/${n}/download`, {
      episodeNumber: Number(zipKey),
      downloadLabel: String(label || '').slice(0, 240),
      coverUrl: comic.value?.cover || '',
      title: comic.value?.name || '',
      episodeTitle: zipRows.value.find(r => r.zipKey === zipKey)?.epTitle || '',
      withMeta: withMeta.value,
    })
    if (!j.ok) throw new Error(j.msg || j.message || '排队失败')
    if (!silent) message.success('已加入下载队列')
  } catch (e: any) { delPending(zipKey); if (!silent) message.error(String(e?.message || e)); throw e }
  finally { posting.delete(zipKey) }
}

async function downloadAllMissing() {
  const rows = zipRows.value.filter(row => !row.st?.exists)
  if (!rows.length) { message.info('ZIP 均已就绪'); return }
  let ok = 0
  for (const row of rows) {
    const d = row.st?.download
    if (d && ['waiting', 'running', 'start'].includes(d.status)) continue
    try { await postDownload(row.zipKey, row.label, true); ok += 1 }
    catch { break }
  }
  if (ok) message.success(`已加入 ${ok} 项到下载队列`)
  else message.info('没有可排队的项')
}

const selectedKeys = ref<Set<string>>(new Set())
const readyCount = computed(() => filteredRows.value.filter(r => r.st?.exists).length)
const readyTotal = computed(() => zipRows.value.filter(r => r.st?.exists).length)
const readCount = computed(() => filteredRows.value.filter(r => r.st?.exists && isRead(r.zipKey)).length)
const selectableRows = computed(() => filteredRows.value.filter(r => rowSelectable(r)))
const allSelected = computed(() => selectableRows.value.length > 0 && selectableRows.value.every(r => selectedKeys.value.has(r.zipKey)))
const someSelected = computed(() => !allSelected.value && selectableRows.value.some(r => selectedKeys.value.has(r.zipKey)))
const selectedActionCount = computed(() => filteredRows.value.filter(r => selectedKeys.value.has(r.zipKey) && rowSelectable(r)).length)

function rowSelectable(row: ZipRow) {
  if (row.st?.exists) return false
  const st = String(row.st?.download?.status || '')
  return !['waiting', 'running', 'start'].includes(st)
}

function toggleSelect(key: string) {
  const next = new Set(selectedKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  selectedKeys.value = next
}

function toggleSelectAll(checked: boolean) {
  const next = new Set(selectedKeys.value)
  for (const r of selectableRows.value) {
    if (checked) next.add(r.zipKey)
    else next.delete(r.zipKey)
  }
  selectedKeys.value = next
}

function clearSelection() {
  selectedKeys.value = new Set()
}

watch(albumNum, () => { selectedKeys.value = new Set() })

async function downloadSelected() {
  const rows = filteredRows.value.filter(r => selectedKeys.value.has(r.zipKey) && !r.st?.exists)
  if (!rows.length) { message.info('没有可下载的选中项'); return }
  let ok = 0
  for (const row of rows) {
    const st = String(row.st?.download?.status || '')
    if (['waiting', 'running', 'start'].includes(st)) continue
    try { await postDownload(row.zipKey, row.label, true); ok += 1 }
    catch { break }
  }
  if (ok) message.success(`已加入 ${ok} 项到下载队列`)
  else message.info('没有可排队的项')
}

async function onRead(row: ZipRow) {
  readStore.markRead(albumNum.value, Number(row.zipKey))
  await openComic(albumNum.value, row.zipKey, `${comic.value?.name || ''} · ${row.zipLabel}`)
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push({ name: 'catalog' })
}

function filterByTag(t: string, ev?: Event) {
  ev?.stopPropagation?.()
  t = t.trim()
  if (!t) return
  if (props.dialog) emit('close')
  router.replace({ name: 'catalog', query: { tags: t, page: '1' } })
}

function filterByAuthor(name: string, ev?: Event) {
  ev?.stopPropagation?.()
  const a = String(name || '').trim()
  if (!a) return
  if (props.dialog) emit('close')
  router.replace({ name: 'catalog', query: { author: a, page: '1' } })
}

function filterByWork(w: string, ev?: Event) {
  ev?.stopPropagation?.()
  w = w.trim()
  if (!w) return
  if (props.dialog) emit('close')
  router.replace({ name: 'catalog', query: { works: w, page: '1' } })
}

function onWorkClick(w: string, ev: MouseEvent | KeyboardEvent) {
  emit('work-click', w, ev)
  if (!props.disableDefaultChip) filterByWork(w, ev)
}

function onAuthorClick(a: string, ev: MouseEvent | KeyboardEvent) {
  emit('author-click', a, ev)
  if (!props.disableDefaultChip) filterByAuthor(a, ev)
}

function onActorClick(a: string, ev: MouseEvent | KeyboardEvent) {
  emit('actor-click', a, ev)
  if (!props.disableDefaultChip) {
    ev?.stopPropagation?.()
    a = a.trim()
    if (!a) return
    if (props.dialog) emit('close')
    router.replace({ name: 'catalog', query: { actors: a, page: '1' } })
  }
}

function onTagClick(t: string, ev: MouseEvent | KeyboardEvent) {
  emit('tag-click', t, ev)
  if (!props.disableDefaultChip) filterByTag(t, ev)
}

async function onRedeem() {
  if (!comic.value) return
  const price = comic.value.price ?? 0
  const coin = userStore.memberInfo?.coin ?? 0
  const d = nDialog.warning({
    title: '确认兑换',
    content: `需要 ${price} 金币（当前 ${coin} 金币），确认兑换吗？`,
    positiveText: '确定',
    negativeText: '取消',
    onPositiveClick: async () => {
      d.loading = true
      try {
        const j = await postJson(`/comics/${comic.value!.id}/buy`)
        if (!j.ok) {
          message.error(j.msg || j.message || '兑换失败')
          d.loading = false
          return false
        }
        if (j.memberInfo) {
          userStore.memberInfo = j.memberInfo
        }
        if (j.comic) {
          comic.value = { ...comic.value!, ...j.comic }
        }
        message.success('兑换成功')
      } catch (e: any) {
        message.error(String(e?.message || e))
        d.loading = false
        return false
      }
    }
  })
}

function fmtTime(ts: string | undefined): string {
  if (!ts) return ''
  const n = Number(ts)
  if (!Number.isFinite(n)) return ts
  const d = new Date(n * 1000)
  const Y = d.getFullYear()
  const M = String(d.getMonth() + 1).padStart(2, '0')
  const D = String(d.getDate()).padStart(2, '0')
  return `${Y}-${M}-${D}`
}

function fmtCount(v: string | number | undefined): string {
  if (v == null || v === '') return '—'
  const n = Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(v)
}

function fmtBytes(n: number) {
  const x = Number(n)
  if (!Number.isFinite(x) || x < 0) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = x
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1 }
  const d = i === 0 ? 0 : i === 1 ? 1 : 2
  return `${v.toFixed(d)} ${u[i]}`
}
</script>

<style scoped>
.jmt-meta-loading {
  min-height: 250px;
}
/* --- layout --- */
.jmz-meta {
  display: flex;
  flex-direction: column;
}
.jmz-meta--page {
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 16px;
  overflow: hidden;
  background: rgb(44, 44, 50);
}
.jmz-meta--page .jmz-meta-body {
  border-radius: 8px;
  overflow: hidden;
  padding: 12px;
}
.jmz-meta--dialog {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.jmz-meta-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  flex-shrink: 0;
}
.jmz-meta-head-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--jmz-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmz-meta-body {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}
:deep(.jmz-meta-body > .n-spin-container) {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
:deep(.jmz-meta-body > .n-spin-container > .n-spin-content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmt-meta-inner {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmt-meta-inner--split {
  display: grid;
  grid-template-columns: 318px minmax(0, 1fr);
  overflow: hidden;
}
.jmt-dialog-right {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #0e1015;
}
.jmt-dialog-right--page {
  display: contents;
}

/* --- 弹窗左栏（方案 A） --- */
.jmt-dialog-left {
  min-width: 0;
  min-height: 0;
  padding: 17px 17px 15px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #111319;
  border-right: 1px solid var(--jmz-border);
}
.jmt-dlg-eyebrow {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: var(--jmz-text-3);
}
.jmt-dlg-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--jmz-ok);
}
.jmt-dlg-eyebrow-label {
  flex-shrink: 0;
}
.jmt-dlg-state {
  margin-left: auto;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid var(--jmz-border);
  background: rgba(255, 255, 255, 0.03);
  color: var(--jmz-text-3);
  font-size: 10px;
  letter-spacing: 0;
  font-weight: 500;
}
.jmt-dlg-state--on {
  color: #7ee7bd;
  background: rgba(52, 211, 153, 0.08);
  border-color: rgba(52, 211, 153, 0.22);
}
.jmt-dialog-left :deep(.jmt-dlg-eyebrow .n-button) {
  height: 20px;
  font-size: 10px;
}
.jmt-dlg-hero {
  position: relative;
  margin-top: 12px;
  min-height: 150px;
  flex-shrink: 0;
  overflow: hidden;
  border: 1px solid #2d3544;
  border-radius: 9px;
  background: #171c25;
  isolation: isolate;
}
.jmt-dlg-hero-bg {
  position: absolute;
  inset: -18px;
  background-size: cover;
  background-position: center 24%;
  filter: blur(16px) saturate(0.82);
  opacity: 0.38;
  transform: scale(1.08);
}
.jmt-dlg-hero-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, rgba(8, 11, 16, 0.94) 0%, rgba(8, 11, 16, 0.66) 56%, rgba(8, 11, 16, 0.38) 100%);
}
.jmt-dlg-hero-inner {
  position: relative;
  z-index: 1;
  display: flex;
  gap: 12px;
  padding: 13px;
}
.jmt-dlg-cover-wrap {
  position: relative;
  width: 78px;
  height: 108px;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background:
    radial-gradient(circle at 64% 20%, rgba(255, 236, 215, 0.19), transparent 33%),
    linear-gradient(155deg, #465164 0 25%, #242b38 25% 54%, #596376 54% 75%, #202530 75%);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.3);
}
.jmt-dlg-cover {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}
.jmt-dlg-hero-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.jmt-dlg-hero-main h1 {
  margin: 0;
  font-size: 16.5px;
  line-height: 1.42;
  font-weight: 750;
  color: var(--jmz-text);
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-wrap: balance;
}
.jmt-dlg-fields {
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-top: 12px;
  min-height: 0;
  flex: 1;
  overflow: hidden;
}
.jmt-dlg-field {
  display: grid;
  grid-template-columns: 58px minmax(0, 1fr);
  gap: 4px;
  align-items: start;
  font-size: 12.5px;
  line-height: 1.7;
}
.jmt-dlg-label {
  justify-self: end;
  text-align: right;
  white-space: nowrap;
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmt-dlg-value {
  min-width: 0;
  color: var(--jmz-text-2);
  word-break: break-word;
}
.jmt-dlg-mono {
  color: var(--jmz-text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}
.jmt-dlg-link {
  color: #b6bfce;
  cursor: pointer;
  margin-right: 8px;
}
.jmt-dlg-link:hover {
  color: var(--jmz-accent-soft);
}
.jmt-dlg-more {
  color: var(--jmz-accent-soft);
  font-size: 10.5px;
  cursor: pointer;
}
.jmt-dlg-muted {
  color: var(--jmz-text-3);
}
.jmt-dlg-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.jmt-dlg-tag {
  font-size: 10.5px;
  line-height: 17px;
  padding: 0 6px;
  border-radius: 5px;
  color: var(--jmz-text-2);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--jmz-border);
  cursor: pointer;
  white-space: nowrap;
}
.jmt-dlg-tag:hover {
  border-color: var(--jmz-border-hi);
  color: var(--jmz-text);
}
.jmt-dlg-author-tag {
  font-size: 12.5px;
  line-height: 20px;
  padding: 0 7px;
}
.jmt-dlg-desc {
  padding-right: 2px;
  font-size: 12.5px;
  line-height: 1.8;
  color: #b6bfce;
}
.jmt-dlg-field--desc {
  display: flex;
  gap: 4px;
  align-items: stretch;
  flex: 0 1 auto;
  min-height: 0;
  overflow: hidden;
}
.jmt-dlg-field--desc .jmt-dlg-label {
  width: 58px;
  flex-shrink: 0;
  align-self: flex-start;
}
.jmt-dlg-desc-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
  max-height: 158px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #3d465a transparent;
}
.jmt-dlg-desc-wrap::-webkit-scrollbar {
  width: 5px;
}
.jmt-dlg-desc-wrap::-webkit-scrollbar-thumb {
  background: #3d465a;
  border-radius: 5px;
}
.jmt-dlg-desc-wrap::-webkit-scrollbar-thumb:hover {
  background: #4b566e;
}
.jmt-dlg-redeem {
  display: flex;
  align-items: center;
  margin-top: 7px;
  flex-shrink: 0;
}
.jmt-dlg-stats {
  margin-top: auto;
  padding-top: 10px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  flex-shrink: 0;
}
.jmt-dlg-stat {
  height: 52px;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid var(--jmz-border);
  background: var(--jmz-panel);
  overflow: hidden;
}
.jmt-dlg-stat b {
  display: block;
  font-size: 16px;
  line-height: 1.25;
  font-weight: 700;
  color: var(--jmz-text);
  font-variant-numeric: tabular-nums;
}
.jmt-dlg-stat span {
  display: block;
  margin-top: 1px;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--jmz-text-3);
}

/* --- 弹窗右侧头部 --- */
.jmt-dialog-rhead {
  height: 56px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 15px;
  border-bottom: 1px solid var(--jmz-border);
}
.jmt-dialog-seg {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  border: 1px solid var(--jmz-border);
  background: #0a0c11;
}
.jmt-dialog-seg button {
  height: 30px;
  padding: 0 14px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--jmz-text-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  transition: color 0.14s, background 0.14s;
}
.jmt-dialog-seg button:hover {
  color: var(--jmz-text-2);
}
.jmt-dialog-seg button.on {
  color: #dbe4ff;
  background: #1c2740;
  box-shadow: inset 0 0 0 1px rgba(79, 124, 255, 0.2);
}
.jmt-dialog-seg em {
  font-style: normal;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--jmz-text-3);
  background: rgba(255, 255, 255, 0.05);
  border-radius: 4px;
  padding: 1px 6px;
}
.jmt-dialog-seg button.on em {
  color: #c9d6ff;
  background: rgba(79, 124, 255, 0.2);
}
.jmt-dialog-hint {
  margin-left: auto;
  color: var(--jmz-text-3);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.jmt-meta-zip {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.jmt-ep-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
  background: var(--jmz-panel);
}

/* 章节表格（方案 A） */
.jmt-ep-table-wrap {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--jmz-border);
  border-radius: 8px;
  background: var(--jmz-panel);
}
.jmt-ep-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 12px;
}
.jmt-ep-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 8px 10px;
  text-align: left;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--jmz-text-3);
  background: var(--jmz-panel-2);
  border-bottom: 1px solid var(--jmz-border);
}
.jmt-ep-table tbody td {
  padding: 0 10px;
  height: 42px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
  vertical-align: middle;
  color: var(--jmz-text-2);
}
.jmt-ep-table tbody tr:nth-child(even) {
  background: rgba(255, 255, 255, 0.012);
}
.jmt-ep-table tbody tr:hover {
  background: rgba(79, 124, 255, 0.05);
}
.jmt-ep-col-chk {
  width: 40px;
}
.jmt-ep-col-no {
  width: 92px;
}
.jmt-ep-col-st {
  width: 230px;
}
.jmt-ep-col-act {
  width: 92px;
  text-align: right !important;
}
.jmt-ep-no {
  font-size: 11px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}
.jmt-ep-title-cell {
  font-size: 12.5px;
  color: var(--jmz-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmt-ep-act-cell {
  text-align: right;
}
.jmt-ep-muted {
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmt-ep-err {
  display: block;
  max-width: 210px;
  font-size: 11px;
  color: #f06060;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmt-ep-prog {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  min-width: 0;
}
.jmt-ep-prog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  font-size: 10px;
  color: #aeb7c8;
}
.jmt-ep-prog-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.jmt-ep-prog-pct {
  flex-shrink: 0;
  color: #dfe6f3;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.jmt-ep-prog .jmz-dl-track {
  width: 100%;
}
.jmt-ep-pct {
  font-size: 9.5px;
  color: var(--jmz-text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmt-ep-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 12px;
  border-top: 1px solid var(--jmz-border);
  font-size: 11px;
  color: var(--jmz-text-3);
  flex-shrink: 0;
}
.jmt-ep-foot b {
  color: var(--jmz-text);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.jmt-ep-foot-sp {
  flex: 1;
}

.jmt-meta-hero {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}

.jmt-meta-cover-wrap {
  position: relative;
  aspect-ratio: 3 / 4;
  overflow: hidden;
  background: var(--jmz-panel);
  flex-shrink: 0;
}
.jmz-meta--dialog .jmt-meta-cover-wrap {
  width: 30%;
  border-radius: 4px;
  border: 1px solid var(--jmz-border);
}
.jmz-meta--page .jmt-meta-cover-wrap {
  width: 20%;
  border-radius: 6px;
}
.jmt-cover-spinner {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.jmt-meta-cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.jmt-meta-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jmt-meta-tags {
  margin: 0;
  display: flex;
  gap: 6px;
  font-size: 15px;
}
.jmt-meta-author {
  margin: 0;
  font-size: 14px;
  color: #c4c4d6;
}
.jmt-meta-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--jmz-text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}
.jmt-meta-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--jmz-text-3);
}
.jmt-meta-redeem {
  display: flex;
  align-items: center;
  margin-top: 6px;
}
/* --- chips (tags) --- */
.jmt-meta-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.jmt-meta-chips .jmz-chip {
  font-size: 12px;
  padding: 5px 9px;
}

/* --- preview images --- */
.jmt-meta-previews {
  margin-bottom: 8px;
}
.jmt-prev-title {
  font-size: 13px;
  color: var(--jmz-text-3);
  margin-bottom: 6px;
}
.jmt-prev-grid {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 4px;
}
.jmt-prev-img {
  height: 120px;
  border-radius: 4px;
  border: 1px solid var(--jmz-border);
  flex-shrink: 0;
}

/* --- zip section --- */
.jmt-meta-zip {
  margin-top: 8px;
}
.jmt-ep-list-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  flex-shrink: 0;
}
.jmt-ep-list-header-left {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.jmt-ep-filter {
  flex: 1;
  min-width: 0;
}
.jmt-ep-list-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
.jmt-ep-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 14px;
  border-bottom: 1px solid var(--jmz-border);
  overflow: hidden;
}
.jmt-ep-row:last-child {
  border-bottom: none;
}
.jmt-ep-num {
  font-weight: 700;
  color: var(--jmz-text-2);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.jmt-ep-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c4c4d6;
}

/* --- dl progress --- */
.jmz-dl-track {
  width: 80px;
  height: 4px;
  border-radius: 999px;
  background: var(--jmz-border);
  overflow: hidden;
  position: relative;
}
.jmz-dl-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: #4f7cff;
  transition: width 0.22s ease;
}
.jmz-dl-track--busy::after {
  content: '';
  position: absolute;
  inset: 0;
  width: 40%;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, rgba(99, 102, 241, 0.45), transparent);
  animation: jmz-dl-busy 1.05s ease-in-out infinite;
}
@keyframes jmz-dl-busy {
  0% { transform: translateX(-30%); }
  100% { transform: translateX(260%); }
}
.jmz-dl-pct-text {
  font-size: 11px;
  color: var(--jmz-text-3);
  white-space: nowrap;
}

/* --- 弹窗右侧：章节 / 评论落版 --- */
.jmz-meta--dialog .jmt-dialog-right .jmt-meta-zip {
  margin-top: 0;
  min-height: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-list-header {
  height: 46px;
  margin-bottom: 0;
  padding: 0 15px;
  gap: 9px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-list-header-left,
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-list-header-right {
  gap: 9px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-list-header-right {
  gap: 10px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-filter {
  flex: 0 0 154px;
  width: 154px;
  max-width: 154px;
  height: 28px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-filter) {
  height: 28px;
  font-size: 11.5px;
  border-radius: 7px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-filter .n-input) {
  height: 28px;
  font-size: 11.5px;
  border-radius: 7px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-filter .n-input__border),
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-filter .n-input__state-border) {
  border-radius: 7px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-filter .n-input__input-el) {
  font-size: 11.5px;
  height: 100%;
  line-height: 26px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-checkbox),
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-checkbox) {
  align-items: center;
  font-size: 11px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-checkbox .n-checkbox-box-wrapper),
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-checkbox .n-checkbox-box-wrapper) {
  width: 14px;
  height: 14px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-checkbox .n-checkbox-box),
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-checkbox .n-checkbox-box) {
  width: 14px;
  height: 14px;
  border-radius: 3px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-checkbox__label) {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 0 0 6px;
  font-size: 11px;
  line-height: 18px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table thead .n-checkbox) {
  vertical-align: baseline;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-button) {
  height: 25px;
  padding: 0 10px;
  border-radius: 6px;
  font-size: 11px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-list-header .n-button .n-button__content) {
  font-size: 11px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table-wrap {
  border: 0;
  border-radius: 0;
  background: transparent;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table {
  font-size: 13.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table thead th {
  height: 31px;
  padding: 0;
  font-size: 11.5px;
  background: #11141a;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table thead th:first-child,
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table tbody td:first-child {
  padding-left: 15px;
  line-height: 14px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table thead th:last-child,
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table tbody td:last-child {
  padding-right: 15px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table tbody td {
  height: 39px;
  padding: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-chk {
  width: 37px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-no {
  width: 88px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-st {
  width: 168px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table thead th:nth-child(4),
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-table tbody td:nth-child(4) {
  padding-left: 8px;
  padding-right: 8px;
}
@media (max-width: 900px) {
  .jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-st {
    width: 150px;
  }
  .jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-no {
    width: 76px;
  }
  .jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-act {
    width: 64px;
  }
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-col-act {
  width: 72px;
  text-align: right;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-no {
  font-size: 13.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-title-cell {
  padding-right: 10px;
  font-size: 13.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-act-cell {
  text-align: right;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-button) {
  height: 23px;
  padding: 0 10px;
  border-radius: 5px;
  font-size: 10.5px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-button .n-button__content) {
  font-size: 10.5px;
  line-height: 1;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table tbody .n-checkbox) {
  position: relative;
  top: -0.5px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-table .n-tag) {
  position: relative;
  top: -1px;
  height: 20px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-foot {
  height: 43px;
  padding: 0 15px;
  gap: 10px;
  font-size: 10.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-foot-dot {
  color: var(--jmz-text-3);
}
.jmz-meta--dialog .jmt-dialog-right .jmt-ep-foot .jmt-ep-foot-sp {
  flex: 1;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-foot .n-button) {
  height: 25px;
  padding: 0 10px;
  border-radius: 6px;
  font-size: 11px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-ep-foot .n-button .n-button__content) {
  font-size: 11px;
}

/* 评论区 */
.jmz-meta--dialog .jmt-dialog-right .jmt-meta-comments {
  padding-top: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-form {
  padding: 11px 15px 12px;
  gap: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
  background: #101319;
}
.jmt-cmt-who {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  height: 24px;
  font-size: 10.5px;
}
.jmt-cmt-myavatar {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  background: linear-gradient(140deg, #4f7cff, #7d5bff);
}
.jmt-cmt-who b {
  font-size: 11.5px;
  font-weight: 650;
  color: var(--jmz-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.jmt-cmt-mylv {
  flex-shrink: 0;
  font-size: 9px;
  line-height: 16px;
  padding: 0 5px;
  border-radius: 4px;
  color: #a9bdff;
  background: rgba(79, 124, 255, 0.1);
  border: 1px solid rgba(79, 124, 255, 0.22);
}
.jmt-cmt-note {
  margin-left: auto;
  flex-shrink: 0;
  font-size: 9.5px;
  color: var(--jmz-text-3);
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-who b {
  font-size: 11.5px;
  color: var(--jmz-text);
  font-weight: 650;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-cmt-main-input .n-input__textarea-el) {
  font-size: 12.5px;
  line-height: 1.7;
  padding: 9px 11px 10px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-form-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-start;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-cmt-emoji-btn) {
  position: static;
  width: 24px;
  height: 24px;
  padding: 0;
  flex-shrink: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-count {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--jmz-text-3);
  font-variant-numeric: tabular-nums;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-cmt-send) {
  height: 32px;
  min-width: 68px;
  padding: 0 16px;
  border-radius: 8px;
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: 0.06em;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-list {
  border: 0;
  border-radius: 0;
  background: #0e1015;
  padding: 0;
  gap: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-card {
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.045);
  border-radius: 0;
  background: transparent;
  padding: 11px 15px;
  gap: 10px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-card:last-child {
  border-bottom: 0;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-avatar-img {
  width: 31px;
  height: 31px;
  border-color: rgba(255, 255, 255, 0.08);
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-top {
  min-width: 0;
  height: 19px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-user {
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 220px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-level {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 400;
  color: #9db4ff;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-time {
  font-size: 11.5px;
}
.jmz-meta--dialog .jmt-dialog-right :deep(.jmt-cmt-top .n-tag) {
  height: 15px;
  padding: 0 4px;
  font-size: 8.5px;
  background: rgba(245, 185, 66, 0.09);
  border-color: rgba(245, 185, 66, 0.28);
  color: #f7cf8b;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-content {
  font-size: 13px;
  line-height: 1.7;
  color: #c6ccd8;
  margin: 4px 0 5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-actions {
  gap: 12px;
  margin-top: 0;
  font-size: 11.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-reply-toggle {
  color: #a9bdff;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-foot {
  height: 42px;
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 7px;
  padding: 0 15px;
  border-top: 1px solid var(--jmz-border);
  font-size: 11.5px;
  color: var(--jmz-text-3);
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-sortbar {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 10px;
  padding: 2px;
  border: 1px solid var(--jmz-border);
  border-radius: 5px;
  background: #0d1016;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-sortbar button {
  height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--jmz-text-3);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-sortbar button.on {
  background: rgba(79, 124, 255, 0.14);
  color: #cbd8ff;
}.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-pages {
  margin: 0;
  justify-self: center;
  display: flex;
  align-items: center;
  gap: 5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-pages button {
  min-width: 26px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--jmz-border);
  border-radius: 5px;
  background: transparent;
  color: var(--jmz-text-2);
  font: inherit;
  font-size: 11.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-pages button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-pages button.on {
  color: #d3ddff;
  border-color: rgba(79, 124, 255, 0.42);
  background: rgba(79, 124, 255, 0.15);
  font-weight: 600;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-page-gap {
  min-width: 12px;
  text-align: center;
  color: var(--jmz-text-3);
  font-size: 11.5px;
}
.jmz-meta--dialog .jmt-dialog-right .jmt-cmt-foot-per {
  justify-self: end;
  white-space: nowrap;
}

/* --- tabs --- */
.jmt-meta-tabs {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--jmz-border);
  flex-shrink: 0;
}
.jmt-meta-tab {
  padding: 6px 16px;
  font-size: 13px;
  cursor: pointer;
  color: var(--jmz-text-3);
  border-bottom: 2px solid transparent;
  transition: color 0.15s, border-color 0.15s;
  user-select: none;
}
.jmt-meta-tab:hover {
  color: #c4c4d6;
}
.jmt-meta-tab--active {
  color: var(--jmz-text);
  border-bottom-color: #4f7cff;
}

/* --- 简介（多来源 tab） --- */
.jmt-meta-desc {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 15px 14px;
  overflow: hidden;
}

/* --- comments --- */
.jmt-meta-comments {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-top: 8px;
}
.jmt-cmt-header {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin: 8px 0;
}
.jmt-cmt-pages {
  display: flex;
  gap: 4px;
}
.jmt-cmt-list {
  flex: 1;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--jmz-border);
  border-radius: 6px;
  background: var(--jmz-panel);
  padding: 8px;
}
.jmt-cmt-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.jmt-cmt-loading {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(10, 12, 17, 0.45);
}
.jmt-cmt-card {
  display: flex;
  gap: 8px;
  padding: 8px;
  background: var(--jmz-panel);
  border-radius: 6px;
  border: 1px solid var(--jmz-border);
}
.jmt-cmt-avatar-img {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid var(--jmz-border);
}
.jmt-cmt-level {
  font-size: 10px;
  color: #7d9bff;
  font-weight: 600;
}
.jmt-cmt-body {
  flex: 1;
  min-width: 0;
}
.jmt-cmt-top {
  display: flex;
  align-items: center;
  gap: 6px;
}
.jmt-cmt-user {
  font-size: 13px;
  font-weight: 700;
  color: var(--jmz-text);
}
.jmt-cmt-time {
  margin-left: auto;
  font-size: 11px;
  color: var(--jmz-text-3);
}
.jmt-cmt-content {
  font-size: 13px;
  line-height: 1.5;
  color: #c4c4d6;
  word-break: break-word;
}
.jmt-cmt-content :deep(p),
.jmt-cmt-content :deep(div) {
  margin: 0;
}
.jmt-cmt-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--jmz-text-3);
}
.jmt-cmt-likes {
  display: flex;
  align-items: center;
  gap: 3px;
}
.jmt-cmt-reply-toggle {
  cursor: pointer;
  color: #4f7cff;
}
.jmt-cmt-reply-toggle:hover {
  text-decoration: underline;
}
.jmt-cmt-replies {
  margin-top: 6px;
  padding-left: 8px;
  border-left: 2px solid var(--jmz-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jmt-cmt-reply {
  display: flex;
  gap: 6px;
  align-items: flex-start;
}
.jmt-cmt-reply-avatar {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid var(--jmz-border);
}
.jmt-cmt-reply-body {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  line-height: 1.4;
}
.jmt-cmt-reply-user {
  font-weight: 600;
  color: var(--jmz-text-2);
  margin-right: 4px;
}
.jmt-cmt-reply-text {
  color: #c4c4d6;
}
.jmt-cmt-reply-text :deep(p),
.jmt-cmt-reply-text :deep(div) {
  margin: 0;
  display: inline;
}
.jmt-cmt-reply-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 1px;
}
.jmt-cmt-reply-time {
  font-size: 10px;
  color: var(--jmz-text-3);
}
.jmt-cmt-action-btn {
  cursor: pointer;
  color: var(--jmz-text-3);
  user-select: none;
}
.jmt-cmt-action-btn:hover {
  color: #4f7cff;
}
.jmt-cmt-reply-box {
  margin-top: 6px;
  padding: 6px;
  background: #25252b;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.jmt-cmt-reply-indicator {
  font-size: 12px;
  color: var(--jmz-text-2);
  font-weight: 600;
}
.jmt-cmt-reply-input-wrap {
  position: relative;
}
.jmt-cmt-reply-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.jmt-cmt-form {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
}
.jmt-cmt-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.jmt-cmt-input-wrap {
  position: relative;
}
.jmt-cmt-emoji-btn {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 1;
}
.jmt-cmt-emoji-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 2px;
  max-height: 200px;
  overflow-y: auto;
  width: 260px;
  padding: 6px;
}
.jmt-cmt-emoji-item {
  cursor: pointer;
  width: 28px;
  height: 28px;
  text-align: center;
  padding: 2px;
  border-radius: 4px;
  object-fit: contain;
}
.jmt-cmt-emoji-item:hover {
  background: var(--jmz-border);
}

/* --- 手动补录简介 --- */
.jmt-manual {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.jmt-manual-hint {
  font-size: 11px;
  line-height: 1.7;
  color: var(--jmz-text-3);
}
.jmt-manual-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
