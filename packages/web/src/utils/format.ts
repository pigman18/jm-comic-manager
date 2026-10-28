/** 字节数格式化（B/KB/MB/GB/TB） */
export function formatSize(bytes?: number): string {
  const n = Number(bytes) || 0
  if (n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1)
  const v = n / Math.pow(1024, i)
  return parseFloat(v.toFixed(i === 0 ? 0 : 1)) + ' ' + units[i]
}

/** 时间戳（毫秒）→ YYYY-MM-DD HH:mm */
export function formatDateTime(ts?: number): string {
  if (!ts) return '-'
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
