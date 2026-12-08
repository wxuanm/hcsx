// hash 路由（05 §2）：#/entry（默认）、#/records、#/records/<id>/edit、#/settings。
// 其余路由（#/trend、#/report）在后续迭代加入。
const PAGES = ['entry', 'trend', 'records', 'edit', 'report', 'settings'];

/** 解析 hash → { route, id }；未知路由回落到 entry */
export function parseRoute(hash) {
  const edit = /^#\/records\/([^/]+)\/edit$/.exec(hash ?? '');
  if (edit) return { route: 'edit', id: decodeURIComponent(edit[1]) };
  const m = /^#\/([a-z]+)/.exec(hash ?? '');
  if (m && PAGES.includes(m[1])) return { route: m[1], id: null };
  return { route: 'entry', id: null };
}

/** 兼容旧接口：只返回路由名 */
export function currentRoute(hash) {
  return parseRoute(hash).route;
}

/** 显示对应页面；底部导航高亮 records/settings/entry（编辑页高亮记录） */
export function showRoute(route, doc = document) {
  for (const name of PAGES) {
    const page = doc.getElementById(`page-${name}`);
    if (page) page.hidden = name !== route;
  }
  const navRoute = route === 'edit' ? 'records' : route;
  for (const a of doc.querySelectorAll('.bottom-nav a[data-route]')) {
    if (a.dataset.route === navRoute) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
