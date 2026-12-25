// Native macOS WKWebView Bridge with graceful localStorage fallback

const pending = new Map();
const listeners = new Map();
let cbSeq = 1;

const isNative = Boolean(
  window.webkit &&
  window.webkit.messageHandlers &&
  window.webkit.messageHandlers.native
);

window.__nativeResolve = (cbId, result) => {
  const entry = pending.get(cbId);
  if (!entry) return;
  pending.delete(cbId);
  entry.resolve(result);
};

window.__nativeEvent = (event, payload) => {
  const cbs = listeners.get(event);
  if (!cbs) return;
  cbs.forEach((fn) => fn(payload));
};

export function onNativeEvent(event, handler) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(handler);
  return () => listeners.get(event)?.delete(handler);
}

export function callNative(action, payload = {}) {
  if (!isNative) {
    return fallbackCall(action, payload);
  }
  return new Promise((resolve) => {
    const callbackId = `cb_${cbSeq++}`;
    pending.set(callbackId, { resolve });
    window.webkit.messageHandlers.native.postMessage({
      action,
      payload,
      callbackId
    });
  });
}

function fallbackCall(action, payload) {
  if (action === "loadState") {
    return Promise.resolve({ ok: true, raw: localStorage.getItem("xhsnotes_state_v1") });
  }
  if (action === "saveState") {
    localStorage.setItem("xhsnotes_state_v1", payload.raw || "");
    return Promise.resolve({ ok: true });
  }
  return Promise.resolve({ ok: false, error: "仅在 Mac 桌面端支持此原生操作" });
}

let toastTimer = null;
export function showToast(msg, duration = 2200) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add("hidden");
  }, duration);
}
