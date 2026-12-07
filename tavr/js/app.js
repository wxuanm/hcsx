// 启动：打开数据库、申请持久存储、绑定各页面、路由、注册 Service Worker（04 §4.2）。
import { DB_NAME, openDb } from './store/db.js';
import { createRecordsRepo } from './store/records.js';
import { createMetaRepo } from './store/meta.js';
import { requestPersistence } from './store/persist.js';
import { bindEntry } from './ui/entry.js';
import { renderRecords } from './ui/records-list.js';
import { bindEdit } from './ui/edit.js';
import { bindSettings } from './ui/settings.js';
import { parseRoute, showRoute } from './router.js';
import { todayPeriods } from './core/status.js';
import { VERSION } from '../version.js';

async function start() {
  const db = await openDb(indexedDB, DB_NAME);
  const store = createRecordsRepo(db);
  const meta = createMetaRepo(db);

  // 记录写入后标记"上次备份后有变化"（03 §4）。UI 只通过 records 接口写入，不直接碰 meta。
  const records = {
    listAll: () => store.listAll(),
    get: (id) => store.get(id),
    put: async (r) => {
      await store.put(r);
      await meta.markChanged();
    },
    delete: async (id) => {
      await store.delete(id);
      await meta.markChanged();
    },
  };

  const listEl = document.getElementById('records');
  const emptyEl = document.getElementById('empty');
  const todayEl = document.getElementById('today-status');

  const refreshAll = async () => {
    const all = await records.listAll();
    renderRecords(listEl, all, {
      onEdit: (id) => (location.hash = `#/records/${encodeURIComponent(id)}/edit`),
      onDelete: async (id) => {
        await records.delete(id);
        await refreshAll();
      },
    });
    emptyEl.hidden = all.length > 0;
    // FR-ALERT-07：今天早 / 午 / 晚是否已录入（文本只用 textContent）
    const p = todayPeriods(all, new Date());
    const mark = (on) => (on ? '✓' : '○');
    todayEl.textContent = `今天：早 ${mark(p.morning)}　午 ${mark(p.noon)}　晚 ${mark(p.evening)}`;
  };

  bindEntry({
    form: document.getElementById('entry-form'),
    records,
    onSaved: refreshAll,
  });

  const edit = bindEdit({
    form: document.getElementById('edit-form'),
    records,
    onDone: () => {
      location.hash = '#/records';
    },
  });

  const settings = bindSettings({
    form: document.getElementById('backup-form'),
    records,
    meta,
    persistState: () => requestPersistence(),
    appVersion: VERSION,
  });

  await refreshAll();

  const route = async () => {
    const { route: name, id } = parseRoute(location.hash);
    showRoute(name);
    if (name === 'edit' && id) await edit.open(id);
    if (name === 'records') await refreshAll();
    if (name === 'settings') await settings.refresh();
  };
  window.addEventListener('hashchange', route);
  if (!location.hash) location.hash = '#/entry';
  await route();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // 注册失败只影响离线能力，不影响在线录入
    });
  }
}

start();
