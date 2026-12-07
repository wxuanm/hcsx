// 加密备份（03 §5、06 SEC-06/07）。纯函数，仅依赖 crypto.subtle（Web Crypto，浏览器与 Node 均提供）。
// 参数：PBKDF2-SHA256 600000 次、16 字节随机盐、AES-GCM-256、12 字节随机 IV，每次导出重新生成。

export const KDF_ITERATIONS = 600000;
export const ERR_BAD = '密码错误或文件已损坏。';
export const ERR_FORMAT = '不是有效的备份文件。';
export const ERR_VERSION = '请先更新应用后再导入此备份。';
export const CURRENT_SCHEMA_VERSION = 1;
const MIN_PASSWORD = 6;

const subtle = () => globalThis.crypto.subtle;
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

const toB64 = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function deriveKey(password, salt, usage) {
  const material = await subtle().importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: KDF_ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** 将内层数据加密为 .tavrbak 外层对象（03 §5.1）。内层不得直接包含在外层明文中。 */
export async function encryptBackup(payload, password, now = new Date()) {
  const salt = rand(16);
  const iv = rand(12);
  const key = await deriveKey(password, salt, 'encrypt');
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const cipher = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, plain));
  return {
    format: 'tavr-backup',
    formatVersion: 1,
    createdAt: isoWithOffset(now),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    data: toB64(cipher),
  };
}

/**
 * 解密外层对象，返回内层 payload。
 * 解密失败（密码错误或被篡改）统一报 ERR_BAD，不区分原因（SEC-07）。
 */
export async function decryptBackup(file, password) {
  if (!file || typeof file !== 'object' || file.format !== 'tavr-backup' || file.formatVersion !== 1) {
    throw new Error(ERR_FORMAT);
  }
  let plain;
  try {
    const key = await deriveKey(password, fromB64(file.kdf.salt), 'decrypt');
    const buf = await subtle().decrypt(
      { name: 'AES-GCM', iv: fromB64(file.cipher.iv) },
      key,
      fromB64(file.data),
    );
    plain = new TextDecoder().decode(buf);
  } catch {
    throw new Error(ERR_BAD);
  }

  let payload;
  try {
    payload = JSON.parse(plain);
  } catch {
    throw new Error(ERR_BAD);
  }
  if (typeof payload.schemaVersion !== 'number') throw new Error(ERR_FORMAT);
  if (payload.schemaVersion > CURRENT_SCHEMA_VERSION) throw new Error(ERR_VERSION);
  return payload;
}

/** 密码规则（FR-BACKUP-01）：至少 6 位，两次输入一致 */
export function validatePassword(pw, confirm) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
    return { ok: false, error: `密码至少 ${MIN_PASSWORD} 位。` };
  }
  if (pw !== confirm) return { ok: false, error: '两次输入的密码不一致。' };
  return { ok: true };
}

/** 文件名 tavr-backup-YYYYMMDD-HHmm.tavrbak（03 §5.3，不含姓名） */
export function backupFileName(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `tavr-backup-${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.tavrbak`;
}

function isoWithOffset(date) {
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}` +
    `T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}` +
    `${sign}${p(Math.floor(a / 60))}:${p(a % 60)}`
  );
}

/**
 * 导出读回校验（03 §4、迭代 3 DoD）：解密导出的文件，比对记录数与每条记录的校验和。
 * 通过返回 { ok: true }；失败返回原因（不包含患者数据）。
 */
export async function verifyBackup(file, password, expected) {
  let payload;
  try {
    payload = await decryptBackup(file, password);
  } catch (e) {
    return { ok: false, reason: e.message };
  }
  if (!Array.isArray(payload.records) || payload.records.length !== expected.length) {
    return { ok: false, reason: '记录数与导出前不一致。' };
  }
  const a = payload.records.map(checksum);
  const b = expected.map(checksum);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return { ok: false, reason: '记录内容与导出前不一致。' };
  }
  return { ok: true, count: payload.records.length };
}

/** 单条记录的稳定校验和（FNV-1a 32 位，按键排序后的 JSON） */
export function checksum(obj) {
  const text = JSON.stringify(sortKeys(obj));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 递归按键排序，使序列化与键的插入顺序无关 */
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  }
  return v;
}
