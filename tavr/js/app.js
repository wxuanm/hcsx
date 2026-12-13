// 启动：打开数据库、加载设置、绑定各页面与横幅、路由、注册 Service Worker（04 §4.2）。
import { DB_NAME, openDb } from './store/db.js';
import { createRecordsRepo } from './store/records.js';
import { createMetaRepo } from './store/meta.js';
import { createSettingsRepo } from './store/settings.js';
import { requestPersistence } from './store/persist.js';
import { bindEntry } from './ui/entry.js';
import { renderRecords } from './ui/records-list.js';
import { bindEdit } from './ui/edit.js';
import { bindSettings } from './ui/settings.js';
import { bindSettingsPage, applyFontScale } from './ui/settings-page.js';
import { bindBanners } from './ui/banners.js';
import { bindTrend } from './ui/trend.js';
import { bindReport } from './ui/report.js';
import { bindImportPage } from './ui/import-page.js';
import { applyImport, resetAll } from './store/import.js';
import { parseRoute, showRoute } from './router.js';
import { thresholdsOnly, normalizeSettings } from './core/settings.js';
import { VERSION } from '../version.js';
import { bindOnboarding } from './ui/onboarding.js';

async function start() {
  // 模块已执行的标记（供 E2E 判断事件派发是否落在"模块执行之前"的竞争窗口内；无业务作用）
  window.__appModuleStarted = true;
  const db = await openDb(indexedDB, DB_NAME);
  const store = createRecordsRepo(db);
  const meta = createMetaRepo(db);
  const settingsRepo = createSettingsRepo(db);

  // 记录写入后标记"上次备份后有变化"（03 §4）。UI 只通过 records 接口写入，不直接碰 meta。
  const records = {
    listAll: () => store.listAll(),
    get: (id) => store.get(id),
    count: async () => (await store.listAll()).length,
    put: async (r) => {
      await store.put(r);
      await meta.markChanged();
    },
    delete: async (id) => {
      await store.delete(id);
      await meta.markChanged();
    },
  };

  // 阈值缓存：录入与编辑必须使用已保存的设置，而不是默认值（FR-ALERT-05）
  let settingsCache = await settingsRepo.load();
  applyFontScale(settingsCache.ui.fontScale);
  const thresholds = () => thresholdsOnly(settingsCache);
  const onSettingsChange = (s) => {
    settingsCache = normalizeSettings(s);
  };

  const listEl = document.getElementById('records');
  const emptyEl = document.getElementById('empty');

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
    // FR-ALERT-07：各时段记录情况显示在录入页"记为"选择框的选项中（05 §3）
    entry.refreshPeriods(all);
    if (banners) banners.refresh();
    if (onboarding) await onboarding.refresh();
  };

  // 首次使用引导与"术后第 N 天"（迭代 7，05 §9）
  const onboarding = bindOnboarding({
    meta,
    surgeryDate: async () => settingsCache.patient.surgeryDate ?? null,
    goSettings: () => {
      location.hash = '#/settings';
    },
  });

  const entry = bindEntry({
    form: document.getElementById('entry-form'),
    records,
    thresholds,
    onSaved: refreshAll,
  });

  const edit = bindEdit({
    form: document.getElementById('edit-form'),
    records,
    thresholds,
    onDone: () => {
      location.hash = '#/records';
    },
    onLeave: (target) => {
      location.hash = target;
    },
  });

  // 设置页：患者信息、用药、阈值、显示、版本/存储（迭代 4）
  const settingsPage = bindSettingsPage({
    root: document.getElementById('page-settings'),
    settings: settingsRepo,
    onChange: onSettingsChange,
    appVersion: VERSION,
    recordCount: () => records.count(),
    lastBackupAt: () => meta.get('lastBackupAt'),
  });

  // 导入与清除（迭代 5）：写库经 store/import.js 的单事务函数完成
  bindImportPage({
    listRecords: () => records.listAll(),
    loadSettings: () => settingsRepo.load(),
    applyImport: async ({ mode, records: recs, settings: sets }) => {
      await applyImport({ db, mode, records: recs, settings: sets });
      settingsCache = normalizeSettings(sets);
      applyFontScale(settingsCache.ui.fontScale);
    },
    resetAll: async () => {
      await resetAll({ db });
      settingsCache = normalizeSettings(await settingsRepo.load());
      applyFontScale(settingsCache.ui.fontScale);
    },
    afterChange: async () => {
      await refreshAll();
      await settingsPage.render();
    },
  });

  // 备份导出（迭代 3）：表单位于设置页内，逻辑保持不变
  const backup = bindSettings({
    form: document.getElementById('backup-form'),
    records,
    meta,
    loadSettings: () => settingsRepo.load(),
    persistState: () => requestPersistence(),
    appVersion: VERSION,
    onExported: () => settingsPage.render(),
  });

  // 进入设置页时需展开的卡片（横幅 [去备份] → 数据与备份，05 §7）
  let settingsFocus = null;
  let banners = null;
  banners = bindBanners({
    root: document.getElementById('banner'),
    records,
    meta,
    goto: () => {
      settingsFocus = 'backup';
      location.hash = '#/settings';
    },
  });

  // 趋势与汇总（迭代 6）：数值由 core 计算，页面只渲染
  const trend = bindTrend({
    root: document.getElementById('page-trend'),
    listRecords: () => records.listAll(),
    thresholds,
    surgeryDate: async () => settingsCache.patient.surgeryDate ?? null,
  });
  const report = bindReport({
    root: document.getElementById('page-report'),
    listRecords: () => records.listAll(),
    loadSettings: () => settingsRepo.load(),
    thresholds,
  });

  await refreshAll();

  let lastRoute = null;
  let lastEditHash = null;
  const route = async () => {
    const { route: name, id } = parseRoute(location.hash);
    // 离开编辑页且有未保存修改：先回到编辑页地址并确认（05 §5）。replaceState 不触发 hashchange，不会递归。
    if (lastRoute === 'edit' && name !== 'edit' && lastEditHash !== null && edit.isDirty()) {
      const target = location.hash;
      history.replaceState(null, '', lastEditHash);
      edit.interceptLeave(target);
      return;
    }
    if (name === 'edit') lastEditHash = location.hash;
    // 从别的页面进入设置页时，卡片恢复为默认展开状态（05 §7）
    if (name === 'settings' && lastRoute !== 'settings') settingsPage.reset();
    lastRoute = name;
    // 设置页：先把卡片的展开状态设定好，再显示页面，避免用户看到"收起→展开"的中间态（05 §7）
    if (name === 'settings') {
      await settingsPage.render({ focus: settingsFocus });
      settingsFocus = null;
      showRoute(name);
      await backup.refresh();
      return;
    }
    showRoute(name);
    if (name === 'edit' && id) await edit.open(id);
    // 录入页每次进入时刷新：术后天数与首次引导依赖设置，可能在别处被修改（05 §9）
    if (name === 'entry' || name === 'records') await refreshAll();
    if (name === 'trend') await trend.render();
    if (name === 'report') await report.render();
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
