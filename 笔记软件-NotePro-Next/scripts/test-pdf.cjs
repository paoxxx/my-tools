// Exercise the real preload, IPC, native renderer and editor in a disposable library.
const {app, BrowserWindow, ipcMain} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const profile = path.join(root,'work','pdf-test');
fs.mkdirSync(profile,{recursive:true});
const temp = fs.mkdtempSync(path.join(profile,'run-'));
app.setPath('userData',temp);
const sleep = ms => new Promise(r => setTimeout(r,ms));
app.whenReady().then(async () => {
  const fixture = new BrowserWindow({show:false, webPreferences:{backgroundThrottling:false}});
  async function sample(name,n,wide) {
    const html = '<style>@page{size:'+(wide?'880px 500px':'560px 780px')+';margin:0}body{margin:0}section{height:100vh;box-sizing:border-box;padding:45px;color:#203836;background:linear-gradient(#c9ded6,#fff);border-top:12px solid #366859}h1{font-size:34px;margin:20px 0}b{font-size:80px}p{font-size:21px}</style>' +
      Array.from({length:n},(_,i)=>'<section><b>'+String(i+1).padStart(2,'0')+'</b><h1>'+name+'</h1><p>课堂练习 · 第 '+(i+1)+' 页</p><hr><p>阅读材料，提炼观点。<br>从具体的事例中总结方法。</p></section>').join('');
    await fixture.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    const file = path.join(temp,name+'.pdf');
    fs.writeFileSync(file,await fixture.webContents.printToPDF({printBackground:true,preferCSSPageSize:true}));
    return file;
  }
  const a = await sample('综合分析与表达',96,false);
  const b = await sample('课堂案例',4,true);
  const bad = path.join(temp,'错误.pdf');
  fs.writeFileSync(bad,'broken');
  const folder = path.join(temp,'第 1 讲');
  fs.mkdirSync(folder);
  fs.copyFileSync(a,path.join(folder,path.basename(a)));
  fs.symlinkSync(b,path.join(folder,'link.pdf'));
  const pack = path.join(temp,'课后资料.zip');
  execFileSync('/usr/bin/zip',['-jq',pack,b]);
  const paths = [bad,folder,pack,a];
  let dialogPaths = paths;
  const dialog = {showOpenDialog:async()=>({filePaths:dialogPaths}),showMessageBox:async()=>({response:1})};
  const win = new BrowserWindow({width:1080,height:760,show:false,webPreferences:{partition:'pdf-test',preload:path.join(root,'preload.js'),backgroundThrottling:false}});
  fixture.destroy();
  const {library,register} = require('../src/pdf/library.js');
  register({app,ipcMain,dialog},()=>win,()=>temp);
  for (const key of ['notes:list','fonts:list','scenes:list','minds:list']) ipcMain.handle(key,()=>[]);
  for (const key of ['notes:getDir','minds:getDir']) ipcMain.handle(key,()=>({dir:temp,defaultDir:temp,isDefault:true}));
  for (const key of ['notes:save','minds:save','app:stale','win:ratio']) ipcMain.handle(key,()=>false);
  ipcMain.handle('rec:status',()=>({recording:false}));
  const c = win.webContents;
  const errors = [];
  c.on('console-message',(_,level,msg,line,file)=>{ if(level>=3){ errors.push(msg);console.error(msg,line,file); } });
  const run = str => c.executeJavaScript(str);
  const wait = async cond => {
    for(let i=0;i<250;i++) { if(await run(cond)) return; await sleep(40); }
    console.log(await run('document.getElementById("pdf").innerText.slice(0,350)'));
    throw Error('timeout '+cond);
  };
  const click = sel => run('document.querySelector('+JSON.stringify(sel)+').click()');
  const key = k => run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(k)+',bubbles:true,cancelable:true}))');
  const shown = 'document.querySelector(".pdf-header").classList.contains("shown")';
  const move = (x,y) => c.sendInputEvent({type:'mouseMove',x,y});
  async function reveal() {
    move(330,110);
    await sleep(35);
    move(330,3);
    await wait(shown);
    await sleep(200);
    assert.ok(await run('document.querySelector(".pdf-header").scrollWidth <= document.querySelector(".pdf-header").clientWidth'));
  }
  async function shot(name) {
    await sleep(120);
    fs.writeFileSync(path.join(profile,name+'.png'),(await c.capturePage()).toPNG());
  }
  await win.loadFile(path.join(root,'src/index.html'));
  await wait('!!window.App?.S.layout');
  const before = await run('JSON.stringify(App.S.doc)');
  await run('App.doAction("pdfLibrary"); true');
  await wait('document.querySelector("#pdf").open');
  await shot('empty');
  await click('[data-pdf=choose]');
  await wait('document.querySelectorAll(".pdf-cover img[src]").length===2');
  const docs = await run('api.pdfList()');
  assert.equal(docs.length,2);
  assert.equal(docs.find(d=>d.name==='综合分析与表达').pages,96);
  assert.equal(docs.find(d=>d.group==='课后资料').pages,4);
  assert.match(await run('document.querySelector("#pdf-status").textContent'),/已在库中 1 份.*1 份未导入/);
  assert.equal(await run(shown),false);
  await reveal();
  await shot('library');
  await run('document.querySelector("#pdf-filter input").value="第 1 讲"; document.querySelector("#pdf-filter input").dispatchEvent(new Event("input"))');
  assert.equal(await run('document.querySelectorAll(".pdf-tile").length'),1);
  await click('.pdf-tile');
  await wait('document.querySelectorAll(".pdf-cover img[src]").length>=12');
  assert.ok(await run('document.querySelectorAll(".pdf-tile").length<40'));
  await reveal();
  await shot('grid');
  const columns = await run('document.querySelector("#pdf-cols").textContent');
  await click('[data-pdf=in]');
  assert.notEqual(await run('document.querySelector("#pdf-cols").textContent'),columns);
  await click('[data-pdf=out]');
  await click('.pdf-tile[title="预览第 3 页"]');
  const loaded = 'document.querySelector("#pdf-sheet img").naturalHeight>=1600';
  await wait(loaded);
  await sleep(200);
  assert.equal(await run(shown),false);
  move(500,28);
  await sleep(100);
  assert.equal(await run(shown),false);
  await shot('reader-hidden');
  const sheetBounds = 'document.querySelector("#pdf-sheet img").getBoundingClientRect().toJSON()';
  const beforeShow = await run(sheetBounds);
  await reveal();
  await shot('reader');
  assert.deepEqual(await run(sheetBounds),beforeShow);
  const point = await run('document.querySelector("[data-pdf=larger]").getBoundingClientRect().toJSON()');
  move(Math.round(point.x+10),Math.round(point.y+10));
  await sleep(1650);
  assert.equal(await run(shown),true, 'toolbar stays open during hover');
  move(500,260);
  const left = performance.now();
  await sleep(1050);
  move(501,300);
  assert.equal(await run(shown),true);
  await wait('!'+shown);
  const elapsed = performance.now()-left;
  console.log('Toolbar hide delay (ms):',Math.round(elapsed));
  assert.ok(elapsed>=1460 && elapsed<1750);
  await sleep(175);
  assert.ok(await run('document.querySelector(".pdf-header").getBoundingClientRect().bottom<0'));
  assert.deepEqual(await run(sheetBounds),beforeShow);
  await reveal();
  await key('ArrowRight');
  await key('ArrowRight');
  await key('ArrowRight');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-6-")');
  await click('[data-pdf=wide]');
  assert.ok(await run('document.querySelector("#pdf-view").scrollHeight>document.querySelector("#pdf-view").clientHeight'));
  await shot('wide');
  await key('0');
  await key('+');
  await run('for(let i=0;i<48;i++) window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight"}))');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-54-")');
  const full = fs.readdirSync(path.join(temp,'pdf-previews')).filter(n=>/-(1600|2560|4096)\.jpg$/.test(n));
  assert.ok(full.length<10,'skipped pages should not render at full size');
  console.log('After rapid paging, full-size files:',full.length);
  await run('document.querySelector("#pdf-page").focus(); document.querySelector("#pdf-page").value="72"');
  await key('Enter');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-72-")');
  assert.equal(await run('document.querySelector("#pdf-hud-page").value'),'72');

  // --- 新增 PDF 阅读器能力验证：底部控制栏跳页、进度条、双击/按钮放大、左右滑动翻页（触控板+鼠标拖拽+边缘按钮） ---
  // 1) 底部 HUD 页码输入 + 点击“跳转”按钮
  await run('const el=document.querySelector("#pdf-hud-page"); el.focus(); el.value="20";');
  await click('[data-pdf-hud=jump]');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-20-")');
  assert.equal(await run('document.querySelector("#pdf-page").value'),'20');

  // 2) 快捷键 G 聚焦底部页码框并回车跳转
  await run('document.querySelector("#pdf-view").focus();');
  await key('g');
  assert.equal(await run('document.activeElement.id'),'pdf-hud-page');
  await run('document.activeElement.value="25"');
  await key('Enter');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-25-")');

  // 3) 底部页码进度条快速跳转
  await run('const r=document.querySelector("#pdf-hud-range"); r.value="30"; r.dispatchEvent(new Event("input")); r.dispatchEvent(new Event("change"));');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-30-")');

  // 4) 触控板双指水平左滑 -> 下一页（并校验惯性余波不会连翻多页）
  await run(`(() => {
    const v = document.querySelector("#pdf-view");
    for (let i = 0; i < 6; i++) {
      v.dispatchEvent(new WheelEvent("wheel", { deltaX: 28, deltaY: 0, bubbles: true, cancelable: true }));
    }
  })()`);
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-31-")');
  await sleep(320); // 等待惯性锁自然释放

  // 5) 触控板双指水平右滑 -> 上一页
  await run(`(() => {
    const v = document.querySelector("#pdf-view");
    for (let i = 0; i < 4; i++) {
      v.dispatchEvent(new WheelEvent("wheel", { deltaX: -24, deltaY: 0, bubbles: true, cancelable: true }));
    }
  })()`);
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-30-")');
  await sleep(320);

  // 6) 鼠标左右拖拽滑动翻页（先确保处于整页 100% 状态）
  await click('[data-pdf-hud=fit]');
  await sleep(60);
  await run(`(() => {
    const v = document.querySelector("#pdf-view");
    v.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, button: 0, clientX: 620, clientY: 380, bubbles: true }));
    v.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, button: 0, clientX: 520, clientY: 382, bubbles: true }));
    v.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, button: 0, clientX: 500, clientY: 382, bubbles: true }));
  })()`);
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-31-")');
  await run(`(() => {
    const v = document.querySelector("#pdf-view");
    v.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 8, button: 0, clientX: 460, clientY: 380, bubbles: true }));
    v.dispatchEvent(new PointerEvent("pointermove", { pointerId: 8, button: 0, clientX: 560, clientY: 381, bubbles: true }));
    v.dispatchEvent(new PointerEvent("pointerup", { pointerId: 8, button: 0, clientX: 580, clientY: 381, bubbles: true }));
  })()`);
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-30-")');

  // 7) 左右边缘悬浮翻页按钮
  await click('.pdf-side-nav.next');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-31-")');
  await click('.pdf-side-nav.prev');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-30-")');

  // 8) 双击单页放大到 200%，按钮继续放大，再点击整页还原
  const baseW = await run('document.querySelector("#pdf-sheet img").getBoundingClientRect().width');
  await run('document.querySelector("#pdf-view").dispatchEvent(new MouseEvent("dblclick",{clientX:540,clientY:380,bubbles:true}))');
  await sleep(100);
  const dblW = await run('document.querySelector("#pdf-sheet img").getBoundingClientRect().width');
  assert.ok(dblW > baseW * 1.8, 'double-click should magnify single page to ~200%');
  assert.equal(await run('document.querySelector("[data-pdf-hud=fit]").textContent'),'200%');
  await click('[data-pdf-hud=larger]');
  await sleep(100);
  assert.equal(await run('document.querySelector("[data-pdf-hud=fit]").textContent'),'250%');
  await shot('reader-zoomed');
  // 放大居中态下轻微水平滑用于平移，不应误翻页
  await run(`(() => {
    const v = document.querySelector("#pdf-view");
    if (v.scrollWidth > v.clientWidth + 4) {
      v.scrollLeft = Math.floor((v.scrollWidth - v.clientWidth) / 2);
      v.dispatchEvent(new WheelEvent("wheel", { deltaX: 80, deltaY: 0, bubbles: true, cancelable: true }));
    }
  })()`);
  await sleep(80);
  assert.equal(await run('document.querySelector("#pdf-hud-page").value'),'30');
  await click('[data-pdf-hud=fit]');
  await sleep(80);
  assert.equal(await run('document.querySelector("[data-pdf-hud=fit]").textContent'),'整页');

  await key('End');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-96-")');
  await key('Escape');
  await wait('document.querySelector(".pdf-tile.current")?.textContent==="96"');
  assert.ok(await run('document.querySelector("#pdf-scroll").scrollTop>100'));
  // 9) 总览视图右下角快捷页码跳转直达单页阅读
  await run('const op=document.querySelector("#pdf-overview-page"); op.focus(); op.value="18";');
  await click('#pdf-overview-jump button[type=submit]');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-18-")');
  // 返回到第 96 页保持原测试续读断言
  await key('End');
  await wait(loaded+' && document.querySelector("#pdf-sheet img").src.includes("-96-")');
  await key('Escape');
  await wait('document.querySelector(".pdf-tile.current")?.textContent==="96"');
  await key('Escape');
  await click('.pdf-tile');
  assert.match(await run('document.querySelector("[data-pdf=resume]").textContent'),/96/);
  await click('[data-pdf=resume]');
  await wait(loaded);
  await click('[data-pdf=close]');
  assert.equal(before,await run('JSON.stringify(App.S.doc)'));
  const last = docs.find(d=>d.pages===96);
  const cache = path.join(temp,'pdf-previews');
  const store = library(path.join(temp,'pdf-library'),cache,1);
  const cached = path.join(cache,last.id+'-96-480.jpg');
  const ino = fs.statSync(cached).ino;
  assert.equal((await store.list()).length,2);
  const start = performance.now();
  await store.image(last.id,96,480);
  console.log('Warm cache path lookup (ms):',(performance.now()-start).toFixed(2));
  assert.equal(fs.statSync(cached).ino,ino);
  await assert.rejects(store.image(last.id,97,480));
  await assert.rejects(store.image('../x',1,480));
  await store.trim();
  assert.ok(!fs.existsSync(cached));
  store.stop();
  win.setSize(640,420);
  await run('App.doAction("pdfLibrary"); true');
  await wait('document.querySelectorAll(".pdf-cover img[src]").length===2');
  await reveal();
  await shot('compact');
  assert.ok(await run('document.querySelector("#pdf-name").scrollWidth<=document.querySelector("#pdf-name").clientWidth'));
  await click('.pdf-tile[title^="课堂案例"]');
  await wait('document.querySelector(".pdf-cover img").naturalWidth>0');
  await reveal();
  await shot('landscape-grid');
  await click('[data-pdf=resume]');
  await wait('document.querySelector("#pdf-sheet img").naturalWidth>=1600');
  await reveal();
  await shot('landscape');
  await key('Escape'); await key('Escape');
  await click('.pdf-delete');
  await wait('document.querySelectorAll(".pdf-tile").length===1');
  assert.equal((await run('api.pdfList()')).length,1);
  assert.ok(fs.existsSync(a)&&fs.existsSync(b));
  assert.deepEqual(errors,[]);
  console.log('OK: PDF import, ZIP, directory, search, grid, viewer, hotkeys, zoom, resume, disk cache, removal and editor isolation');
  app.quit();
}).catch(err=>{console.error(err);app.exit(1);});
