/* 火山引擎豆包语音大模型流式识别 2.0/1.0（SAUC v3 二进制 WebSocket 协议，零第三方依赖） */
const tls = require('node:tls');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const DEFAULT_ENDPOINT = 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async';
const DEFAULT_RESOURCE_ID = 'volc.seedasr.sauc.duration';

const RESOURCE_PRESETS = [
  { id: 'volc.seedasr.sauc.duration', label: '豆包流式识别 2.0（volc.seedasr.sauc.duration）' },
  { id: 'volc.bigasr.sauc.duration', label: '豆包流式识别 1.0（volc.bigasr.sauc.duration）' },
];

// ---------- 零依赖 RFC 6455 TLS WebSocket 客户端（支持自定义鉴权头与二进制帧） ----------
class SimpleTlsWebSocket {
  constructor(urlStr, headers = {}, timeoutMs = 12000) {
    this.url = new URL(urlStr);
    this.headers = headers;
    this.timeoutMs = timeoutMs;
    this.socket = null;
    this.open = false;
    this.closed = false;
    this._handshakeDone = false;
    this._buf = Buffer.alloc(0);
    this._fragChunks = [];
    this._fragOpcode = 0;
    this._handlers = { open: [], message: [], error: [], close: [] };
  }

  on(ev, fn) {
    if (this._handlers[ev]) this._handlers[ev].push(fn);
    return this;
  }

  _emit(ev, ...args) {
    const list = this._handlers[ev];
    if (!list) return;
    for (const fn of [...list]) {
      try { fn(...args); } catch { /* 忽略回调异常 */ }
    }
  }

  connect() {
    const host = this.url.hostname;
    const port = Number(this.url.port) || 443;
    const pathAndQuery = (this.url.pathname || '/') + (this.url.search || '');
    const wsKey = crypto.randomBytes(16).toString('base64');

    const timer = setTimeout(() => {
      if (!this._handshakeDone && !this.closed) {
        this._fail(new Error('连接豆包语音服务超时，请检查网络'));
      }
    }, this.timeoutMs);

    const sock = tls.connect({ host, port, servername: host }, () => {
      const lines = [
        `GET ${pathAndQuery} HTTP/1.1`,
        `Host: ${host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${wsKey}`,
        'Sec-WebSocket-Version: 13',
      ];
      for (const [k, v] of Object.entries(this.headers)) {
        if (v !== undefined && v !== null && String(v).length > 0) {
          lines.push(`${k}: ${String(v).replace(/[\r\n]/g, '')}`);
        }
      }
      lines.push('', '');
      sock.write(lines.join('\r\n'));
    });

    this.socket = sock;

    sock.on('data', (chunk) => {
      this._buf = Buffer.concat([this._buf, chunk]);
      if (!this._handshakeDone) {
        const idx = this._buf.indexOf('\r\n\r\n');
        if (idx < 0) {
          if (this._buf.length > 32768) {
            clearTimeout(timer);
            this._fail(new Error('豆包服务握手响应异常'));
          }
          return;
        }
        clearTimeout(timer);
        const headerText = this._buf.subarray(0, idx).toString('utf8');
        this._buf = this._buf.subarray(idx + 4);
        const statusLine = headerText.split('\r\n')[0] || '';
        const statusMatch = /^HTTP\/\d\.\d\s+(\d+)/.exec(statusLine);
        const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
        if (statusCode !== 101) {
          const rest = this._buf.toString('utf8').slice(0, 300);
          let reason = `握手失败（HTTP ${statusCode || '未知'}）`;
          if (statusCode === 401 || statusCode === 403) {
            reason = `鉴权失败（HTTP ${statusCode}），请检查 App ID、Token 和 Resource ID 是否正确且已开通服务`;
          } else if (statusCode === 404) {
            reason = '接口地址不可用（HTTP 404），请检查 Resource ID';
          }
          if (rest.trim()) reason += '：' + rest.trim();
          this._fail(new Error(reason));
          return;
        }
        this._handshakeDone = true;
        this.open = true;
        this._emit('open');
      }
      this._drainFrames();
    });

    sock.on('error', (err) => {
      clearTimeout(timer);
      this._fail(err);
    });

    sock.on('close', () => {
      clearTimeout(timer);
      const wasClosed = this.closed;
      this.open = false;
      this.closed = true;
      if (!wasClosed) this._emit('close');
    });
  }

  _fail(err) {
    if (this.closed) return;
    this.open = false;
    this.closed = true;
    try { this.socket?.destroy(); } catch {}
    this._emit('error', err);
    this._emit('close');
  }

  _drainFrames() {
    while (this._buf.length >= 2) {
      const b0 = this._buf[0];
      const b1 = this._buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buf.length < offset + 2) return;
        payloadLen = this._buf.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this._buf.length < offset + 8) return;
        const hi = this._buf.readUInt32BE(offset);
        const lo = this._buf.readUInt32BE(offset + 4);
        payloadLen = hi * 4294967296 + lo;
        offset += 8;
      }

      const maskLen = masked ? 4 : 0;
      if (this._buf.length < offset + maskLen + payloadLen) return;

      let maskKey = null;
      if (masked) {
        maskKey = this._buf.subarray(offset, offset + 4);
        offset += 4;
      }
      let payload = Buffer.from(this._buf.subarray(offset, offset + payloadLen));
      this._buf = this._buf.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }

      if (opcode === 0x8) {
        // Close
        this.close();
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        this._sendFrame(0xA, payload);
        continue;
      } else if (opcode === 0xA) {
        continue;
      }

      if (opcode !== 0x0) {
        this._fragOpcode = opcode;
        this._fragChunks = [payload];
      } else {
        this._fragChunks.push(payload);
      }

      if (fin) {
        const full = this._fragChunks.length === 1 ? this._fragChunks[0] : Buffer.concat(this._fragChunks);
        const op = this._fragOpcode;
        this._fragChunks = [];
        this._fragOpcode = 0;
        if (op === 0x1) this._emit('message', full.toString('utf8'));
        else if (op === 0x2) this._emit('message', full);
      }
    }
  }

  _sendFrame(opcode, data) {
    if (!this.open || this.closed || !this.socket || this.socket.destroyed) return false;
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data || '');
    const len = payload.length;
    let headerLen = 2;
    if (len >= 126 && len <= 65535) headerLen += 2;
    else if (len > 65535) headerLen += 8;
    const maskKey = crypto.randomBytes(4);
    const frame = Buffer.allocUnsafe(headerLen + 4 + len);
    frame[0] = 0x80 | (opcode & 0x0f);
    if (len < 126) {
      frame[1] = 0x80 | len;
    } else if (len <= 65535) {
      frame[1] = 0x80 | 126;
      frame.writeUInt16BE(len, 2);
    } else {
      frame[1] = 0x80 | 127;
      frame.writeUInt32BE(Math.floor(len / 4294967296), 2);
      frame.writeUInt32BE(len >>> 0, 6);
    }
    maskKey.copy(frame, headerLen);
    const dataOff = headerLen + 4;
    for (let i = 0; i < len; i++) {
      frame[dataOff + i] = payload[i] ^ maskKey[i & 3];
    }
    try {
      this.socket.write(frame);
      return true;
    } catch {
      return false;
    }
  }

  sendBinary(buf) {
    return this._sendFrame(0x2, buf);
  }

  close() {
    if (this.closed) return;
    if (this.open) {
      try { this._sendFrame(0x8, Buffer.alloc(0)); } catch {}
    }
    this.open = false;
    this.closed = true;
    try { this.socket?.end(); } catch {}
    try { this.socket?.destroy(); } catch {}
    this._emit('close');
  }
}

// ---------- 火山引擎 SAUC v3 二进制帧封装与解析 ----------
function buildFullClientFrame(seq = 1, opts = {}) {
  // 默认 keepFillers = true -> enable_ddc = false（关闭语义顺滑，原汁原味保留“嗯、啊、呃、这个”等语气词和口头语）
  const enableDdc = opts.keepFillers === false;
  const payloadObj = {
    user: { uid: 'notepro-next' },
    audio: {
      format: 'pcm',
      codec: 'raw',
      rate: 16000,
      bits: 16,
      channel: 1,
    },
    request: {
      model_name: 'bigmodel',
      enable_itn: true,
      enable_punc: true,
      enable_ddc: enableDdc,
      show_utterances: true,
      result_type: 'full',
    },
  };
  const compressed = zlib.gzipSync(Buffer.from(JSON.stringify(payloadObj), 'utf8'));
  const frame = Buffer.allocUnsafe(12 + compressed.length);
  frame[0] = 0x11; // v1, header size = 1 (4 bytes)
  frame[1] = 0x11; // msgType = 1 (FullClientRequest), flags = 1 (POS_SEQUENCE)
  frame[2] = 0x11; // serial = 1 (JSON), compress = 1 (GZIP)
  frame[3] = 0x00;
  frame.writeInt32BE(seq, 4);
  frame.writeUInt32BE(compressed.length, 8);
  compressed.copy(frame, 12);
  return frame;
}

function buildAudioChunkFrame(pcmBuf, seq, isLast) {
  const raw = Buffer.isBuffer(pcmBuf) ? pcmBuf : Buffer.alloc(0);
  const compressed = zlib.gzipSync(raw);
  const frame = Buffer.allocUnsafe(12 + compressed.length);
  frame[0] = 0x11;
  frame[1] = isLast ? 0x23 : 0x21; // msgType = 2 (AudioOnlyRequest), flags = 3 (NEG_WITH_SEQ) / 1 (POS_SEQ)
  frame[2] = 0x01; // serial = 0 (NONE/RAW), compress = 1 (GZIP)
  frame[3] = 0x00;
  frame.writeInt32BE(isLast ? -Math.abs(seq) : Math.abs(seq), 4);
  frame.writeUInt32BE(compressed.length, 8);
  compressed.copy(frame, 12);
  return frame;
}

function parseServerFrame(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  const headerSize = (buf[0] & 0x0f) * 4;
  const msgType = (buf[1] >> 4) & 0x0f;
  const flags = buf[1] & 0x0f;
  const serial = (buf[2] >> 4) & 0x0f;
  const compress = buf[2] & 0x0f;

  if (msgType === 0x09) {
    // FullServerResponse
    let off = headerSize;
    let seq = 0;
    if ((flags & 0x01) !== 0) {
      if (buf.length < off + 4) return null;
      seq = buf.readInt32BE(off);
      off += 4;
    }
    const isLast = (flags & 0x02) !== 0;
    if (buf.length < off + 4) return null;
    const payloadSize = buf.readUInt32BE(off);
    off += 4;
    let payload = buf.subarray(off, off + payloadSize);
    if (compress === 0x01 && payload.length > 0) {
      try { payload = zlib.gunzipSync(payload); } catch { /* 忽略解压异常 */ }
    }
    let data = null;
    if (serial === 0x01 && payload.length > 0) {
      try { data = JSON.parse(payload.toString('utf8')); } catch { data = null; }
    }
    return { type: 'response', seq, isLast, data };
  }

  if (msgType === 0x0f) {
    // ErrorResponse
    if (buf.length < headerSize + 8) return { type: 'error', code: -1, message: '服务端返回错误帧' };
    const code = buf.readUInt32BE(headerSize);
    const size = buf.readUInt32BE(headerSize + 4);
    let raw = buf.subarray(headerSize + 8, headerSize + 8 + size);
    if (compress === 0x01 && raw.length > 0) {
      try { raw = zlib.gunzipSync(raw); } catch { /* 忽略 */ }
    }
    const text = raw.toString('utf8');
    let msg = text;
    try {
      const parsed = JSON.parse(text);
      msg = parsed.message || parsed.error || parsed.msg || text;
    } catch { /* 非 JSON 直接展示 */ }
    return { type: 'error', code, message: msg || `服务端错误（${code}）` };
  }

  return { type: 'other', msgType, flags };
}

function normalizeUtterances(rawResult) {
  if (!rawResult || typeof rawResult !== 'object') {
    return { text: '', utterances: [] };
  }
  const fullText = typeof rawResult.text === 'string' ? rawResult.text.trim() : '';
  const rawList = Array.isArray(rawResult.utterances) ? rawResult.utterances : [];
  const utterances = [];

  for (let i = 0; i < rawList.length; i++) {
    const u = rawList[i];
    if (!u) continue;
    const text = String(u.text || '').trim();
    if (!text) continue;
    const startMs = Math.max(0, Math.round(Number(u.start_time) || 0));
    const endMs = Math.max(startMs, Math.round(Number(u.end_time) || startMs));
    const words = [];
    if (Array.isArray(u.words)) {
      for (const w of u.words) {
        if (!w) continue;
        const wt = String(w.text || '');
        if (!wt) continue;
        const ws = Math.max(0, Math.round(Number(w.start_time) || startMs));
        const we = Math.max(ws, Math.round(Number(w.end_time) || ws));
        words.push({ text: wt, startMs: ws, endMs: we });
      }
    }
    utterances.push({
      id: utterances.length,
      text,
      startMs,
      endMs,
      definite: !!u.definite,
      words,
    });
  }

  if (!utterances.length && fullText) {
    utterances.push({
      id: 0,
      text: fullText,
      startMs: 0,
      endMs: 0,
      definite: false,
      words: [],
    });
  }

  return { text: fullText, utterances };
}

// ---------- 流式语音识别会话 ----------
function createDoubaoSession(config, callbacks = {}) {
  const appId = String(config?.appId || '').trim();
  const token = String(config?.token || '').trim();
  const resourceId = String(config?.resourceId || DEFAULT_RESOURCE_ID).trim() || DEFAULT_RESOURCE_ID;
  const endpoint = String(config?.endpoint || DEFAULT_ENDPOINT).trim() || DEFAULT_ENDPOINT;

  const CHUNK_BYTES = 6400; // 16kHz * 16bit * 1ch * 200ms = 6400 bytes
  let ws = null;
  let seq = 1;
  let ready = false;
  let ended = false;
  let finalPacketSent = false;
  let aborted = false;
  let pendingBuf = Buffer.alloc(0);
  let totalPcmBytes = 0;
  let latestResult = { text: '', utterances: [] };
  let lastError = '';
  let finishWaiters = [];
  let finishDone = false;

  const resolveFinish = () => {
    if (finishDone) return;
    finishDone = true;
    const waiters = finishWaiters.splice(0);
    for (const fn of waiters) {
      try { fn({ ok: !lastError, error: lastError, result: latestResult, billedSeconds: totalPcmBytes / 32000 }); } catch {}
    }
  };

  function flushPending(forceFinal = false) {
    if (!ready || !ws || !ws.open || finalPacketSent || aborted) return;
    while (pendingBuf.length >= CHUNK_BYTES) {
      const slice = pendingBuf.subarray(0, CHUNK_BYTES);
      pendingBuf = pendingBuf.subarray(CHUNK_BYTES);
      seq += 1;
      ws.sendBinary(buildAudioChunkFrame(slice, seq, false));
    }
    if (forceFinal || ended) {
      finalPacketSent = true;
      const tail = pendingBuf;
      pendingBuf = Buffer.alloc(0);
      seq += 1;
      ws.sendBinary(buildAudioChunkFrame(tail, seq, true));
    }
  }

  function start() {
    if (!appId || !token) {
      lastError = '未配置豆包语音识别 App ID 或 Token';
      callbacks.onError?.(lastError);
      resolveFinish();
      return false;
    }

    const connectId = crypto.randomUUID();
    ws = new SimpleTlsWebSocket(endpoint, {
      'X-Api-App-Key': appId,
      'X-Api-Access-Key': token,
      'X-Api-Resource-Id': resourceId,
      'X-Api-Connect-Id': connectId,
    });

    ws.on('open', () => {
      if (aborted) { ws.close(); return; }
      ws.sendBinary(buildFullClientFrame(1, { keepFillers: config?.keepFillers !== false }));
      ready = true;
      callbacks.onConnected?.();
      flushPending(ended);
    });

    ws.on('message', (msg) => {
      if (aborted || !Buffer.isBuffer(msg)) return;
      const parsed = parseServerFrame(msg);
      if (!parsed) return;
      if (parsed.type === 'error') {
        lastError = `豆包识别报错（${parsed.code}）：${parsed.message}`;
        callbacks.onError?.(lastError);
        ws.close();
        resolveFinish();
        return;
      }
      if (parsed.type === 'response') {
        if (parsed.data && parsed.data.result) {
          latestResult = normalizeUtterances(parsed.data.result);
          callbacks.onUpdate?.({
            text: latestResult.text,
            utterances: latestResult.utterances,
            isFinal: !!parsed.isLast,
            billedSeconds: totalPcmBytes / 32000,
          });
        }
        if (parsed.isLast) {
          ws.close();
          resolveFinish();
        }
      }
    });

    ws.on('error', (err) => {
      if (aborted) return;
      lastError = err?.message || '豆包语音连接中断';
      callbacks.onError?.(lastError);
      resolveFinish();
    });

    ws.on('close', () => {
      ready = false;
      resolveFinish();
    });

    ws.connect();
    return true;
  }

  function writePcm(chunk) {
    if (aborted || ended || !chunk || !chunk.length) return;
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalPcmBytes += buf.length;
    pendingBuf = Buffer.concat([pendingBuf, buf]);
    // 防止网络异常时内存无限增长（上限 ~10 秒缓冲）
    if (!ready && pendingBuf.length > 320000) {
      pendingBuf = pendingBuf.subarray(pendingBuf.length - 320000);
    }
    flushPending(false);
  }

  function endPcm() {
    if (aborted || ended) return;
    ended = true;
    flushPending(true);
  }

  function finish(timeoutMs = 5000) {
    endPcm();
    if (finishDone) {
      return Promise.resolve({ ok: !lastError, error: lastError, result: latestResult, billedSeconds: totalPcmBytes / 32000 });
    }
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        try { ws?.close(); } catch {}
        resolveFinish();
      }, timeoutMs);
      finishWaiters.push((res) => {
        clearTimeout(t);
        resolve(res);
      });
    });
  }

  function abort() {
    aborted = true;
    ended = true;
    try { ws?.close(); } catch {}
    resolveFinish();
  }

  return {
    start,
    writePcm,
    endPcm,
    finish,
    abort,
    getLatest: () => latestResult,
    getBilledSeconds: () => totalPcmBytes / 32000,
    getError: () => lastError,
  };
}

// ---------- 测试凭证连通性 ----------
async function testConnection(config) {
  const appId = String(config?.appId || '').trim();
  const token = String(config?.token || '').trim();
  if (!appId || !token) {
    return { ok: false, error: '请先填写 App ID 和 Token' };
  }
  let connected = false;
  let errorMsg = '';
  const session = createDoubaoSession(config, {
    onConnected: () => { connected = true; },
    onError: (msg) => { errorMsg = msg; },
  });
  session.start();
  // 发送 200ms 静音 PCM 并立即收尾，验证握手与鉴权是否通过
  session.writePcm(Buffer.alloc(6400));
  const res = await session.finish(8000);
  if (errorMsg || !res.ok) {
    return { ok: false, error: errorMsg || res.error || '连接失败' };
  }
  if (!connected) {
    return { ok: false, error: '未能建立 WebSocket 连接' };
  }
  return { ok: true, message: '连接成功，豆包语音大模型凭证有效' };
}

// ---------- 离线音频文件流式转写（支持补转或重转任意已有 MP3/M4A） ----------
function findFfmpeg() {
  for (const p of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']) {
    if (fs.existsSync(p)) return p;
  }
  return 'ffmpeg';
}

async function transcribeAudioFile(filePath, config, onUpdate) {
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: '找不到音频文件' };
  }
  const pcmData = await new Promise((resolve, reject) => {
    const child = spawn(findFfmpeg(), [
      '-v', 'error',
      '-i', filePath,
      '-f', 's16le',
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let errText = '';
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => { errText += String(c); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(errText.trim() || '音频解码失败'));
    });
  });

  if (!pcmData.length) {
    return { ok: false, error: '音频内容为空' };
  }

  let errMsg = '';
  const session = createDoubaoSession(config, {
    onUpdate: (u) => onUpdate?.(u),
    onError: (msg) => { errMsg = msg; },
  });
  if (!session.start()) {
    return { ok: false, error: session.getError() || '未配置豆包凭证' };
  }

  // 以约 10x 实时节奏平滑分片推送（每 20ms 发 6400 字节 = 200ms 音频），既快又不触发服务端限流
  const CHUNK = 6400;
  for (let off = 0; off < pcmData.length; off += CHUNK) {
    if (errMsg) break;
    session.writePcm(pcmData.subarray(off, Math.min(pcmData.length, off + CHUNK)));
    await new Promise((r) => setTimeout(r, 18));
  }
  const res = await session.finish(12000);
  if (errMsg || !res.ok) {
    return { ok: false, error: errMsg || res.error || '转写失败' };
  }
  return {
    ok: true,
    result: res.result,
    billedSeconds: res.billedSeconds,
  };
}

module.exports = {
  DEFAULT_ENDPOINT,
  DEFAULT_RESOURCE_ID,
  RESOURCE_PRESETS,
  buildFullClientFrame,
  buildAudioChunkFrame,
  parseServerFrame,
  normalizeUtterances,
  createDoubaoSession,
  testConnection,
  transcribeAudioFile,
};
