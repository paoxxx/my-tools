// Run against the browser storage fallback in a nonpersistent Electron partition.
const {app,BrowserWindow}=require('electron'),path=require('path'),fs=require('fs')
const profile=path.join(__dirname,'../work/article-test-profile')
fs.mkdirSync(profile,{recursive:true})
app.setPath('userData',profile)
app.whenReady().then(async()=>{
 const w=new BrowserWindow({show:false,width:1200,height:940,webPreferences:{partition:'test',backgroundThrottling:false}})
 const c=w.webContents
 c.on('console-message',(_,l,m,n)=>{if(l>=3||m.startsWith('TEST'))console.log(m,n)})
 await w.loadFile(path.join(__dirname,'../src/index.html'))
 await c.executeJavaScript('('+exerciseEditor.toString()+')()')
 await c.executeJavaScript('('+checkSpacing.toString()+')()')
 await c.executeJavaScript('('+checkFontButtons.toString()+')()')
 await c.executeJavaScript('('+checkScenes.toString()+')()')
 await checkSceneOrder(c)
 const sample=await c.executeJavaScript('window.sample')
 await w.loadFile(path.join(__dirname,'../src/export.html'))
 const out=await c.executeJavaScript(`(async()=>{const {doc,assets}=${JSON.stringify(sample)};await renderForExport(doc,assets,{});return [document.querySelectorAll('.page img').length,document.querySelector('.ch').style.fontSize]})()`)
 if(out[0]!==1||out[1]!=='36px') throw Error('export '+out)
 console.log('TEST export',out)
 const pdf=await c.printToPDF({printBackground:true,preferCSSPageSize:true})
 const {saveShareFiles,createImageFolder}=require('../share-files.js')
 const dir=fs.mkdtempSync(path.join(__dirname,'../work/pair-'))
 const target=path.join(dir,'笔记.pdf')
 const doc=structuredClone(sample.doc)
 doc.items.push({type:'text',text:'## 示范\n**重点**与*解释*\n- 答案',size:16})
 doc.items.push({type:'text',text:'短答',locked:true,pal:[{s:16,b:0}],cst:[0,0],marks:{0:{u:true,bg:'#febaba'}}})
 doc.notes=[{text:'测试小批注'}]
 const files=saveShareFiles(target,pdf,doc)
 if(files.length!==2||!fs.readFileSync(files[0]).equals(pdf))throw Error('missing pair')
 const xml=require('child_process').execFileSync('unzip',['-p',files[1],'word/document.xml'],{encoding:'utf8'})
 const text=xml.replace(/<[^>]+>/g,'')
 if(text!=='标题🌻小标题第一段第二段示范重点与解释• 答案短答'||!/w:eastAsia="Microsoft YaHei"/.test(xml)||!/w:outlineLvl/.test(xml)||!xml.includes('<w:i/>')||/comment|w:shd|w:u /.test(xml))throw Error('transcript '+text)
 const standard=path.join(dir,'普通导出.docx')
 fs.writeFileSync(standard,require('../docx.js').buildDocx({items:[{type:'text',text:'默认正文',font:'sans'}]},[]))
 for(const file of [standard,files[1]]) {
   const read=part=>require('child_process').execFileSync('unzip',['-p',file,part])
   for(const part of ['word/document.xml','word/styles.xml']) {
     if(!read(part).includes('w:eastAsia="Microsoft YaHei"'))throw Error('Word font mismatch '+part)
   }
   const entries=require('child_process').execFileSync('unzip',['-Z1',file],{encoding:'utf8'})
   if(/word\/fonts\/|\.odttf|fontTable/.test(entries))throw Error('unexpected embedded font')
   if(/obfuscatedFont|fontTable/.test(read('[[]Content_Types].xml').toString()))throw Error('unexpected font declaration')
 }
 console.log('TEST both Word exports use Microsoft YaHei without embedded fonts')
 const spacingDoc={items:[{multiple:1},{multiple:1.5},{multiple:1.65},{multiple:3},{gap:22.1}].map(ls=>({type:'text',ls,text:'正文',size:16}))}
 for(const transcript of [true,false]){
   const file=path.join(dir,'行距'+transcript+'.docx')
   fs.writeFileSync(file,require('../docx.js').buildDocx(spacingDoc,[],{transcript}))
   const documentXml=require('child_process').execFileSync('unzip',['-p',file,'word/document.xml'],{encoding:'utf8'})
   for(const value of [240,360,396,720,668])if(!documentXml.includes('w:line="'+value+'"'))throw Error('missing line spacing '+value)
 }
 console.log('TEST Word paragraph spacing including wide')
 const repeated=saveShareFiles(target,pdf,doc)
 if(repeated.some(f=>!f.includes('(2)')))throw Error('overwrite')
 if(saveShareFiles(target,pdf,{items:[]}).length!==1)throw Error('image only')
 console.log('TEST PDF + clean Word, Markdown, repeat share, image-only fallback')
 const pages=await c.executeJavaScript(`(async()=>{const {doc,assets}=${JSON.stringify(sample)};doc.items[1].spaceBefore=1150;await renderForExport(doc,assets,{wm:{on:true,text:'图片专用',style:'tile'}});return [...document.querySelectorAll('.page')].map(p=>p.querySelector('.wm.tile span')?.textContent)})()`)
 if(pages.length<2||pages.some(t=>t!=='图片专用'))throw Error('watermark')
 const pictures=createImageFolder(dir,'图片',pages.length)
 for(let i=0;i<pages.length;i++){
   await c.executeJavaScript('window.showPage('+i+',1)')
   const png=(await c.capturePage({x:0,y:0,width:794,height:940})).toPNG()
   if(png.length<5000)throw Error('empty PNG')
   fs.writeFileSync(pictures.pagePath(i),png)
 }
 const single=createImageFolder(dir,'图片',1)
 if(path.basename(single.folder)!=='图片 (2)'||path.basename(single.pagePath(0))!=='001.png')throw Error('single or duplicate folder')
 if(fs.readdirSync(pictures.folder).sort().join(',')!=='001.png,002.png')throw Error('folder contents')
 console.log('TEST per-page PNG watermark, numbering and unique folder',pages.length)
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})

async function exerciseEditor() {
  const {S}=App, $=s=>document.querySelector(s), wait=ms=>new Promise(r=>setTimeout(r,ms))
  const check=(ok,name)=>{if(!ok)throw Error(name);console.log('TEST '+name)}
  for(let i=0;i<100&&!S.doc;i++)await wait(50)
  App.pasteAsBlock('# 标题🌻\n## 小标题\n第一段\n\n第**二**段')
  let it=S.doc.items[0]
  check(it.text==='标题🌻\n小标题\n第一段\n\n第二段'&&it.runs[0].s===36&&it.runs[2].s===30&&it.runs.at(-2).b,'Markdown')
  const ce=$('.ced'),sel=getSelection()
  const n=[...ce.childNodes].find(x=>x.textContent.includes('第一段')).firstChild
  sel.collapse(n,n.data.indexOf('第一段')+4)
  const cv=document.createElement('canvas'),dt=new DataTransfer()
  dt.items.add(new File([await new Promise(r=>cv.toBlob(r))],'a.png',{type:'image/png'}))
  ce.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))
  for(let i=0;i<100&&!S.doc.images.length;i++)await wait(30)
  let im=S.doc.images[0], tail=S.doc.items[1]
  check(im&&im.beforeId===tail.id&&it.text.endsWith('第一段')&&tail.text==='第二段'&&tail.runs[1].b,'split and retain styles')
  const top=()=>S.layout.items[tail.id].top
  check(Math.abs(top()-im.dy-im.h-16)<.1,'flow gap')
  im.h+=35;App.relayout();check(Math.abs(top()-im.dy-im.h-16)<.1,'resize reflow')
  const pressZ=shiftKey=>document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyZ',key:'z',metaKey:true,shiftKey,bubbles:true,cancelable:true}))
  pressZ(false);check(S.doc.images.length===0&&S.doc.items.length===1,'undo')
  pressZ(true);check(S.doc.images.length===1,'redo shortcut')
  im=S.doc.images[0];it=S.doc.items[0];tail=S.doc.items[1]
  await App.lockBlock(it)
  check(it.locked&&it.lines[0].sz===36,'lock')
  const chip=$('.lockchip.locked')
  function drag(el,dx,dy,altKey=false){
  el.setPointerCapture=()=>{}
  for(const [type,x,y] of [['pointerdown',0,0],['pointermove',dx,dy],['pointerup',dx,dy]])el.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,clientX:200+x*S.zoom,clientY:200+y*S.zoom,altKey,bubbles:true,cancelable:true}))
  }
  const paper=$('#paper').getBoundingClientRect()
  const hover=(x,y)=>$('#paper').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:paper.left+x*S.zoom,clientY:paper.top+y*S.zoom}))
  const row=S.layout.items[it.id].rows[2]
  check(getComputedStyle(chip).display==='none'&&getComputedStyle($('.copy-md')).display==='none','no persistent lock or MD')
  hover(600,row.y+row.h/2)
  check(chip.style.display==='none','body does not trigger lock')
  hover(Core.PAGE.w-10,row.y+row.h/2)
  check(chip.style.display==='none','right edge stays clear')
  hover(10,row.y+row.h/2)
  const topAtEntry=chip.style.top
  check(chip.style.display==='flex'&&parseInt(chip.style.left)<12,'left edge lock')
  hover(10,row.y-30)
  check(chip.style.top===topAtEntry,'stationary lock')
  chip.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
  check($('.menu .gridbtn'),'grid menu retained')
  drag(chip,0,0)
  check(getSelection().anchorNode.textContent.includes('第一段'),'unlock near row')
  check(!it.locked&&it.runs[0].s===36&&S.edEls[it.id],'unlock')
  hover(12,S.layout.items[it.id].top+28)
  check($('.lockchip.hover').style.display==='flex'&&parseInt($('.lockchip.hover').style.left)<100,'left lock')
  $('#scroller').dispatchEvent(new Event('pointerleave'))
  check($('.lockchip.hover').style.display==='none','lock hides on exit')
  App.selectImage(im.id);drag($('.imgsel'),60,35)
  drag($('.imgsel'),-58,0)
  check(Math.abs(im.x+im.w/2-Core.PAGE.w/2)<.1&&!$('.snap-guide'),'center snap')
  drag($('.imgsel'),3,0,true)
  check(Math.abs(im.x+im.w/2-Core.PAGE.w/2-3)<.1,'option')
  $('#btn-more').click()
  check($('.ticks input').value==='16','settings')
  check(document.querySelectorAll('.tb-right button').length===1&&$('.tb-right #btn-more'),'only more in top right')
  $('#btn-more').click()
  let copy=''
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{copy=t}}})
  await $('.copy-md').onclick()
  check(copy.startsWith('# 标题🌻\n## 小标题'),'markdown copy')
  await App.imgAction('crop',im)
  const oldTop=top()
  drag($('.ih.s'),0,-20)
  check(Math.abs(top()-oldTop+20)<.1,'crop reflow')
  await App.imgAction('done',im)
  await App.imgAction('float',im)
  check(!$('.float-picture'),'float toolbar')
  const dest=Core.PAGE.mx+3
  drag($('.imgsel'),dest-im.x,0)
  check(!im.beforeId&&Math.abs(im.x-Core.PAGE.mx)<.1,'page margin')
  const targetY=S.layout.items[it.id].bottom+16
  drag($('.imgsel'),0,targetY-im.dy+2)
  check(Math.abs(im.dy-targetY)<.1,'text gap')
  S.settings.stepX=40
  drag($('.imgsel'),162-im.x,0)
  check(im.x===160,'ruler snap')
  App.undo();App.undo();App.undo();App.undo()
  it=S.doc.items[0];tail=S.doc.items[1];im=S.doc.images[0]
  check(im.beforeId===tail.id&&$('.float-picture'),'restore flow')
  await App.saveNow()
  const d=await Store.load(S.doc.id)
  check(d.images[0].beforeId===tail.id&&d.items[0].runs[0].h===1,'persist')
  window.sample={doc:d,assets:S.assets}
  $('#btn-more').click()
  $('#btn-export').click()
  check(S.exportOpts.format==='png'&&$('.wmtext'),'local PNG default')
  $('.wmtext').value='图片专用';$('.wmtext').oninput()
  $('.exppop [data-v="tile"]').click()
  $('.exppop [data-v="pdf"]').click()
  check(S.exportOpts.wm.text!=='图片专用'&&S.shareOpts.format==='pdf','independent settings')
  $('.exppop [data-v="png"]').click()
  check($('.wmtext').value==='图片专用','image settings recalled')
  const calls=[]
  Store.exportPDF=async(...args)=>{calls.push(args);return {ok:true,files:['001.png','002.png']}}
  $('.expgo').click()
  await wait(50)
  check(calls[0][2]==='dialog'&&calls[0][3].format==='png','local only')
  $('#btn-more').click()
  $('#btn-export').click()
  $('.exppop [data-v="docx"]').click()
  document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyP',key:'p',metaKey:true,bubbles:true,cancelable:true}))
  await wait(50)
  check(calls[1][2]==='images'&&calls[1][3].format==='png'&&calls[1][3].wm.text==='图片专用'&&S.exportOpts.format==='docx','Cmd+P uses image folder with independent watermark')
  calls.pop()
  App.doAction('sendWechat')
  await wait(50)
  check(!$('.sharepop')&&calls.length===2,'direct shortcut without menu')
  const [payload,assets,mode,opts]=calls[1]
  check(mode==='wechat'&&opts.format==='pdf'&&payload.items.length===2&&payload.images.length===1&&Object.keys(assets).length===1,'full shared snapshot')
  $('#btn-more').click()
  $('#btn-wechat').click()
  await wait(50)
  check(calls.length===3&&calls[2][2]==='wechat'&&!$('.sharepop'),'direct share from more menu')
  await App.imgAction('del',im)
  check(top()<im.dy+im.h,'delete reflow')
  const heading=$('.heading')
  heading.value='2';heading.onchange();$('.inc').click()
  check(Store.pref('headingStyles')[2].size===31,'heading memory')
  const fresh=App.createBlockAt(800,'',true)
  document.execCommand('insertText',false,'### 手写')
  S.edEls[fresh.id].ce.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
  check(fresh.text==='手写\n'&&fresh.runs[0].h===3,'typed Markdown')
  document.execCommand('insertText',false,'正文')
  check(fresh.text==='手写\n正文'&&!fresh.runs.at(-1).h,'body reset')
  const typed=S.edEls[fresh.id].ce
  document.execCommand('insertParagraph')
  typed.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))
  for(let i=0;i<100&&!S.doc.images.length;i++)await wait(30)
  check(fresh.text.endsWith('正文')&&S.doc.items.at(-1).text===''&&S.doc.images[0]?.beforeId===S.doc.items.at(-1).id,'enter then paste')
  await App.imgAction('del',S.doc.images[0])
  const empty=App.createBlockAt(Core.PAGE.h+250,'',true)
  const original=S.layout.items[empty.id].top
  S.edEls[empty.id].ce.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))
  for(let i=0;i<100&&!S.doc.images.length;i++)await wait(30)
  const figure=S.doc.images.at(-1)
  check(Math.abs(original-figure.dy)<.1,'empty block origin')
  empty.spaceBefore=Core.PAGE.h*2-Core.PAGE.my-50-S.layout.items[S.doc.items.at(-2).id].bottom
  App.relayout()
  check(Math.abs(figure.dy-2*Core.PAGE.h-Core.PAGE.my)<.1,'page break')
}

async function checkFontButtons(){
  const {S}=App, $=s=>document.querySelector(s)
  S.doc=Core.newDoc()
  App.renderAll()
  App.pasteAsBlock('第一段正文。\n第二段正文。'.repeat(20))
  const block=S.doc.items[0]
  const closed=btn=>{
    if($('.fontpop')||btn.textContent!=='字体'||btn.childElementCount||btn.title)
      throw Error('font name or preview visible outside picker')
  }
  const choose=async(btn,key,current)=>{
    closed(btn)
    btn.click()
    const name=Core.FONTS[key].name
    const row=[...document.querySelectorAll('.fontpop .fname')].find(el=>el.textContent===name)
    if(!row?.style.fontFamily)throw Error('missing font preview')
    row.click()
    for(let i=0;i<100&&current()!==key;i++)await new Promise(r=>setTimeout(r,20))
    if(current()!==key)throw Error('font change failed')
    closed(btn)
    btn.click()
    if($('.fontpop .on .fname')?.textContent!==name)throw Error('font selection not retained')
    btn.click()
    closed(btn)
  }
  await choose(S.edEls[block.id].fontBtn,'serif',()=>block.font)
  const next=App.createBlockAt(S.layout.contentBottom+28,'',true)
  if(next.font!=='serif')throw Error('new block lost font')
  await choose(S.edEls[next.id].fontBtn,'smiley',()=>next.font)
  App.setTool('note')
  await choose($('#options .fontbtn'),'kai',()=>S.cfg.note.f)
  console.log('TEST font names only in open picker for text, new blocks and annotations')
}

async function checkSpacing(){
  const {S}=App, $=s=>document.querySelector(s)
  const check=(ok,name)=>{if(!ok)throw Error(name);console.log('TEST '+name)}
  S.doc=Core.newDoc()
  S.doc.margin='narrow'
  App.renderAll()
  App.setTool('text')
  const it=App.createBlockAt(80,'甲乙丙\n第二行\n第三行',true)
  const editor=()=>S.edEls[it.id]
  const pitch=()=>{
    const text=editor().ce.firstChild.firstChild
    const range=document.createRange()
    const y=i=>{range.setStart(text,i);range.setEnd(text,i+1);return range.getBoundingClientRect().top/S.zoom}
    return y(4)-y(0)
  }
  const open=()=>editor().lsBtn.click()
  const select=label=>[...document.querySelectorAll('.lspop button')].find(b=>b.firstChild.textContent===label).click()
  check(it.ls.multiple===1&&editor().lsBtn.textContent==='1.0','default line spacing')
  for(const n of [1,1.5,2,2.5,3]){
    open();select(n.toFixed(1))
    check(Math.abs(pitch()-it.size*1.4*n)<0.1,'editor spacing '+n)
  }
  open()
  $('.ls-custom input').value='1.65'
  $('.ls-custom').requestSubmit()
  const before=pitch()
  check(it.ls.multiple===1.65&&Math.abs(before-it.size*1.4*1.65)<0.1,'custom multiplier')
  await App.lockBlock(it)
  const rows=()=>S.layout.items[it.id].rows
  check(Math.abs(rows()[1].y-rows()[0].y-before)<0.1,'custom pitch unchanged on lock')
  const menu=()=>{
    S.chips[it.id+':L'].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
    $('.menu .lsbtn').click()
  }
  menu()
  check($('.lspop button').textContent==='1.0默认','single marked default')
  check([...document.querySelectorAll('.lspop button')].some(b=>b.textContent==='宽'),'wide label only')
  select('宽')
  check(Math.abs(rows()[1].y-rows()[0].y-rows()[0].h-22.1)<0.01,'wide reserves one annotation line')
  const wide=rows()[1].y-rows()[0].y
  App.setTool('hl')
  const page=$('#paper').getBoundingClientRect()
  const bottom=rows()[0].y+rows()[0].h
  $('#overlay').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:page.left+180*S.zoom,clientY:page.top+(bottom+4)*S.zoom}))
  const note=S.doc.notes.at(-1)
  check(note&&Math.abs(Core.noteTop(S.layout,note)-bottom)<0.02,'annotation centered in wide gap')
  document.activeElement.blur()
  S.chips[it.id+':L'].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
  $('.menu .unlock').click()
  check(Math.abs(pitch()-wide)<0.1,'wide pitch unchanged on unlock')
  const next=App.createBlockAt(300,'新的段落',true)
  check(next.ls.gap===22.1,'remember wide for new text')
  const legacy={...next,ls:2.4}
  Core.lockBlockData(legacy)
  check(Math.abs(Core.rowGap(legacy,0)-legacy.size)<0.01,'legacy spacing unchanged')
  open();select('1.0')
  check(it.ls.multiple===1&&next.ls.gap===22.1,'reset to default leaves other blocks intact')
  App.pasteAsBlock('# 大标题\n第一段正文\n第二段正文\n## 二级标题\n最后一行')
  const mixed=S.doc.items.at(-1)
  const height=S.editH[mixed.id]
  await App.lockBlock(mixed)
  const rect=S.layout.items[mixed.id]
  check(Math.abs(rect.bottom-rect.top-height)<1.1,'mixed headings and body keep height')
  const long=App.createBlockAt(Core.PAGE.h+80,'这是一段用于检验连续中文自动折行的文字。'.repeat(22),true)
  const longH=S.editH[long.id]
  await App.lockBlock(long)
  const box=S.layout.items[long.id]
  check(Math.abs(box.bottom-box.top-longH)<1.1,'wrapped Chinese text keeps height')
}

async function checkScenes(){
 const btn=document.querySelector('.sc-remove')
 const make=id=>({id,name:id,url:'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=',type:'image'})
 let items=['a','b','c'].map(make)
 window.api={
  sceneChoose:async()=>({added:['b'],scenes:items}),
  sceneRemove:async()=>null,
  sceneList:async()=>items,
 }
 const check=(ok,msg)=>{if(!ok)throw Error(msg);console.log('TEST '+msg)}
 const current=()=>document.querySelector('.sc-item.on')?.dataset.id
 const add=()=>document.querySelector('.sc-add').onclick()
 await add()
 await btn.onclick()
 check(current()==='b'&&!btn.disabled,'cancel keeps scene')
 window.api.sceneRemove=async id=>items=items.filter(x=>x.id!==id)
 await btn.onclick()
 check(current()==='c'&&Store.pref('scenes').order.join()==='a,c','remove middle and select next')
 await btn.onclick()
 check(current()==='a','remove last and select previous')
 await btn.onclick()
 check(btn.disabled&&!current()&&!Store.pref('scenes').order.length,'empty scene library')
 items=[make('b')]
 await add()
 check(current()==='b'&&!btn.disabled,'add after empty')
}

async function checkSceneOrder(c){
 await c.executeJavaScript(`(async()=>{
  const scenes=['b','movie','photo'].map(id=>({id,name:id,type:id==='movie'?'video':'image',url:'data:,'}))
  window.api.sceneList=async()=>scenes
  window.Float.show('scenes')
  await Promise.resolve()
  document.querySelector('.sc-list').classList.add('on')
 })()`)
 const wait=ms=>new Promise(r=>setTimeout(r,ms))
 await wait(100)
 const cards=await c.executeJavaScript(`[...document.querySelectorAll('.sc-item')].map(b=>{
  const r=b.getBoundingClientRect()
  return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}
 })`)
 const move=async(from,x,order)=>{
  const y=cards[from].y
  c.sendInputEvent({type:'mouseMove',...cards[from]})
  c.sendInputEvent({type:'mouseDown',...cards[from],button:'left',clickCount:1})
  await wait(30)
  c.sendInputEvent({type:'mouseMove',x,y,modifiers:['leftButtonDown']})
  await wait(50)
  c.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1})
  await wait(40)
  const state=await c.executeJavaScript("Store.pref('scenes')")
  if(state.current!=='b'||state.order.join()!==order)throw Error('scene drag '+JSON.stringify({cards,state,order}))
  console.log('TEST mixed scene drag',order)
 }
 await move(1,cards[0].x-20,'movie,b,photo')
 await move(2,Math.round((cards[0].x+cards[1].x)/2),'movie,photo,b')
 await move(0,cards[2].x+50,'photo,b,movie')
 await c.executeJavaScript("Float.hide('scenes');Float.show('scenes')")
 await wait(50)
 const order=await c.executeJavaScript("[...document.querySelectorAll('.sc-item')].map(b=>b.dataset.id).join()")
 if(order!=='photo,b,movie')throw Error('scene order after reopen '+order)
 console.log('TEST scene order after reopen')
}
