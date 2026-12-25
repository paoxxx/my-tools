// 在临时目录调用真实存取和导出处理器，不启动微信或触碰个人笔记。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const load = require('node:module').createRequire(path.join(root, 'main.js'));
const normalize = load('./src/js/note-title.js');
const handlers = {};
const noop = () => {};
const electron = {
  ipcMain: { handle: (key, fn) => { handlers[key] = fn; }, on: noop },
  app: { getPath: () => temp, setName: noop, setPath: noop, on: noop, whenReady: () => ({ then: noop }) },
  BrowserWindow: { fromWebContents: noop },
  dialog: {
    showSaveDialog: (parent, opts) => ({ filePath: opts.defaultPath }),
    showOpenDialog: (parent, opts) => ({ filePaths: [opts.defaultPath] }),
  },
  shell: { showItemInFolder: noop },
};
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'notepro-names-'));
const ctx = {
  __dirname: root, process: { env: {} }, Buffer, setTimeout, clearTimeout,
  require: id => id === 'electron' ? electron : id === 'child_process' ?
    { execFile: (cmd, args, done) => done(null) } : load(id),
};
async function run() {
  assert.equal(normalize('复盘：9：05：02 至 12:35'), '复盘：9.05.02 至 12.35');
  assert.equal(normalize('例：25：78'), '例：25：78');
  const renderer = { window: {}, Date: class extends Date {
    constructor() { super(2026, 11, 16, 9, 5); }
  } };
  for (const file of ['spacing', 'note-title', 'core']) {
    vm.runInNewContext(fs.readFileSync(path.join(root, 'src/js', file + '.js'), 'utf8'), renderer);
  }
  const title = '笔记 2026年12月16日 09.05';
  assert.equal(renderer.window.Core.newDoc().title, title);
  assert.equal(renderer.window.Core.newDoc([title]).title, title + '（1）');
  assert.equal(normalize(title), title);
  assert.equal(normalize('笔记 2026年12月16日 09:05（1）'), title + '（1）');
  vm.runInNewContext(fs.readFileSync(path.join(root, 'main.js'), 'utf8'), ctx);
  ctx.renderInWindow = () => ({ info: { pages: 1 }, ew: {
    setContentSize: noop, destroy: noop, webContents: {
      printToPDF: () => Buffer.from('pdf'), executeJavaScript: noop,
      capturePage: () => ({ isEmpty: () => false, toPNG: () => Buffer.from('png') }),
    },
  } });
  const old = '笔记 2026年12月16日 09：05';
  const doc = { id: 'one', title: old, items: [{ type: 'text', text: '例' }] };
  const dir = path.join(temp, 'NotePro-Next');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, old + '.json'), JSON.stringify(doc));
  assert.equal(handlers['notes:list']()[0].title, title);
  assert.equal(handlers['notes:load']({}, doc.id).title, title);
  handlers['notes:save']({}, { ...doc });
  assert.deepEqual(fs.readdirSync(dir), [title + '.json']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, title + '.json'))).title, title);
  for (const [mode, format, names] of [
    ['wechat', 'pdf', [title + '.pdf', title + '.docx']],
    ['wechat', 'pdf', [title + ' (2).pdf', title + ' (2).docx']],
    ['images', 'png', [title + '/001.png']],
    ['dialog', 'png', [title + ' (2)/001.png']],
    ['local', 'pdf', [title + '.pdf']],
    ['local', 'docx', [title + '.docx']],
  ]) {
    const result = await handlers['export:pdf']({}, { ...doc }, {}, mode, { format });
    assert.ok(result.ok, result.msg);
    assert.deepEqual(Array.from(result.files, f => path.relative(temp, f)), names);
    for (const file of result.files) assert.ok(fs.statSync(file).size);
  }
  console.log('OK: note list/load/save, share PDF + transcript, PNG folder, PDF, Word');
}
run().finally(() => fs.rmSync(temp, { recursive: true, force: true }));
