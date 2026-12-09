// 日期与时段（纯函数，不读取当前时间；03 §7、04 §3）
// 时区：设备本地时区（NFR-09）。所有"现在"都通过参数注入。

const pad = (n, w = 2) => String(n).padStart(w, '0');
const DAY_MS = 86_400_000;

/** FR-ENTRY-03：04:00–11:59 早；12:00–17:59 午；18:00–次日 03:59 晚 */
export function periodOf(date) {
  const h = date.getHours();
  if (h >= 4 && h < 12) return 'morning';
  if (h >= 12 && h < 18) return 'noon';
  return 'evening';
}

/** 本地日期键 `YYYY-MM-DD`，输入为 ISO 8601 字符串或 Date */
export function localDateKey(input) {
  const d = input instanceof Date ? input : new Date(input);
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

/** FR-ENTRY-02：datetime-local 输入框的值 `YYYY-MM-DDTHH:mm`（本地时间，不含秒） */
export function toInputValue(date) {
  return `${localDateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 本地时间显示 `YYYY-MM-DD HH:mm` */
export function formatLocalDateTime(iso) {
  const d = new Date(iso);
  return `${localDateKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 按自然日加减，dateKey 为 `YYYY-MM-DD`，返回同格式字符串（不受时区影响，按 UTC 日历运算） */
export function shiftDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + days * DAY_MS;
  const x = new Date(t);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
}

/** 两个 ISO 时间的本地自然日差（b 的日期 − a 的日期） */
export function calendarDaysBetween(aIso, bIso) {
  const [ya, ma, da] = localDateKey(aIso).split('-').map(Number);
  const [yb, mb, db] = localDateKey(bIso).split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / DAY_MS);
}

/** 术后天数：手术当天为第 0 天；未设置返回 null（03 §7） */
export function postOpDay(surgeryDateKey, todayKey) {
  if (!surgeryDateKey) return null;
  return calendarDaysBetween(`${surgeryDateKey}T12:00:00`, `${todayKey}T12:00:00`);
}

/** 年龄；未设置返回 null（03 §7） */
export function ageOf(birthYear, currentYear) {
  if (!birthYear) return null;
  return currentYear - birthYear;
}
