'use strict';
const {Plugin,ItemView,Modal,Menu,Notice,TFolder,TFile,FuzzySuggestModal,setIcon}=require('obsidian');
const TYPE='zhitu-vault-map', STEP=24;
const folder=f=>f instanceof TFolder;
const eligible=f=>folder(f)||(f instanceof TFile&&f.extension.toLowerCase()==='md');
const title=f=>folder(f)?f.name:f.basename;
const join=(f,n)=>f.path==='/'?n:f.path+'/'+n;
const within=(a,b)=>a===b||b==='/'||a.startsWith(b+'/');
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
function children(f){
  return f.children.filter(eligible).sort((a,b)=>Number(folder(b))-Number(folder(a))||collator.compare(a.name,b.name));
}
function assertName(vault,dir,raw,asFolder,old){
  let name=raw.trim();
  if(!asFolder)name=name.replace(/\.md$/i,'').trim();
  if(!name||/^[.]|[.]$|[\\/:*?"<>|#^\[\]\x00-\x1f]/.test(name))throw Error('请填写有效名称，避免首尾句点、路径符号和双链特殊字符。');
  const leaf=name+(asFolder?'':'.md');
  const key=s=>s.normalize('NFC').toLowerCase();
  if(dir.children.some(c=>c!==old&&key(c.name)===key(leaf)))throw Error('这个位置已有同名项目，请换个名称。');
  const path=join(dir,leaf);
  const existing=vault.getAbstractFileByPath(path);
  if(existing&&existing!==old)throw Error('目标已存在，不会覆盖。');
  return path;
}
function canMove(item,dir){
  return !!item.parent&&folder(dir)&&item.parent!==dir&&!within(dir.path,item.path);
}
function button(p,icon,text,tip,fn,cls=''){
  const b=p.createEl('button',{cls:'zt-btn '+cls,attr:{type:'button','aria-label':tip,title:tip}});
  if(icon)setIcon(b.createSpan({cls:'zt-i'}),icon);
  if(text)b.createSpan({text});
  b.onclick=ev=>{ev.stopPropagation();fn(ev)};
  return b;
}
class Prompt extends Modal{
  constructor(app,heading,desc,initial,verb,action){
    super(app);Object.assign(this,{heading,desc,initial,verb,action});
  }
  onOpen(){
    this.setTitle(this.heading);
    const p=this.contentEl;p.addClass('zt-dialog');
    p.createDiv({cls:'zt-detail',text:this.desc});
    const form=p.createEl('form');
    if(this.initial!==null){
      this.field=form.createEl('input',{type:'text',value:this.initial,placeholder:'请输入名称'});
      this.field.value=this.initial;
      this.field.onkeydown=e=>{if(e.isComposing&&e.key==='Enter')e.stopPropagation()};
    }
    const msg=form.createDiv({cls:'zt-error',attr:{role:'alert'}});
    const row=form.createDiv({cls:'modal-button-container'});
    const cancel=row.createEl('button',{text:'取消',attr:{type:'button'}});
    cancel.onclick=()=>this.close();
    const ok=row.createEl('button',{text:this.verb,cls:'mod-cta',attr:{type:'submit'}});
    form.onsubmit=async e=>{
      e.preventDefault();if(ok.disabled)return;
      ok.disabled=true;msg.empty();
      try{await this.action(this.field?.value);this.close()}
      catch(e){msg.setText(e.message||String(e));ok.disabled=false;}
    };
    if(this.field){this.field.focus();this.field.select()}else cancel.focus();
  }
  onClose(){this.contentEl.empty()}
}
class Picker extends FuzzySuggestModal{
  constructor(app,list,placeholder,choose){
    super(app);this.items=list;this.choose=choose;this.setPlaceholder(placeholder);
  }
  getItems(){return this.items}
  getItemText(f){return f.path==='/'?this.app.vault.getName():f.path}
  renderSuggestion(match,el){
    const f=match.item;
    const row=el.createDiv({cls:'zt-suggestion'});
    setIcon(row.createSpan({cls:'zt-i'}),folder(f)?'folder':'file-text');
    const col=row.createDiv();
    col.createDiv({text:f.path==='/'?this.app.vault.getName():title(f)});
    col.createDiv({cls:'zt-detail',text:f.parent?.path||'根目录'});
  }
  onChooseItem(f){this.choose(f)}
}
// Each subtree occupies a vertical interval. Braces and curves share the same anchors.
function layout(root,expanded,limits){
  const nodes=[],edges=[];
  function walk(f,x,y,depth,color){
    const list=folder(f)?children(f):[];
    const width=depth===0?204:Math.min(358,Math.max(folder(f)?200:165,
      68+(folder(f)?52:0)+Array.from(title(f)).reduce((w,c)=>w+(c.charCodeAt(0)>255?14:8),0)));
    const h=depth===0?54:folder(f)?42:36;
    const n={f,x,y,w:width,h,depth,color,count:list.length,sub:[]};
    nodes.push(n);
    if(list.length&&expanded.has(f.path)){
      const limit=limits.get(f.path)||STEP;
      const start=x+width+72;
      let top=y;
      for(const [i,child] of list.slice(0,limit).entries()){
        const sub=walk(child,start,top,depth+1,depth?color:i%6);
        top+=sub.span+(depth?10:13);n.sub.push(sub);
      }
      if(limit<list.length){
        const more={more:list.length-limit,f,x:start,y:top,w:160,h:32,color,depth:depth+1,sub:[]};
        nodes.push(more);n.sub.push(more);top+=32+(depth?10:13);
      }
      const middle=o=>o.y+o.h/2;
      n.span=Math.max(h,top-y-(depth?10:13));
      n.y=Math.max(y,(middle(n.sub[0])+middle(n.sub.at(-1))-h)/2);
      if(n.sub.length===1)n.sub[0].y=n.y+(h-n.sub[0].h)/2;
      edges.push(n);
    }else n.span=h;
    return n;
  }
  const base=walk(root,0,0,0,0);
  return {nodes,edges,base,width:nodes.reduce((a,n)=>Math.max(a,n.x+n.w),0),height:base.span};
}
function lines(n,brace){
  const x=n.x+n.w,y=n.y+n.h/2,m=x+34;
  const first=n.sub[0],last=n.sub.at(-1),a=first.y+first.h/2,b=last.y+last.h/2;
  if(!brace||n.sub.length===1)return n.sub.map(q=>['M'+x+' '+y+' C'+(x+44)+' '+y+' '+(q.x-44)+' '+(q.y+q.h/2)+' '+q.x+' '+(q.y+q.h/2),q.color]);
  const r=Math.min(13,(b-a)/4);
  const d='M'+x+' '+y+' H'+(m-r)+' M'+(m+r)+' '+a+' Q'+m+' '+a+' '+m+' '+(a+r)+' V'+(y-r)+' Q'+m+' '+y+' '+(m-r)+' '+y+' Q'+m+' '+y+' '+m+' '+(y+r)+' V'+(b-r)+' Q'+m+' '+b+' '+(m+r)+' '+b;
  return [[d,n.depth?n.color:-1],...n.sub.map(q=>['M'+(q===first||q===last?m+r:m)+' '+(q.y+q.h/2)+' H'+q.x,q.color])];
}
class MapView extends ItemView{
  constructor(leaf,plugin){
    super(leaf);this.plugin=plugin;this.v=this.app.vault;
    this.root=this.v.getRoot();this.sel=this.root;this.mode=plugin.pref.mode||'brace';
    this.expanded=new Set([this.root.path]);this.limits=new Map();this.z=1;this.x=0;this.y=0;
  }
  getViewType(){return TYPE}
  getDisplayText(){return '枝图'}
  getIcon(){return 'network'}
  name(f){return f===this.v.getRoot()?this.v.getName():title(f)}
  valid(f){return !!f&&(f===this.v.getRoot()||this.v.getAbstractFileByPath(f.path)===f)}
  async onOpen(){
    const p=this.contentEl;p.empty();p.addClass('zt-map');this.alive=true;
    const bar=p.createDiv({cls:'zt-bar'});
    button(bar,'house','','返回整个笔记库',()=>this.focusDir(this.v.getRoot()));
    this.up=button(bar,'arrow-up','','聚焦上一级文件夹',()=>this.focusDir(this.root.parent));
    this.findBtn=button(bar,'search','搜索定位','搜索所有文件夹和笔记',()=>this.search(),'zt-search');
    const seg=bar.createDiv({cls:'zt-seg'});
    this.brace=button(seg,'braces','括号图','括号图',()=>this.styleMap('brace'));
    this.tree=button(seg,'git-fork','树形图','树形图',()=>this.styleMap('tree'));
    bar.createDiv({cls:'zt-spacer'});
    button(bar,'folder-plus','新建文件夹','在选中位置新建文件夹',()=>this.edit(this.sel,'folder'));
    button(bar,'file-plus-2','新建笔记','在选中位置新建 Markdown 笔记',()=>this.edit(this.sel,'note'),'zt-primary');
    const crumb=p.createDiv({cls:'zt-crumb'});
    this.breadcrumb=crumb.createDiv({cls:'zt-crumbs'});
    this.count=crumb.createSpan({cls:'zt-count'});
    this.stage=p.createDiv({cls:'zt-stage',attr:{tabindex:'0','aria-label':'枝图画布'}});
    this.world=this.stage.createDiv({cls:'zt-world'});
    const footer=p.createDiv({cls:'zt-foot'});
    this.info=footer.createSpan({cls:'zt-info'});
    const controls=footer.createDiv({cls:'zt-zoom'});
    button(controls,'fold-horizontal','','收起至第一层',()=>this.focusDir(this.root));
    button(controls,'minus','','缩小',()=>this.zoom(.85));
    this.ratio=button(controls,'','100%','恢复原始大小',()=>this.zoom(1/this.z));
    button(controls,'plus','','放大',()=>this.zoom(1/.85));
    button(controls,'maximize','','适应窗口',()=>this.fit());
    this.stage.onwheel=e=>{
      e.preventDefault();
      const r=this.stage.getBoundingClientRect(),k=e.deltaMode?16:1;
      if(e.ctrlKey||e.metaKey)this.zoom(Math.exp(-e.deltaY*k*.009),e.clientX-r.left,e.clientY-r.top);
      else{this.x-=k*(e.shiftKey?e.deltaY:e.deltaX);this.y-=k*(e.shiftKey?0:e.deltaY);this.transform()}
    };
    this.stage.onpointerdown=e=>{
      if(e.button!==0||e.target.closest('button'))return;
      const dx=e.clientX-this.x,dy=e.clientY-this.y;
      this.stage.setPointerCapture(e.pointerId);this.stage.addClass('is-panning');
      this.stage.onpointermove=ev=>{this.x=ev.clientX-dx;this.y=ev.clientY-dy;this.transform()};
    };
    this.stage.onlostpointercapture=()=>{this.stage.onpointermove=null;this.stage.removeClass('is-panning')};
    this.stage.onkeydown=e=>{
      if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
      if(e.key==='F2'&&this.sel.parent){e.preventDefault();this.edit(this.sel,'rename')}
      if(e.key==='/'||e.key==='f'){e.preventDefault();this.search()}
    };
    for(const event of ['create','delete','rename'])this.registerEvent(this.v.on(event,(file,old)=>{
      if(event==='rename'&&old){
        const remap=p=>within(p,old)?file.path+p.slice(old.length):p;
        this.expanded=new Set(Array.from(this.expanded,remap));
        this.limits=new Map([...this.limits].map(([p,l])=>[remap(p),l]));
      }
      clearTimeout(this.timer);this.timer=setTimeout(()=>{if(this.alive)this.draw()},120);
    }));
    this.draw();this.fit();
    const observer=new ResizeObserver(()=>{if(this.alive&&this.needsFit)this.fit()});
    observer.observe(this.stage);this.register(()=>observer.disconnect());
  }
  async onClose(){this.alive=false;clearTimeout(this.timer);this.contentEl.empty();this.contentEl.removeClass('zt-map')}
  styleMap(mode){
    this.mode=mode;this.plugin.pref.mode=mode;void this.plugin.saveData(this.plugin.pref);this.draw();
  }
  transform(){
    this.world.style.transform='translate('+this.x+'px,'+this.y+'px) scale('+this.z+')';
    this.ratio.textContent=Math.round(this.z*100)+'%';
  }
  zoom(k,x=this.stage.clientWidth/2,y=this.stage.clientHeight/2){
    const z=Math.min(2.2,Math.max(.1,this.z*k));
    this.x=x-(x-this.x)*z/this.z;this.y=y-(y-this.y)*z/this.z;this.z=z;this.transform();
  }
  fit(){
    const w=this.stage.clientWidth,h=this.stage.clientHeight;
    if(!w||!h){this.needsFit=true;return}
    this.needsFit=false;
    this.z=Math.max(.1,Math.min(1.05,(w-64)/this.graph.width,(h-46)/this.graph.height));
    this.x=(w-this.graph.width*this.z)/2;this.y=(h-this.graph.height*this.z)/2;this.transform();
  }
  focusDir(f){
    if(!folder(f)||!this.valid(f))return;
    this.root=this.sel=f;this.expanded=new Set([f.path]);this.limits.clear();this.draw();
    if(this.graph.height>this.stage.clientHeight*1.6)this.center(f);else this.fit();
  }
  center(f){
    const n=this.pos.get(f);if(!n)return;
    const w=this.stage.clientWidth,h=this.stage.clientHeight;
    this.z=Math.max(.72,Math.min(1,(w-40)/(n.w+100)));
    this.x=(n.f===this.root?36:(w-n.w*this.z)/2)-n.x*this.z;
    this.y=h/2-(n.y+n.h/2)*this.z;this.transform();
  }
  select(f){
    this.sel=f;
    for(const [item,el] of this.buttons)el.classList.toggle('is-picked',item===f);
    this.breadcrumb.empty();const chain=[];
    for(let a=f;a;a=a.parent)chain.unshift(a);
    chain.forEach((item,i)=>{
      if(i)this.breadcrumb.createSpan({text:'›'});
      if(folder(item))button(this.breadcrumb,'',this.name(item),'聚焦此文件夹',()=>this.focusDir(item));
      else this.breadcrumb.createSpan({text:title(item)});
    });
    this.breadcrumb.scrollLeft=this.breadcrumb.scrollWidth;
    this.info.setText('单击展开或打开 · 右键管理 · 拖动空白平移 · ⌘ 滚动缩放');
  }
  draw(){
    if(!this.alive)return;
    if(!this.valid(this.root)){this.root=this.v.getRoot();this.expanded.add(this.root.path)}
    this.graph=layout(this.root,this.expanded,this.limits);
    this.world.empty();this.pos=new Map();this.buttons=new Map();
    this.brace.classList.toggle('is-active',this.mode==='brace');
    this.tree.classList.toggle('is-active',this.mode==='tree');
    this.up.disabled=!this.root.parent;
    const ns='http://www.w3.org/2000/svg',doc=this.world.ownerDocument,svg=doc.createElementNS(ns,'svg');
    svg.setAttribute('width',String(this.graph.width));svg.setAttribute('height',String(this.graph.height));
    this.world.appendChild(svg);
    for(const parent of this.graph.edges)for(const [d,c] of lines(parent,this.mode==='brace')){
      const path=doc.createElementNS(ns,'path');path.setAttribute('d',d);
      path.setAttribute('stroke',c<0?'var(--text-faint)':'var(--zt-'+c+')');svg.appendChild(path);
    }
    for(const n of this.graph.nodes)this.node(n);
    this.count.setText(this.buttons.size+' 个节点');
    this.select(this.pos.has(this.sel)?this.sel:this.root);this.transform();
  }
  node(n){
    const f=n.f,isDir=folder(f),open=this.expanded.has(f.path);
    const el=this.world.createEl('button',{cls:'zt-node '+(n.more?'zt-more':!n.depth?'zt-root':isDir?'zt-folder':'zt-note'),attr:{type:'button'}});
    Object.assign(el.style,{left:n.x+'px',top:n.y+'px',width:n.w+'px',height:n.h+'px'});
    el.style.setProperty('--branch','var(--zt-'+n.color+')');
    if(n.more){
      el.setText('再显示 '+Math.min(STEP,n.more)+' 项 · 剩余 '+n.more);
      el.onclick=()=>{
        this.limits.set(f.path,(this.limits.get(f.path)||STEP)+STEP);
        this.draw();
        const next=this.graph.nodes.find(a=>a.x===n.x&&a.y>=n.y&&!a.more);
        if(next)this.center(next.f);
      };return;
    }
    this.pos.set(f,n);this.buttons.set(f,el);
    el.title=(f.path==='/'?this.name(f):f.path)+(isDir?'\n单击展开或折叠，右键聚焦或管理':'\n单击打开，右键管理');
    setIcon(el.createSpan({cls:'zt-i'}),n.depth===0?'library':isDir?open?'folder-open':'folder':'file-text');
    el.createSpan({cls:'zt-label',text:this.name(f)});
    if(isDir){
      el.createSpan({cls:'zt-num',text:String(n.count)});
      if(n.count)setIcon(el.createSpan({cls:'zt-i zt-caret'}),open?'chevron-down':'chevron-right');
      el.setAttribute('aria-expanded',String(open));
    }
    el.onclick=e=>{
      this.select(f);
      if(!isDir){this.openFile(f,e.shiftKey);return}
      if(e.metaKey||e.ctrlKey){this.focusDir(f);return}
      if(!n.count){new Notice('空文件夹，可从上方新建笔记或文件夹');return}
      if(open)this.expanded.delete(f.path);else this.expanded.add(f.path);
      this.draw();const after=this.pos.get(f);
      this.y+=(n.y-after.y)*this.z;
      const right=(n.x+n.w+(open?0:72+Math.max(...after.sub.map(a=>a.w))))*this.z+this.x;
      this.x-=Math.max(0,right-this.stage.clientWidth+24);
      this.transform();this.stage.focus({preventScroll:true});
    };
    el.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();this.select(f);this.menu(f,e)};
    if(f.parent){
      el.draggable=true;
      el.ondragstart=e=>{
        this.dragged=f;e.dataTransfer.effectAllowed='move';
        e.dataTransfer.setData('application/x-zhitu-node',f.path);el.addClass('zt-drag');
      };
      el.ondragend=()=>{this.dragged=null;el.removeClass('zt-drag');this.world.querySelectorAll('.zt-over').forEach(x=>x.removeClass('zt-over'))};
    }
    if(isDir){
      el.ondragover=e=>{
        if(this.dragged&&canMove(this.dragged,f)){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';el.addClass('zt-over')}
      };
      el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.removeClass('zt-over')};
      el.ondrop=e=>{
        e.preventDefault();e.stopPropagation();el.removeClass('zt-over');
        const item=this.dragged;this.dragged=null;
        if(item&&canMove(item,f))this.move(item,f);
      };
    }
  }
  async openFile(f,split=false){
    try{
      if(!this.valid(f))throw Error('笔记已被移走或删除');
      const leaf=split?this.app.workspace.getLeaf('split','vertical'):this.app.workspace.getLeaf('tab');
      await leaf.openFile(f,{active:true});
    }catch(e){new Notice('打开失败：'+e.message)}
  }
  menu(f,e){
    const m=new Menu();
    const add=(label,icon,run)=>m.addItem(i=>i.setTitle(label).setIcon(icon).onClick(run));
    if(folder(f))add('聚焦此文件夹','scan',()=>this.focusDir(f));
    else{
      add('打开笔记','file-text',()=>this.openFile(f));
      add('在右侧打开','columns-2',()=>this.openFile(f,true));
    }
    m.addSeparator();
    add('新建笔记','file-plus-2',()=>this.edit(f,'note'));
    add('新建文件夹','folder-plus',()=>this.edit(f,'folder'));
    if(f.parent){
      m.addSeparator();
      add('重命名','pencil',()=>this.edit(f,'rename'));
      add('移动到…','folder-input',()=>this.pickDir(f));
    }
    m.showAtMouseEvent(e);
  }
  reveal(f){
    if(!this.alive||!this.valid(f))return;
    if(!within(f.path,this.root.path))this.root=this.v.getRoot();
    for(let a=f;a!==this.root&&a.parent;a=a.parent){
      const dir=a.parent;
      this.expanded.add(dir.path);
      const i=children(dir).indexOf(a);
      if(i>=(this.limits.get(dir.path)||STEP))this.limits.set(dir.path,i+1);
    }
    this.sel=f;this.draw();this.center(f);
  }
  search(){
    new Picker(this.app,this.v.getAllLoadedFiles().filter(eligible),'输入笔记名或文件夹名，回车定位',f=>this.reveal(f)).open();
  }
  pickDir(f){
    const dirs=[...new Set([this.v.getRoot(),...this.v.getAllLoadedFiles().filter(folder)])].filter(d=>canMove(f,d));
    if(!dirs.length){new Notice('没有其他可用的目标文件夹');return}
    new Picker(this.app,dirs,'选择目标文件夹',d=>this.move(f,d)).open();
  }
  move(f,d){
    if(!canMove(f,d))return;
    const source=f.path,target=join(d,f.name);
    new Prompt(this.app,'确认移动'+(folder(f)?'文件夹':'笔记'),'从  '+source+'\n到  '+target+(folder(f)?'\n文件夹内的所有内容也会一起移动。':''),null,'确认移动',async()=>{
      if(!this.valid(f)||!this.valid(d)||f.path!==source||join(d,f.name)!==target||!canMove(f,d))throw Error('路径已变化，请重新选择。');
      if(this.v.getAbstractFileByPath(target)||d.children.some(c=>c.name.normalize('NFC').toLowerCase()===f.name.normalize('NFC').toLowerCase()))throw Error('目标已有同名项目，未移动。');
      await this.app.fileManager.renameFile(f,target);this.reveal(f);new Notice('已移至 '+target);
    }).open();
  }
  edit(f,kind){
    const rename=kind==='rename',dir=rename?f.parent:folder(f)?f:f.parent,isDir=rename?folder(f):kind==='folder';
    if(!dir||!this.valid(f))return;
    const original=f.path,base=dir.path;
    const heading=(rename?'重命名':'新建')+(isDir?'文件夹':'笔记');
    new Prompt(this.app,heading,(rename?'原路径  '+original:'所在文件夹  '+base),rename?title(f):'',rename?'保存':'创建',async raw=>{
      if(!this.valid(dir)||dir.path!==base||!this.valid(f)||f.path!==original)throw Error('路径已变化，请重新操作。');
      const path=assertName(this.v,dir,raw,isDir,rename?f:null);
      if(rename){
        if(path===original)return;
        await this.app.fileManager.renameFile(f,path);this.reveal(f);
      }else{
        const added=isDir?await this.v.createFolder(path):await this.v.create(path,'');
        this.reveal(added);if(!isDir)await this.openFile(added);
      }
    }).open();
  }
}
// Only intercept plain Escape in a Markdown pane with a map already open.
function wantsMap(e,view){
  if(e.key!=='Escape'||e.repeat||e.defaultPrevented||e.isComposing||e.keyCode===229||
     e.metaKey||e.altKey||e.ctrlKey||e.shiftKey||view?.getViewType()!=='markdown')return false;
  const target=e.target,doc=target.ownerDocument;
  if(!doc||doc.fullscreenElement)return false;
  if(target!==doc.body&&target!==doc.documentElement&&!view.containerEl.contains(target))return false;
  if(target.closest('input,textarea,select,button,[role="textbox"]:not(.cm-content),.inline-title,.metadata-container,.cm-panels,.document-search-container,.cm-vimMode,.cm-vim-panel'))return false;
  if(target.isContentEditable&&!target.closest('.cm-content'))return false;
  if(doc.getSelection()?.isCollapsed===false||view.editor?.somethingSelected?.())return false;
  const floating='.modal-container,.suggestion-container,.menu,.popover,.prompt,.cm-tooltip-autocomplete,.cm-search,.document-search-container,[role="dialog"],[role="listbox"]';
  return !Array.from(doc.querySelectorAll(floating)).some(el=>el.getClientRects().length>0);
}
class Zhitu extends Plugin{
  async onload(){
    this.pref=(await this.loadData())||{};
    this.registerView(TYPE,leaf=>new MapView(leaf,this));
    const listen=doc=>this.registerDomEvent(doc,'keydown',e=>{
      const ws=this.app.workspace;
      if(!wantsMap(e,ws.activeLeaf?.view))return;
      const dest=ws.getLeavesOfType(TYPE)[0];
      if(!dest)return;
      e.preventDefault();
      e.stopPropagation();
      void this.showMap(dest);
    },true);
    listen(document);
    this.registerEvent(this.app.workspace.on('window-open',(_,win)=>listen(win.document)));
    this.addRibbonIcon('network','打开枝图',()=>this.activate());
    this.addCommand({id:'open',name:'打开文件夹思维导图',callback:()=>this.activate()});
    this.addCommand({id:'locate',name:'定位当前笔记',checkCallback:checking=>{
      const f=this.app.workspace.getActiveFile();
      if(!f||!eligible(f))return false;
      if(!checking)void this.activate(f);
      return true;
    }});
    this.registerEvent(this.app.workspace.on('file-menu',(menu,f)=>{
      if(eligible(f))menu.addItem(i=>i.setTitle(folder(f)?'在枝图中聚焦':'在枝图中定位').setIcon('network').onClick(()=>this.activate(f)));
    }));
  }
  async showMap(leaf){
    const ws=this.app.workspace;
    await ws.revealLeaf(leaf);
    ws.setActiveLeaf(leaf,{focus:true});
    leaf.view.stage?.focus({preventScroll:true});
  }
  async activate(f){
    const ws=this.app.workspace;
    let leaf=ws.getLeavesOfType(TYPE)[0];
    if(!leaf){leaf=ws.getLeaf('tab');await leaf.setViewState({type:TYPE,active:true})}
    await this.showMap(leaf);
    if(leaf.view instanceof MapView&&f){
      if(folder(f))leaf.view.focusDir(f);else leaf.view.reveal(f);
    }
  }
}
module.exports=Zhitu;
