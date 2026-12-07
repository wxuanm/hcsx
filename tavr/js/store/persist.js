// 持久存储（FR-PWA-03）：启动时申请 navigator.storage.persist()，结果供设置页显示。
// 不可用（旧浏览器、无 storage API）时返回 'unsupported'，不抛错。

/** @returns {Promise<'granted'|'denied'|'unsupported'>} */
export async function requestPersistence(storage = globalThis.navigator?.storage) {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  try {
    const already = typeof storage.persisted === 'function' ? await storage.persisted() : false;
    if (already) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** 设置页显示用的文案（05 §7、FR-SET-05） */
export function persistenceLabel(state) {
  switch (state) {
    case 'granted':
      return '存储已持久化 ✓（浏览器不会自动清理本应用数据）';
    case 'denied':
      return '未持久化 ⚠：安装到桌面后通常会授予；请定期导出备份。';
    default:
      return '当前浏览器不支持持久化设置 ⚠：请定期导出备份。';
  }
}
