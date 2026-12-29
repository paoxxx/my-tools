'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT_DIR = __dirname;
const PORT = Number(process.env.SCENE_CLIPPER_PORT || 17890);
const HOST = '127.0.0.1';

const DOWNLOADS_DIR = path.join(ROOT_DIR, 'downloads');
const TMP_DIR = path.join(ROOT_DIR, 'tmp');
const TASKS_FILE = path.join(ROOT_DIR, 'tasks.json');
const NOTEPRO_SCENES_DIR = path.join(os.homedir(), 'Documents', 'NotePro-Next', 'scenes');

// 确保工作目录存在
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

// 兼容 macOS Finder / .app 启动时 PATH 不含 /opt/homebrew/bin 的情况
function resolveBinary(name) {
  const candidates = [
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return name;
}

// 默认仅保留原画提取模式（不降分辨率、不降帧率）
const DEFAULT_MODE = {
  id: 'original',
  name: '原画提取',
  desc: '保持原视频分辨率与清晰度，无损封装为兼容 MP4（裁剪时采用近无损高码率保持原画质）',
  crf: 16,
  audioBitrate: '192k',
  ffmpegPreset: 'fast',
};

module.exports = {
  ROOT_DIR,
  PORT,
  HOST,
  DOWNLOADS_DIR,
  TMP_DIR,
  TASKS_FILE,
  NOTEPRO_SCENES_DIR,
  DEFAULT_MODE,
  resolveBinary,
};
