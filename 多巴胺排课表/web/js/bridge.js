// macOS Swift 原生通信桥（在普通浏览器中自动降级为 localStorage 与下载保存）
const STORAGE_KEY = 'dopamine_schedule_data_v1';

const pendingCalls = new Map();
let callSeq = 1;

export function isNativeMacApp() {
  return Boolean(window.webkit?.messageHandlers?.nativeBridge);
}

// 供 Swift 侧回调结果
window.__nativeCallback = function (requestId, payload) {
  const resolver = pendingCalls.get(requestId);
  if (resolver) {
    pendingCalls.delete(requestId);
    resolver(payload);
  }
};

function callNative(action, payload = {}) {
  return new Promise((resolve) => {
    if (!isNativeMacApp()) {
      resolve({ ok: false, fallback: true });
      return;
    }
    const requestId = `req_${callSeq++}_${Date.now()}`;
    pendingCalls.set(requestId, resolve);
    window.webkit.messageHandlers.nativeBridge.postMessage({
      requestId,
      action,
      payload,
    });
    // 超时兜底
    setTimeout(() => {
      if (pendingCalls.has(requestId)) {
        pendingCalls.delete(requestId);
        resolve({ ok: false, error: 'timeout' });
      }
    }, 15000);
  });
}

export async function loadPersistedData() {
  if (isNativeMacApp()) {
    const res = await callNative('loadData');
    if (res?.ok && res.data) {
      try {
        return JSON.parse(res.data);
      } catch (e) {
        console.warn('解析本地数据失败，使用默认数据', e);
      }
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn('localStorage 读取失败', e);
  }
  return null;
}

let saveTimer = null;
export function savePersistedData(data) {
  const serialized = JSON.stringify(data, null, 2);
  try {
    localStorage.setItem(STORAGE_KEY, serialized);
  } catch (e) {
    console.warn('localStorage 写入失败', e);
  }
  if (isNativeMacApp()) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      callNative('saveData', { data: serialized });
    }, 120);
  }
}

export async function savePngFile(filename, dataUrl) {
  if (isNativeMacApp()) {
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    const res = await callNative('savePng', { filename, base64 });
    return res;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { ok: true };
}

export async function saveJsonFile(filename, jsonString) {
  if (isNativeMacApp()) {
    return await callNative('saveJson', { filename, content: jsonString });
  }
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { ok: true };
}

export async function openJsonFile() {
  if (isNativeMacApp()) {
    return await callNative('openJson');
  }
  return { ok: false, fallback: true };
}

export async function saveCsvFile(filename, csvString) {
  if (isNativeMacApp()) {
    return await callNative('saveCsv', { filename, content: csvString });
  }
  const blob = new Blob(['\uFEFF' + csvString], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { ok: true };
}

export async function copyToClipboard(text) {
  if (isNativeMacApp()) {
    const res = await callNative('copyText', { text });
    if (res?.ok) return true;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// 触发 macOS 触控板原生轻震（齿轮咔哒手感）
export function triggerHapticTick(style = 'alignment') {
  if (!isNativeMacApp()) return;
  try {
    window.webkit.messageHandlers.nativeBridge.postMessage({
      action: 'hapticTick',
      payload: { style },
    });
  } catch (_) {}
}
