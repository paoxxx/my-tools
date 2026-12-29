// 阶段 2 & 3 自动化测试：验证豆包二进制协议帧、面试智能分段分行、RPC 桥、外置侧边栏「转录」页与词级精准联动视频。
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'work', 'transcript-stage23-test');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

const doubaoAsr = require(path.join(root, 'src/recorder/doubao-asr.js'));
const { createTranscriptStore, segmentParagraphs, formatTranscriptTxt, buildTranscriptDoc } = require(path.join(root, 'src/recorder/transcript.js'));
const { saveShareFiles, formatAudioShareStem, createShareBundleFolder } = require(path.join(root, 'share-files.js'));

// 1) 豆包 SAUC v3 二进制帧编码（确认默认 enable_ddc === false 原汁原味保留语气词）与服务端响应帧解析单测
{
  const fullReq = doubaoAsr.buildFullClientFrame(1);
  assert.equal(fullReq[0], 0x11);
  assert.equal(fullReq[1], 0x11);
  assert.equal(fullReq[2], 0x11);
  assert.equal(fullReq.readInt32BE(4), 1);
  const fullPayloadLen = fullReq.readUInt32BE(8);
  const fullPayload = JSON.parse(zlib.gunzipSync(fullReq.subarray(12, 12 + fullPayloadLen)).toString('utf8'));
  assert.equal(fullPayload.request.enable_ddc, false, 'default must disable DDC to preserve 嗯/啊/呃 filler words');
  assert.equal(fullPayload.request.show_utterances, true);
  assert.equal(fullPayload.request.enable_punc, true);

  // 显式关闭保留语气词时 enable_ddc 为 true
  const smoothReq = doubaoAsr.buildFullClientFrame(1, { keepFillers: false });
  const smoothLen = smoothReq.readUInt32BE(8);
  const smoothPayload = JSON.parse(zlib.gunzipSync(smoothReq.subarray(12, 12 + smoothLen)).toString('utf8'));
  assert.equal(smoothPayload.request.enable_ddc, true);

  const audioLast = doubaoAsr.buildAudioChunkFrame(Buffer.alloc(320), 5, true);
  assert.equal(audioLast[1], 0x23);
  assert.equal(audioLast.readInt32BE(4), -5);

  // 构造模拟豆包服务端带词级时间戳的 gzipped FullServerResponse
  const mockRespJson = {
    result: {
      text: '各位考官好，下面开始作答。一是要稳住现场秩序。',
      utterances: [
        {
          text: '各位考官好，下面开始作答。',
          start_time: 200,
          end_time: 2600,
          definite: true,
          words: [
            { text: '各位考官好，', start_time: 200, end_time: 1200 },
            { text: '下面开始作答。', start_time: 1200, end_time: 2600 },
          ],
        },
        {
          text: '一是要稳住现场秩序。',
          start_time: 3100,
          end_time: 5400,
          definite: true,
          words: [
            { text: '一是要', start_time: 3100, end_time: 3800 },
            { text: '稳住现场秩序。', start_time: 3800, end_time: 5400 },
          ],
        },
      ],
    },
  };
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(mockRespJson), 'utf8'));
  const srvFrame = Buffer.allocUnsafe(12 + gz.length);
  srvFrame[0] = 0x11;
  srvFrame[1] = 0x93; // msgType=9, flags=3 (POS_SEQ + LAST)
  srvFrame[2] = 0x11; // JSON + GZIP
  srvFrame[3] = 0x00;
  srvFrame.writeInt32BE(2, 4);
  srvFrame.writeUInt32BE(gz.length, 8);
  gz.copy(srvFrame, 12);

  const parsed = doubaoAsr.parseServerFrame(srvFrame);
  assert.equal(parsed.type, 'response');
  assert.equal(parsed.isLast, true);
  const norm = doubaoAsr.normalizeUtterances(parsed.data.result);
  assert.equal(norm.utterances.length, 2);
  assert.equal(norm.utterances[1].words[1].startMs, 3800);

  // 2) 结构化面试智能分段分行测试（遇到「一是要」自动起新段）
  const paras = segmentParagraphs(norm.utterances);
  assert.equal(paras.length, 2, 'should split into 2 paragraphs on cue word 一是要');
  const doc = buildTranscriptDoc({ audioId: 'audio 2026-12-26 13_30_00.mp3', videoId: 'video 2026-12-26 13_30_00.mp4', status: 'done' }, norm);
  const txt = formatTranscriptTxt(doc);
  assert.equal(txt, '各位考官好，下面开始作答。\n\n一是要稳住现场秩序。\n');

  // 3) 配置存取与用量累加测试
  const store = createTranscriptStore(profile);
  const c1 = store.writeAsrConfig({ appId: 'test-app-id', token: 'tok-test-1', quotaHours: 20 });
  assert.equal(c1.appId, 'test-app-id');
  assert.equal(c1.token, 'tok-test-1');
  const c2 = store.addUsedSeconds(1800);
  assert.equal(c2.usedSeconds, 1800);
  const c3 = store.writeAsrConfig({ token: 'tok-replaced-2', fontSize: 18 });
  assert.equal(c3.token, 'tok-replaced-2', 'token should be replaceable anytime');
  assert.equal(c3.keepFillers, true, 'keepFillers should default to true');
  assert.equal(c3.fontSize, 18, 'fontSize should persist');

  // 3.5) 课后万能分享：验证独立打包子文件夹 + PDF + Word + 导图 + 本笔记 MP3 + 分段 TXT 统一命名导出
  const shareRoot = path.join(profile, '上课留存', '课后分享');
  const shareTime = new Date(2026, 11, 26, 14, 10, 0);
  const bundleDefault = createShareBundleFolder(shareRoot, shareTime, '笔记 2026年12月26日 14.00');
  assert.equal(path.basename(bundleDefault), '2026年12月26日 14_10_00 课后分享');
  const bundleDup = createShareBundleFolder(shareRoot, shareTime, '笔记 2026年12月26日 14.00');
  assert.equal(path.basename(bundleDup), '2026年12月26日 14_10_00 课后分享 (2)');
  const bundleNamed = createShareBundleFolder(shareRoot, shareTime, '张三-结构化面试');
  assert.equal(path.basename(bundleNamed), '2026年12月26日 14_10_00 张三-结构化面试');

  const shareDir = bundleDefault;
  const fakeMp3 = path.join(profile, 'sample.mp3');
  fs.writeFileSync(fakeMp3, Buffer.from('ID3FAKE_MP3_DATA'));
  const t1 = new Date(2026, 11, 26, 14, 5, 12);
  const t2 = new Date(2026, 11, 26, 14, 8, 30);
  assert.equal(formatAudioShareStem(t1, ''), '录音 2026年12月26日 14_05_12');
  assert.equal(formatAudioShareStem(t2, '第一题'), '录音 2026年12月26日 14_08_30-第一题');

  const sharedFiles = saveShareFiles(
    path.join(shareDir, '笔记 2026年12月26日 14_10_00.pdf'),
    Buffer.from('%PDF-1.4 fake'),
    { title: '测试课', items: [{ type: 'text', text: '板书正文内容' }] },
    Buffer.from('%PDF-1.4 mind'),
    path.join(shareDir, 'XMind 2026年12月26日 14_10_00.pdf'),
    [
      { audioPath: fakeMp3, created: t1.getTime(), customName: '', txt: '嗯，各位考官好。\n\n一是要稳住现场。\n' },
      { audioPath: fakeMp3, created: t2.getTime(), customName: '第一题', txt: '呃，我觉得这个现象很有意思。\n' },
    ]
  );
  assert.ok(sharedFiles.every((f) => path.dirname(f) === bundleDefault), 'all shared files must live inside the same bundle folder');
  const baseNames = sharedFiles.map((f) => path.basename(f));
  assert.deepEqual(baseNames, [
    '笔记 2026年12月26日 14_10_00.pdf',
    '笔记 2026年12月26日 14_10_00.docx',
    'XMind 2026年12月26日 14_10_00.pdf',
    '录音 2026年12月26日 14_05_12.mp3',
    '录音 2026年12月26日 14_05_12.txt',
    '录音 2026年12月26日 14_08_30-第一题.mp3',
    '录音 2026年12月26日 14_08_30-第一题.txt',
  ]);
  assert.equal(fs.readFileSync(path.join(shareDir, '录音 2026年12月26日 14_05_12.txt'), 'utf8'), '嗯，各位考官好。\n\n一是要稳住现场。\n');
  console.log('Protocol, verbatim DDC, segmentation, config store & post-class share tests passed.');
}

// 4) 外置侧边栏「转录」界面 + 词级点击联动视频 + 高亮跟随端到端渲染测试
app.whenReady().then(async () => {
  const mockAudioItem = {
    id: 'audio 2026-12-26 13_30_00.mp3',
    name: 'audio 2026-12-26 13_30_00',
    displayName: 'audio 2026-12-26 13_30_00',
    path: path.join(profile, 'fake.mp3'),
    url: '',
    txtPath: '',
    duration: 12.5,
    durText: '00:13',
    sizeText: '150 KB',
    mode: 'video+audio',
    hasVideo: true,
    videoId: 'video 2026-12-26 13_30_00.mp4',
    noteId: 'n1',
    shareInclude: true,
    transcriptStatus: 'done',
    preview: '各位考官好，下面开始作答。一是要稳住现场秩序。',
    hasTranscript: true,
  };
  const mockDoc = {
    version: 1,
    audioId: mockAudioItem.id,
    videoId: mockAudioItem.videoId,
    status: 'done',
    error: '',
    fullText: '各位考官好，下面开始作答。一是要稳住现场秩序。',
    utterances: [
      {
        id: 0,
        text: '各位考官好，下面开始作答。',
        startMs: 200,
        endMs: 2600,
        definite: true,
        words: [
          { text: '各位考官好，', startMs: 200, endMs: 1200 },
          { text: '下面开始作答。', startMs: 1200, endMs: 2600 },
        ],
      },
      {
        id: 1,
        text: '一是要稳住现场秩序。',
        startMs: 3100,
        endMs: 5400,
        definite: true,
        words: [
          { text: '一是要', startMs: 3100, endMs: 3800 },
          { text: '稳住现场秩序。', startMs: 3800, endMs: 5400 },
        ],
      },
    ],
    paragraphs: [
      { index: 0, startMs: 200, endMs: 2600, utteranceIndices: [0] },
      { index: 1, startMs: 3100, endMs: 5400, utteranceIndices: [1] },
    ],
  };

  const sentCmds = [];
  const mockState = {
    sidebar: {
      tab: 'transcripts',
      curNoteId: 'n1',
      notes: [{ id: 'n1', title: '测试笔记', dateText: '今天' }],
      videos: [],
      recDir: { dir: '/tmp/recordings', shortName: 'recordings', isCustomDir: false },
      audios: [mockAudioItem],
      audioDir: { dir: '/tmp/audios', shortName: 'audios', isCustomDir: false },
      recState: 'idle',
      recMode: '',
      activeAudioId: '',
    },
    shortcuts: [],
    tools: [],
  };

  ipcMain.handle('ctrl:status', () => ({ connected: true, state: mockState }));
  ipcMain.handle('ctrl:cmd', (e, cmd) => { sentCmds.push(cmd); return { ok: true }; });
  ipcMain.handle('ctrl:rpc', (e, method) => {
    if (method === 'asr:getConfig') {
      return { ok: true, data: { appId: 'test-app-id', token: 'tok', resourceId: 'volc.seedasr.sauc.duration', usedHours: 0.75, quotaHours: 20, audioSource: 'system', autoParagraph: true, keepFillers: true, fontSize: 15, configured: true } };
    }
    if (method === 'transcript:get') {
      return { ok: true, data: { ok: true, live: false, audioItem: mockAudioItem, doc: mockDoc, txt: '各位考官好，下面开始作答。\n\n一是要稳住现场秩序。\n' } };
    }
    return { ok: true, data: { ok: true } };
  });
  ipcMain.handle('ctrl:sidebarClose', () => true);
  ipcMain.handle('ctrl:copyFiles', () => ({ ok: true, count: 2 }));

  const win = new BrowserWindow({
    show: false,
    width: 300,
    height: 700,
    webPreferences: {
      preload: path.join(root, 'controller/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const errors = [];
  win.webContents.on('console-message', (_, level, msg) => {
    if (level >= 3) errors.push(msg);
  });

  await win.loadFile(path.join(root, 'controller/sidebar.html'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(250);

  const run = (code) => win.webContents.executeJavaScript(code);

  // 验证 3 个标签页全部存在且「转录」已激活
  const tabs = await run('[...document.querySelectorAll(".sb-tab")].map(b => ({ tab: b.dataset.sb, on: b.classList.contains("on") }))');
  assert.equal(tabs.length, 3);
  assert.deepEqual(tabs.map((t) => t.tab), ['notes', 'videos', 'transcripts']);
  assert.equal(tabs[2].on, true, 'transcripts tab should be active');

  // 验证音频列表卡片与「本课分享」标签
  const itemCount = await run('document.querySelectorAll("#sb-trlist .tr-item").length');
  assert.equal(itemCount, 1);
  const sharePillText = await run('document.querySelector("#sb-trlist .tr-share-pill")?.textContent || ""');
  assert.equal(sharePillText, '本课分享', 'current-note audio should show 本课分享 badge');

  // 点进转录详情并验证字号实时调节
  await run('document.querySelector("#sb-trlist .tr-item").click(); true');
  await sleep(180);

  await run('document.querySelector("#btn-tr-fs-inc").click(); document.querySelector("#btn-tr-fs-inc").click(); true');
  await sleep(60);
  const fsAfterInc = await run('({ val: document.querySelector("#tr-fs-val").textContent, css: document.querySelector("#tr-body").style.getPropertyValue("--tr-fs") })');
  assert.equal(fsAfterInc.val, '17');
  assert.equal(fsAfterInc.css, '17px');

  const detailInfo = await run(`(() => ({
    detailVisible: !document.querySelector('#tr-detail-view').hidden,
    paraCount: document.querySelectorAll('#tr-body .tr-para').length,
    wordTexts: [...document.querySelectorAll('#tr-body .tr-w')].map(el => ({ text: el.textContent, ms: Number(el.dataset.ms) })),
  }))()`);
  assert.equal(detailInfo.detailVisible, true);
  assert.equal(detailInfo.paraCount, 2, 'should render 2 vertical paragraph cards');
  assert.equal(detailInfo.wordTexts.length, 4);
  assert.equal(detailInfo.wordTexts[3].text, '稳住现场秩序。');
  assert.equal(detailInfo.wordTexts[3].ms, 3800);

  // 点击第 4 个词块「稳住现场秩序。」-> 验证精准发送 sidebar:seekVideo 到 3.8 秒并自动播放
  await run('document.querySelectorAll("#tr-body .tr-w")[3].click(); true');
  await sleep(80);
  const seekCmd = sentCmds.find((c) => c.type === 'sidebar:seekVideo');
  assert.ok(seekCmd, 'clicking word should dispatch sidebar:seekVideo');
  assert.equal(seekCmd.videoId, mockAudioItem.videoId);
  assert.equal(seekCmd.seconds, 3.8);
  assert.equal(seekCmd.autoPlay, true);

  // 模拟主窗视频播放到 1.4 秒 -> 验证第 1 句、第 2 个词块「下面开始作答。」高亮跟随
  win.webContents.send('ctrl:vpTime', { active: true, videoId: mockAudioItem.videoId, currentTime: 1.4, playing: true });
  await sleep(80);
  const activeWordText = await run('document.querySelector("#tr-body .tr-w.active-word")?.textContent || ""');
  assert.equal(activeWordText, '下面开始作答。', 'vpTime sync should highlight active word');

  // 打开豆包设置面板验证字段回显
  await run('document.querySelector("#btn-tr-detail-settings").click(); true');
  await sleep(120);
  const setInfo = await run(`(() => ({
    open: !document.querySelector('#tr-settings-mask').hidden,
    appId: document.querySelector('#inp-asr-appid').value,
    res: document.querySelector('#sel-asr-res').value,
    used: document.querySelector('#inp-asr-used').value,
    keepFillers: document.querySelector('#chk-asr-keepfillers').checked,
  }))()`);
  assert.equal(setInfo.open, true);
  assert.equal(setInfo.appId, 'test-app-id');
  assert.equal(setInfo.res, 'volc.seedasr.sauc.duration');
  assert.equal(setInfo.used, '0.75');
  assert.equal(setInfo.keepFillers, true);

  assert.deepEqual(errors, [], 'no console errors expected: ' + JSON.stringify(errors));
  console.log('ALL STAGE 2 & 3 TRANSCRIPT + SIDEBAR + WORD-SEEK TESTS PASSED!');
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
