// Separate Electron partition. Simulate clipboard events without reading or overwriting the user's clipboard.
const {app,BrowserWindow} = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const profile = path.resolve(__dirname,'../work/mind-test');
fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);
const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));
const outline = `# 群众反映夜市扰民

## 先听诉求
- 记录噪声时段
- 确认受影响的楼栋

## 再到现场
- 走访居民和摊主
- 核实噪声来源

## 协商解决
- 调整音响和摊位
- 约定收摊时间

## 跟踪反馈
- 告知处理进度
- 回访周边居民
`;
fs.writeFileSync(path.join(profile,'outline.md'),outline);
app.whenReady().then(async()=>{
  const win = new BrowserWindow({show:false,width:1000,height:810,webPreferences:{partition:'mind-test',backgroundThrottling:false}});
  const c = win.webContents, errors = [];
  c.on('console-message',(_,level,msg,line,src)=>{
    if (level>=3) { errors.push(msg); console.error(msg,line,src); }
  });
  const run = source=>c.executeJavaScript(source);
  const shot = async name=>{
    await sleep(100);
    fs.writeFileSync(path.join(profile,name+'.png'),(await c.capturePage()).toPNG());
  };
  const open = async()=>{
    await win.loadFile(path.resolve(__dirname,'../src/index.html'));
    for(let n=0;n<120;n++) {
      if(await run('!!window.App?.S.layout')) return;
      await sleep(50);
    }
    throw Error('boot timeout');
  };
  const revealTools = async selector=>{
    if (!await run('!!document.querySelector('+JSON.stringify(selector)+')?.closest("#topbar:not(.shown)")')) return;
    c.sendInputEvent({type:'mouseMove',x:500,y:2});
    await sleep(220);
  };
  const click = async selector=>{
    await revealTools(selector);
    const r = await run(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
    const x = Math.round(r.x+r.width/2), y = Math.round(r.y+r.height/2);
    for (const type of ['mouseMove','mouseDown','mouseUp']) c.sendInputEvent({type,x,y,button:'left',clickCount:1});
    await sleep(55);
  };
  const paste = (text,html='') => run(`(()=>{
    const data = new DataTransfer();
    data.setData('text/plain',${JSON.stringify(text)});
    data.setData('text/html',${JSON.stringify(html)});
    return document.activeElement.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  })()`);
  const copy = ()=>run(`(()=>{
    const data = new DataTransfer();
    document.activeElement.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));
    return data.getData('text/plain');
  })()`);
  const maps = ()=>run('App.S.doc.items.filter(it=>it.type==="mind")');
  const tree = async()=> (await maps())[0].root;
  const key = key=>run(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"${key}",bubbles:true,cancelable:true}))`);
  await open();
  await run("Store.pref('view',{zoom:1});true");
  await open();
  await run(`Object.defineProperty(navigator,'clipboard',{value:{
    writeText:async t=>{window.buffer=t},readText:async()=>window.buffer
  }}); true`);
  await paste(outline);
  assert.equal((await maps()).length,1);
  assert.equal((await tree()).children[3].children[1].text,'回访周边居民');
  assert.equal((await maps())[0].skin,'vital');
  assert.equal(await run('document.querySelectorAll(".mn").length'),13);
  await shot('regular');
  const initial = await tree();
  await click('.mswitch');
  assert.equal((await maps())[0].skin,'sketch');
  assert.equal(await run('getComputedStyle(document.querySelector(".mind-sketch .mn.lv0")).outlineStyle'),'none');
  assert.equal(await run('document.querySelectorAll(".mind-sketch path").length'),9);
  assert.ok(await run('Array.from(document.querySelectorAll(".mind-sketch path")).every(p=>p.getBBox().x >= document.querySelector(".mind-sketch .lv0").offsetWidth)'));
  await shot('sketch');
  await key('Escape');
  await shot('grouped');
  await click('.lockchip.locked');
  assert.equal(await run('App.S.mind.sel'),initial.id);
  await click('.mswitch');
  const markdown = await copy();
  assert.ok(markdown.includes('  - 记录噪声时段'));
  await click('.mcopy');
  assert.equal(await run('window.buffer'),markdown);
  assert.equal((await maps())[0].skin,'vital');
  await click('.skinbtn');
  await click('[data-skin=mint]');
  await click('.mswitch');
  await click('.mswitch');
  assert.equal((await maps())[0].skin,'mint');
  assert.deepEqual(await tree(),initial);
  console.log('PASS paste into paper, copy markdown, skin roundtrip');
  await click('.mn.lv1');
  assert.equal(await copy(),'# 先听诉求\n- 记录噪声时段\n- 确认受影响的楼栋');
  await paste('- **新线索**\n  1. [走访](https://example.org)\n  2. [x] 电话\n- 核查');
  let children=(await tree()).children[0].children;
  assert.deepEqual(children.map(n=>n.text),['记录噪声时段','确认受影响的楼栋','新线索','核查']);
  assert.deepEqual(children[2].children.map(n=>n.text),['走访','电话']);
  await run('App.undo()');
  assert.deepEqual(await tree(),initial);
  await run('App.redo()');
  assert.equal((await tree()).children[0].children.length,4);
  await run('App.undo()');
  await key('Tab');
  await paste('# 调查补充\n1、实地测量\n2、对比记录');
  const extra = (await tree()).children[0].children.at(-1);
  assert.equal(extra.text,'调查补充');
  assert.deepEqual(extra.children.map(n=>n.text),['实地测量','对比记录']);
  await run('App.undo()');
  assert.deepEqual(await tree(),initial);
  await click('.mind-tool');
  assert.equal((await maps()).length,2);
  await click('.mpaste');
  const equivalent = root=>JSON.parse(JSON.stringify(root,(key,val)=>key==='id'?undefined:val));
  assert.deepEqual(equivalent((await maps())[1].root),equivalent(initial));
  await run('App.undo()');
  assert.equal((await maps())[1].root.text,'中心主题');
  const mermaid = ['```mermaid','mindmap','  root((答题框架))','    a[观点]','      理由','    对策','      id(回访)','```'].join('\n');
  await paste(mermaid);
  const map2 = (await maps())[1];
  assert.equal(map2.root.text,'答题框架');
  assert.equal(map2.root.children[1].children[0].text,'回访');
  await run('App.undo()');
  await paste('提纲\n行动\n复盘','<h1>提纲</h1><ul><li><strong>行动</strong><ol><li>复盘</li></ol></li></ul>');
  assert.equal((await maps())[1].root.children[0].children[0].text,'复盘');
  await run('App.undo()');
  await paste('```markmap\n# 主要问题\n- 甲\n\t- 乙\n- 丙\n```');
  assert.equal((await maps())[1].root.children[0].children[0].text,'乙');
  console.log('PASS branch insertion, undo/redo, HTML, mermaid and markmap');
  await key('Escape');
  await run(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'M',code:'KeyM',shiftKey:true,metaKey:true,bubbles:true,cancelable:true}))`);
  assert.equal((await maps()).length,3);
  await paste('- 第一步\n- 第二步');
  assert.deepEqual((await maps())[2].root.children.map(n=>n.text),['第一步','第二步']);
  await paste(Array.from({length:100},(_,i)=>'- 主题 '+i).join('\n'));
  assert.ok(await run(`(()=>{const it=App.S.doc.items.find(it=>it.id===App.S.mind.id);
    const m=Core.mindLayout(it);
    return m.h*it.view.z<=it.h && m.w*it.view.z<=Core.PAGE.cw;
  })()`));
  await run('App.undo()');
  await key('Escape');
  await paste('# 文章标题\n正文部分\n## 观点\n说明文字');
  assert.equal((await maps()).length,3);
  assert.equal(await run('App.S.doc.items.at(-1).type'),'text');
  await paste(outline);
  assert.equal((await maps()).length,3);
  await key('Escape');
  const saved = await maps();
  await run('App.saveNow()');
  await open();
  assert.deepEqual(await maps(),saved);
  const doc = await run('App.S.doc');
  await win.loadFile(path.resolve(__dirname,'../src/export.html'));
  await run(`renderForExport(${JSON.stringify(doc)},{},{})`);
  assert.equal(await run('document.querySelectorAll(".mind").length'),3);
  assert.equal(await run('document.querySelector(".mn.lv0").textContent'),initial.text);
  assert.deepEqual(errors,[]);
  console.log('PASS shortcut, article fallback, persistence, export');
  app.quit();
}).catch(err=>{console.error(err);app.exit(1);});
