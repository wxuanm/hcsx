// 启动：打开数据库、绑定录入页、注册 Service Worker（04 §4.2，迭代 1 范围）。
import { DB_NAME, openDb } from './store/db.js';
import { createRecordsRepo } from './store/records.js';
import { bindEntryForm } from './ui/entry.js';
import { renderRecords } from './ui/records-list.js';

async function start() {
  const db = await openDb(indexedDB, DB_NAME);
  const records = createRecordsRepo(db);

  const list = document.getElementById('records');
  const empty = document.getElementById('empty');
  const refresh = async () => {
    const all = await records.listAll();
    renderRecords(list, all);
    empty.hidden = all.length > 0;
  };

  bindEntryForm({
    form: document.getElementById('entry-form'),
    records,
    onSaved: refresh,
  });
  await refresh();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {
      // 注册失败只影响离线能力，不影响在线录入
    });
  }
}

start();
