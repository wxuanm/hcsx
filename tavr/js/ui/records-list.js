// 最近记录列表（FR-RECORD-01 子集：迭代 1 只显示最近 10 条）。
// 用户文本只通过 textContent 输出（SEC-05）。
import { formatLocalDateTime } from '../core/dates.js';

const PERIOD_LABEL = { morning: '早', noon: '午', evening: '晚' };

/** @param {HTMLElement} list  @param {object[]} records 已按时间升序 */
export function renderRecords(list, records) {
  const newestFirst = records.slice(-10).reverse();
  list.replaceChildren(
    ...newestFirst.map((r) => {
      const li = document.createElement('li');
      li.className = 'record';
      const when = document.createElement('span');
      when.className = 'record-when';
      when.textContent = `${formatLocalDateTime(r.measuredAt)}（${PERIOD_LABEL[r.period] ?? ''}）`;
      const value = document.createElement('span');
      value.className = 'record-value';
      value.textContent = r.sys === null ? '' : `收缩压 ${r.sys} mmHg`;
      li.append(when, value);
      return li;
    }),
  );
}
