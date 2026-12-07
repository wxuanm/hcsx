// 结果卡（05 §3.1）。级别同时用文字表示，不只靠颜色（NFR-03）。文本一律 textContent（SEC-05）。
const LEVEL_TEXT = { urgent: '紧急', contact: '建议联系医生', notice: '留意' };

/**
 * @param {{ card: HTMLElement, title: HTMLElement, list: HTMLElement, alerts: object[], values: string[] }} p
 */
export function renderResult({ card, title, list, alerts, values }) {
  card.dataset.level = alerts.length === 0 ? 'ok' : alerts[0].level;
  if (alerts.length === 0) {
    title.textContent = '✓ 已保存。各项未超出提示范围';
  } else {
    title.textContent = `已保存。有 ${alerts.length} 条提示`;
  }

  const items = alerts.length === 0 ? values : [];
  const rows = alerts.map((a) => {
    const li = document.createElement('li');
    li.className = `result-item level-${a.level}`;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = LEVEL_TEXT[a.level];
    const msg = document.createElement('span');
    msg.textContent = a.message;
    li.append(badge, msg);
    return li;
  });
  const valueRows = items.map((text) => {
    const li = document.createElement('li');
    li.className = 'result-item level-ok';
    li.textContent = text;
    return li;
  });
  list.replaceChildren(...rows, ...valueRows);
}
