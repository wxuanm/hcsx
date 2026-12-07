// hash 路由（05 §2）：#/entry（默认）、#/records。其余路由在后续迭代加入。
const ROUTES = ['entry', 'records'];

/** 解析当前 hash → 路由名；未知路由回落到 entry */
export function currentRoute(hash) {
  const m = /^#\/([a-z]+)/.exec(hash ?? '');
  return m && ROUTES.includes(m[1]) ? m[1] : 'entry';
}

/** 显示对应页面，并标记底部导航的当前项 */
export function showRoute(route, doc = document) {
  for (const name of ROUTES) {
    const page = doc.getElementById(`page-${name}`);
    if (page) page.hidden = name !== route;
  }
  for (const a of doc.querySelectorAll('.bottom-nav a[data-route]')) {
    if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
