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
