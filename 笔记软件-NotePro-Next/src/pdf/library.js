const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createInterface } = require('node:readline');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const binary = path.join(root, 'work', 'pdf-preview-' + process.arch);
let building;
async function prepare() {
  if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs >= fs.statSync(path.join(__dirname, 'preview.m')).mtimeMs) return;
  if (!building) building = promisify(execFile)('/bin/bash', [path.join(root, 'scripts/build-pdf.sh')])
    .catch(() => { throw Error('无法编译 PDF 组件，请检查 Mac 命令行开发工具'); })
    .finally(() => { building = null; });
  await building;
}

// PDFKit retains the current document between requests. Retire idle workers.
function worker() {
  let proc, pending, timer, chain = Promise.resolve();
  function stop() {
    clearTimeout(timer);
    const old = proc;
    proc = null;
    old?.kill('SIGKILL');
    pending?.reject(Error('预览超时或文件无法读取'));
    pending = null;
  }
  function start() {
    const child = proc = spawn(binary, [], { stdio: ['pipe','pipe','ignore'] });
    const failed = () => { if (child === proc) stop(); };
    child.on('error', failed).on('exit', failed);
    child.stdin.on('error', failed);
    createInterface({ input: child.stdout }).on('line', line => {
      if (child !== proc || !pending) return;
      try {
        const result = JSON.parse(line);
        if (result.error) pending.reject(Error(result.error));
        else pending.resolve(result);
      } catch { return stop(); }
      pending = null;
      clearTimeout(timer);
      timer = setTimeout(stop, 20000);
    });
  }
  function run(data) {
    const task = chain.then(async () => {
      if (!proc) { await prepare(); start(); }
      clearTimeout(timer);
      timer = setTimeout(stop, data.unpack ? 120000 : 20000);
      return new Promise((resolve, reject) => {
        pending = {resolve, reject};
        proc.stdin.write(JSON.stringify(data) + '\n');
      });
    });
    chain = task.catch(() => {});
    return task;
  }
  return {run, stop};
}

const isId = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);
const sizes = [480, 1600, 2560, 4096, 6144];
function library(dir, cache, limit = 192 * 1024 * 1024) {
  const render = worker(), inspect = worker();
  const pending = new Map();
  let busy = false, catalog, trimTimer;
  const local = (id, ext) => path.join(dir, id + '.' + ext);
  async function load() {
    await fsp.mkdir(dir, {recursive:true});
    const docs = new Map();
    for (const file of await fsp.readdir(dir)) {
      const id = file.slice(0, -5);
      if (!file.endsWith('.json') || !isId(id)) continue;
      try {
        const doc = JSON.parse(await fsp.readFile(local(id,'json'), 'utf8'));
        if (doc.id === id && typeof doc.name === 'string' && Number.isInteger(doc.pages) && doc.pages > 0 &&
            (await fsp.lstat(local(id,'pdf'))).isFile()) docs.set(id, doc);
      } catch { /* One damaged entry must not hide the rest of the library. */ }
    }
    return docs;
  }
  const docs = () => catalog || (catalog = load().catch(err => { catalog = null; throw err; }));
  async function list() {
    return [...(await docs()).values()].sort((a,b) => b.added - a.added || a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  }
  async function add(paths) {
    if (busy) throw Error('正在导入，请稍候');
    busy = true;
    const added = [], errors = [], started = Date.now();
    let temp, duplicates = 0, seen = 0;
    async function save(file, name, group) {
      const tmp = path.join(temp, 'current.pdf');
      try {
        await fsp.copyFile(file, tmp, fs.constants.COPYFILE_FICLONE);
        const hash = createHash('sha256');
        for await (const chunk of fs.createReadStream(tmp)) hash.update(chunk);
        const id = hash.digest('hex');
        const map = await docs();
        if (map.has(id)) { duplicates++; added.push(id); return; }
        const {pages} = await inspect.run({source:tmp});
        const doc = {id, pages, name, group, added:started};
        await fsp.writeFile(tmp + '.json', JSON.stringify(doc));
        await fsp.rename(tmp, local(id,'pdf'));
        await fsp.rename(tmp + '.json', local(id,'json'));
        map.set(id, doc);
        added.push(id);
      } catch (err) {
        errors.push(name + ' · ' + (err.code ? '无法复制文件' : err.message));
      } finally { await fsp.rm(tmp, {force:true}); }
    }
    async function visit(file, group = '', depth = 0) {
      if (++seen > 20000 || depth > 20) throw Error('文件过多或目录过深，请分批导入');
      const stat = await fsp.lstat(file);
      if (stat.isSymbolicLink()) return;
      const base = path.parse(file);
      if (stat.isDirectory()) {
        if (path.resolve(file) === path.resolve(dir)) return;
        const names = (await fsp.readdir(file)).sort((a,b) => a.localeCompare(b,'zh-CN',{numeric:true}));
        for (const name of names) {
          if (name.startsWith('.') || name === '__MACOSX') continue;
          await visit(path.join(file,name), group || base.base, depth+1);
        }
      } else if (stat.isFile() && /\.pdf$/i.test(file)) {
        await save(file, base.name, group);
      } else if (!depth && stat.isFile() && /\.zip$/i.test(file)) {
        const folder = await fsp.mkdtemp(path.join(temp,'pack-'));
        try {
          const {names} = await inspect.run({source:file, unpack:folder});
          for (const [i,name] of names.entries()) await save(path.join(folder,i+'.pdf'), name, base.name);
        } finally { await fsp.rm(folder, {recursive:true, force:true}); }
      }
    }
    try {
      await docs();
      temp = await fsp.mkdtemp(path.join(dir,'.import-'));
      for (const file of paths) {
        if (typeof file !== 'string' || !path.isAbsolute(file)) continue;
        try { await visit(file); }
        catch (err) { errors.push(path.basename(file) + ' · ' + (err.code ? '读取失败' : err.message)); }
      }
      return {added, errors, duplicates};
    } finally {
      busy = false;
      inspect.stop();
      if (temp) await fsp.rm(temp, {recursive:true, force:true});
    }
  }

  // Evict least recently displayed images only. Originals and metadata live outside cache.
  async function trim() {
    clearTimeout(trimTimer);
    const files = [];
    let bytes = 0;
    for (const name of await fsp.readdir(cache)) {
      if (!/^[a-f0-9]{64}-\d+-\d+\.jpg$/.test(name)) continue;
      const file = path.join(cache,name);
      const stat = await fsp.stat(file).catch(() => null);
      if (stat) { files.push({file, size:stat.size, time:stat.mtimeMs}); bytes += stat.size; }
    }
    files.sort((a,b) => a.time - b.time);
    for (const item of files) {
      if (bytes <= limit) break;
      await fsp.rm(item.file, {force:true});
      bytes -= item.size;
    }
  }
  async function image(id, page, size) {
    const doc = (await docs()).get(id);
    if (!doc || !Number.isInteger(page) || page < 1 || page > doc.pages || !sizes.includes(size)) throw Error('无效页面');
    const output = path.join(cache, id + '-' + page + '-' + size + '.jpg');
    if (pending.has(output)) return pending.get(output);
    async function make() {
      await fsp.mkdir(cache,{recursive:true});
      const now = new Date();
      try { await fsp.utimes(output, now, now); }
      catch {
        const part = output + '.tmp';
        try {
          await render.run({source:local(id,'pdf'), page, size, output:part});
          await fsp.rename(part,output);
        } finally { await fsp.rm(part,{force:true}); }
        if (!trimTimer) trimTimer = setTimeout(() => {
          trimTimer = null;
          trim().catch(() => {});
        }, 3000);
      }
      return pathToFileURL(output).href;
    }
    const task = make().finally(() => pending.delete(output));
    pending.set(output,task);
    return task;
  }
  async function remove(id) {
    const map = await docs();
    if (busy || !map.has(id)) return false;
    const doc = map.get(id);
    map.delete(id);
    try { await fsp.unlink(local(id,'pdf')); }
    catch (e) { map.set(id,doc); throw e; }
    await fsp.rm(local(id,'json'),{force:true});
    await Promise.allSettled([...pending.values()]);
    for (const file of await fsp.readdir(cache).catch(() => [])) {
      if (file.startsWith(id + '-') && file.endsWith('.jpg')) await fsp.rm(path.join(cache,file), {force:true});
    }
    return true;
  }
  function stop() { clearTimeout(trimTimer); render.stop(); inspect.stop(); }
  return {list, add, image, remove, stop, trim};
}

// 快捷渲染外部 PDF 为白板内页资产（直接写进 assets/<ref>.jpg，沿用现有图片/批注/导出链路）
async function renderPdfPagesToAssets(paths, assetDir, { size = 1800, maxPages = 120, readImageSize } = {}) {
  const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && path.isAbsolute(p) && /\.pdf$/i.test(p)) : [];
  if (!list.length) return { pages: [], errors: [], truncated: 0 };
  await fsp.mkdir(assetDir, { recursive: true });
  const w = worker();
  const pages = [];
  const errors = [];
  let truncated = 0;
  try {
    for (const file of list) {
      const name = path.basename(file, path.extname(file));
      let stat;
      try { stat = await fsp.stat(file); } catch { errors.push(name + ' · 无法读取文件'); continue; }
      if (!stat.isFile()) continue;
      let total = 0;
      try {
        const info = await w.run({ source: file });
        total = Number(info.pages) || 0;
      } catch (err) {
        errors.push(name + ' · ' + (err.message || '无法打开 PDF'));
        continue;
      }
      if (!total) { errors.push(name + ' · PDF 没有页面'); continue; }
      const remain = Math.max(0, maxPages - pages.length);
      if (!remain) { truncated += total; continue; }
      const take = Math.min(total, remain);
      if (total > take) truncated += (total - take);
      for (let p = 1; p <= take; p++) {
        const ref = 'pdf-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '-' + p;
        const out = path.join(assetDir, ref + '.jpg');
        try {
          await w.run({ source: file, page: p, size, output: out });
          const buf = await fsp.readFile(out);
          const dim = typeof readImageSize === 'function' ? readImageSize(out, buf) : null;
          pages.push({
            ref,
            nw: dim?.width || 1240,
            nh: dim?.height || 1754,
            pageNo: p,
            totalPages: total,
            fileName: name,
            dataUrl: 'data:image/jpeg;base64,' + buf.toString('base64'),
          });
        } catch (err) {
          await fsp.rm(out, { force: true }).catch(() => {});
          errors.push(`${name} 第 ${p} 页 · ${err.message || '渲染失败'}`);
        }
      }
    }
  } finally {
    w.stop();
  }
  return { pages, errors, truncated };
}

function register({app, ipcMain, dialog}, getWindow, notesDir, cacheRootDir) {
  let store;
  function handle(name, fn) {
    ipcMain.handle('pdf:' + name, (event, ...args) => {
      const win = getWindow();
      if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw Error('无效窗口');
      const previewDir = typeof cacheRootDir === 'function'
        ? path.join(cacheRootDir(), 'PDF预览缓存')
        : path.join(app.getPath('userData'), 'pdf-previews');
      fs.mkdirSync(previewDir, { recursive: true });
      store ||= library(path.join(notesDir(),'pdf-library'), previewDir);
      return fn(store, win, ...args);
    });
  }
  handle('list', s => s.list());
  handle('image', (s,w,...args) => s.image(...args));
  handle('add', async (s,w,paths) => {
    if (!paths) {
      const res = await dialog.showOpenDialog(w, { title:'导入 PDF、文件夹或 ZIP 资料包', buttonLabel:'导入资料',
        properties:['openFile','openDirectory','multiSelections'], filters:[{name:'课堂资料',extensions:['pdf','zip']}] });
      if (res.canceled) return null;
      paths = res.filePaths;
    }
    return s.add(paths);
  });
  handle('remove', async (s,w,id) => {
    const doc = (await s.list()).find(x => x.id === id);
    if (!doc) return false;
    const {response} = await dialog.showMessageBox(w, {type:'question', message:'移除「' + doc.name + '」？',
      detail:'只删除资料库中的副本和预览缓存，保留导入前的原文件。',buttons:['取消','移除'],defaultId:0,cancelId:0});
    return response === 1 && s.remove(id);
  });
  app.on('before-quit', () => store?.stop());
}
module.exports = {library, register, renderPdfPagesToAssets};
