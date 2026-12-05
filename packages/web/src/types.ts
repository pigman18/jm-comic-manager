export interface Comic {
  id: number
  name: string
  author?: string[]
  cover?: string
  images?: string[]
  tags?: string[]
  kind?: string
  displayKindLabel?: string
  total_views?: string
  likes?: string
  addtime?: string
  description?: string
  canRead?: boolean
  inStore?: boolean
  series?: ComicSeries[]
  price?: number
  purchased?: string
  /** 多来源简介（详情页 tab） */
  descriptions?: ComicDescription[]
}

/** 一条作品简介 = 一个来源的一次抓取结果 */
export interface ComicDescription {
  source: string
  source_name?: string
  code?: string
  url?: string
  content: string
  lang?: string
  quality?: string
  fetched_at?: number
  checked_at?: number
  checked_status?: string
  checked_message?: string
}

/** 单本刮削的一次按源运行记录 */
export interface ComicScrapeLog {
  id: number
  comic_id: number
  source: string
  source_name?: string
  status: 'success' | 'empty' | 'error' | 'skipped' | string
  message?: string
  code?: string
  url?: string
  detail?: string
  started_at?: number
  finished_at?: number
}

export interface ComicSeries {
  id: string
  name: string
  sort: string
}

export interface ComicEpisode {
  number: number
  title?: string
}

export interface ZipStatus {
  exists?: boolean
  download?: DownloadStatus
}

export interface DownloadStatus {
  status?: 'waiting' | 'start' | 'running' | 'done' | 'error'
  step?: string
  stepState?: string
  complete?: number
  total?: number
  error?: string
}

export interface TaskItem {
  id: number
  number: number
  name?: string
  url?: string
  status: string
  progress: number
  speed: number
  downloadedSize: number
  totalSize: number
  labels?: string[]
  dir?: string
  error?: string
  step?: string | null
  stepState?: string | null
  stepStatus?: { label: string; icon: string; color: string } | null
  coverBase64?: string
  displayTitle?: string
  episodeNumber?: number
  addedDate: number
  completedDate?: number
  /** 自动重试：当前第几次 / 最多几次 */
  retryCount?: number
  retryMax?: number
}

/** 下载状态定义（由后端 WebSocket init 下发） */
export interface StatusDef {
  status: string
  label: string
  icon: string
  color: string
}

/** 自动化任务运行规则 */
export interface AutomationSettings {
  enabled: boolean
  sortBy: 'id' | 'addtime' | 'create_time' | 'random' | string
  direction: 'asc' | 'desc' | string
  batchSize: number
  cooldownMinutes: number
  intervalSeconds: number
  idleCheckSeconds: number
}

/** 自动化任务当前本的逐源状态 */
export interface AutomationSourceState {
  id: string
  label: string
  state: 'wait' | 'running' | 'done' | 'error' | string
  code?: string
  message?: string
  checked?: boolean
  checked_status?: string
  codeValue?: string
  duration?: number
}

/** 自动化任务当前本 */
export interface AutomationCurrent {
  comic: { id: number; name: string; cover?: string; addtime?: string; create_time?: number; update_time?: number }
  startedAt: number
  ordinal: number
  index: number
  total: number
  done: number
  percent: number
  sources: AutomationSourceState[]
  skipped: number
}

/** 自动化任务统计 */
export interface AutomationCounts {
  total: number
  complete: number
  pending: number
  todayComplete: number
  cooling: number
  nextCooldownAt?: number | null
}

/** 自动化任务运行记录 */
export interface AutomationRun {
  id: number
  comicId: number
  name: string
  startedAt: number
  finishedAt: number
  duration: number
  outcome: 'complete' | 'partial' | 'error' | string
  total: number
  found: number
  empty: number
  error: number
  sources: { id: string; label: string; status: string; code?: string; message?: string }[]
}

/** 自动化任务快照（REST 与 WS 同结构） */
export interface AutomationSnapshot {
  settings: AutomationSettings
  status: 'running' | 'idle' | 'cooling' | 'paused' | 'blocked' | string
  current: AutomationCurrent | null
  counts: AutomationCounts
  sources: { total: number; enabled: number; list: { id: string; label: string; enabled: boolean }[] }
  queue: { id: number; name: string; cover?: string; addtime?: string; create_time?: number; update_time?: number }[]
  recentRuns: AutomationRun[]
  avgDuration: number
  nextCheckAt: number
  lastError: string
  updatedAt: number
}

/** 作品入库块类型 */
export type IngestBlockType = 'search' | 'latest' | 'serial' | 'week' | 'category'

/** 作品入库块配置 */
export interface IngestBlockParams {
  keyword?: string
  sort?: string
  day?: number
  category?: string
  sub?: string
  time?: string
}

/** 作品入库块（快照里的展示态） */
export interface IngestBlock {
  id: number
  type: IngestBlockType | string
  label: string
  params: IngestBlockParams
  enabled: boolean
  pageLimit: number
  enrich: boolean
  cursor: string
  cursorPage: number
  watermarkAt: number
  totalFound: number
  totalInserted: number
  lastRunAt: number
  lastError: string
}

/** 作品入库当前运行中的块 */
export interface IngestCurrent {
  blockId: number
  type: string
  label: string
  page: number
  totalPages: number
  scanned: number
  inserted: number
  skipped: number
  startedAt: number
}

/** 作品入库运行记录 */
export interface IngestRun {
  id: number
  blockId: number
  blockType: string
  startedAt: number
  finishedAt: number
  pages: number
  scanned: number
  inserted: number
  skipped: number
  failed: number
  outcome: string
  message: string
  cursorAfter: string
}

/** 作品入库设置 */
export interface IngestSettings {
  enabled: boolean
  intervalSeconds: number
  idleCheckSeconds: number
}

/** 作品入库快照（REST 与 WS 同结构） */
export interface IngestSnapshot {
  settings: IngestSettings
  status: string
  current: IngestCurrent | null
  blocks: IngestBlock[]
  counts: { blocks: number; enabledBlocks: number; totalInserted: number }
  runs?: IngestRun[]
  nextCheckAt: number
  lastError: string
  updatedAt: number
}

export interface AutomationState {
  snapshot: AutomationSnapshot | null
}

