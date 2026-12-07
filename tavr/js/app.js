// 启动：打开数据库、绑定录入页与记录页、路由、注册 Service Worker（04 §4.2）。
import { DB_NAME, openDb } from './store/db.js';
import { createRecordsRepo } from './store/records.js';
import { bindEntry } from './ui/entry.js';
import { renderRecords } from './ui/records-list.js';
import { currentRoute, showRoute } from './router.js';
import { todayPeriods } from './core/status.js';

async function start() {
  const db = await openDb(indexedDB, DB_NAME);
  const records = createRecordsRepo(db);

  const list = document.getElementById('records');
  const empty = document.getElementById('empty');
  const todayEl = document.getElementById('today-status');

  // FR-ALERT-07：今天早 / 午 / 晚是否已录入（文本只用 textContent）
  const refreshToday = (all) => {
    const p = todayPeriods(all, new Date());
    const mark = (on) => (on ? '✓' : '○');
    todayEl.textContent = `今天：早 ${mark(p.morning)}　午 ${mark(p.noon)}　晚 ${mark(p.evening)}`;
  };

  const refreshAll = async () => {
    const all = await records.listAll();
    renderRecords(list, all);
    empty.hidden = all.length > 0;
    refreshToday(all);
  };

  bindEntry({
    form: document.getElementById('entry-form'),
    records,
    onSaved: refreshAll,
  });
  await refreshAll();

  const route = () => showRoute(currentRoute(location.hash));
  window.addEventListener('hashchange', () => {
    route();
    refreshAll();
  });
  if (!location.hash) location.hash = '#/entry';
  route();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // 注册失败只影响离线能力，不影响在线录入
    });
  }
}

start();
