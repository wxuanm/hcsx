// 日期与时段（纯函数，不读取当前时间；03 §7、04 §3）
// 时区：设备本地时区（NFR-09）。

const pad = (n, w = 2) => String(n).padStart(w, '0');

/** FR-ENTRY-03：04:00–11:59 早；12:00–17:59 午；18:00–次日 03:59 晚 */
export function periodOf(date) {
  const h = date.getHours();
  if (h >= 4 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'noon';
  return 'evening';
}

/** 本地日期键 `YYYY-MM-DD`，输入为 ISO 8601 字符串 */
export function localDateKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 带本地时区偏移的 ISO 8601 字符串，如 `2026-12-07T08:15:00+08:00` */
export function toLocalIso(date) {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** 本地时间显示 `YYYY-MM-DD HH:mm` */
export function formatLocalDateTime(iso) {
  const d = new Date(iso);
  return `${localDateKey(iso)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
