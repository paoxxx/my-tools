'use strict';
const { Plugin, PluginSettingTab, Setting, Notice, TFolder } = require('obsidian');

const palettes = {
  morandi: ['#819FBA','#B78E91','#99A78B','#C5A17F','#9D95BA','#73A7A3','#C28F78','#9098AC'],
  rainbow: ['#343744','#DB3646','#F25031','#FB8425','#FFCA30','#8AD34E','#00BF79','#1DBAD0','#5080F5','#9564DB','#E35D91'],
  sea: ['#497EAD','#4DA9BC','#5DB99F','#7394C5','#797EB3','#65A6A4'],
  tea: ['#8CA46C','#CFAB68','#BA7760','#759791','#A59070','#AC8596']
};
const defaults = {palette:'morandi',custom:palettes.morandi, strength:78, direction:'down',
  guides:true, line:2, gap:3, numbers:'auto', drag:true};
const clamp = n => Math.max(0, Math.min(1,n));
const rgb = hex => hex.slice(1).match(/../g).map(x=>parseInt(x,16));
const blend = (a,b,t) => a.map((v,i)=>Math.round(v+(b[i]-v)*clamp(t)));
const css = a => 'rgb('+a.join(',')+')';
const ink = a => a.reduce((s,v,i)=>{
  let x=v/255;
  return s+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
},0)>.179?'#10131a':'#ffffff';
const valid = x => Array.isArray(x) && x.length>0 && x.length<=64 && x.every(c=>/^#[a-f0-9]{6}$/i.test(c));
function options(base, changes){
  for(const [k,v] of Object.entries(changes)){
    const choices = {palette:[...Object.keys(palettes),'custom'],direction:['down','up','flat'],numbers:['auto','all','off']};
    const limits={strength:[10,100],line:[1,5],gap:[0,10]};
    const ok = Object.hasOwn(choices,k)?choices[k].includes(v):
      Object.hasOwn(limits,k)?Number.isInteger(v)&&v>=limits[k][0]&&v<=limits[k][1]:
      k==='custom'?valid(v):['drag','guides'].includes(k)&&typeof v==='boolean';
    if(!ok) throw Error('无效的彩序选项 '+k);
  }
  return structuredClone({...base,...changes});
}
function sorted(items,order){
  if(!order?.length) return items;
  const rank = new Map(order.map((p,i)=>[p,i]));
  return [...items].sort((a,b)=>(rank.get(a.file.path)??Infinity)-(rank.get(b.file.path)??Infinity));
}
const rowSelector='.nav-folder-title[data-path], .nav-file-title[data-path]';
module.exports = class ChromaTree extends Plugin {
  async onload(){
    const data = await this.loadData() || {};
    this.config = options(defaults,data.config||{});
    this.orders = new Map(data.orders||[]);
    this.views = new Map();
    this.queue=Promise.resolve();
    this.live=true;
    this.api=Object.freeze({
      settings:()=>structuredClone(this.config),
      configure:changes=>this.configure(changes),
      list:(folder='/')=>this.list(folder),
      setOrder:(folder,paths)=>this.setOrder(folder,paths),
      move:(path,target,side='before')=>this.move(path,target,side),
      reset:(folder='/')=>this.reset(folder)
    });
    this.addSettingTab(new Panel(this.app,this));
    this.addCommand({id:'toggle-drag',name:'开启或关闭拖拽排序',callback:()=>{
      this.configure({drag:!this.config.drag});
      new Notice('彩序拖拽排序已'+(this.config.drag?'开启':'关闭'));
    }});
    this.addCommand({id:'cycle',name:'切换配色',callback:()=>{
      const names=Object.keys(labels);
      this.configure({palette:names[(names.indexOf(this.config.palette)+1)%names.length]});
      new Notice(labels[this.config.palette]);
    }});
    const {vault,workspace}=this.app;
    this.registerEvent(vault.on('rename',(file,old)=>this.changePath(old,file.path)));
    this.registerEvent(vault.on('delete',file=>this.changePath(file.path,null)));
    this.registerEvent(workspace.on('layout-change',()=>this.sync()));
    workspace.onLayoutReady(()=>this.sync());
  }
  save(){
    this.queue=this.queue.then(()=>this.saveData({config:this.config,orders:[...this.orders]}))
      .catch(e=>{console.error(e);new Notice('彩序保存失败，请检查库的写入权限');throw e});
    const current=this.queue;
    this.queue=current.catch(()=>{});
    return current;
  }
  configure(changes){
    this.config=options(this.config,changes);
    this.clearDrag();
    this.refresh(false);
    return this.save();
  }
  folder(path){
    const f=path==='/'?this.app.vault.getRoot():this.app.vault.getAbstractFileByPath(path);
    if(!(f instanceof TFolder)) throw Error('找不到文件夹 '+path);
    return f;
  }
  list(path='/'){
    const f=this.folder(path);
    const view=this.views.keys().next().value;
    if(!view) throw Error('请先打开文件列表');
    const items=view.getSortedFolderItems(f).map(i=>i.file.path);
    const seen=new Set(items);
    if(items.length!==f.children.length || seen.size!==items.length ||
       f.children.some(x=>!seen.has(x.path))) throw Error('文件列表未完整加载，请展开文件夹后重试');
    return items;
  }
  setOrder(path,paths){
    const f=this.folder(path);
    const allowed=new Set(f.children.map(c=>c.path));
    if(!Array.isArray(paths)||new Set(paths).size!==paths.length||paths.some(p=>!allowed.has(p)))
      throw Error('请传入同一文件夹内不重复的完整相对路径');
    this.orders.set(f.path,[...paths]);
    this.refresh();
    return this.save();
  }
  reset(path){
    this.orders.delete(this.folder(path).path);
    this.refresh();
    return this.save();
  }
  move(path,target,side='before'){
    const get=p=>this.app.vault.getAbstractFileByPath(p);
    const f=get(path);
    if(!f?.parent || f.parent!==get(target)?.parent || path===target || !['before','after'].includes(side))
      throw Error('只能调整同级的两个不同项目');
    const dir=f.parent.path;
    const paths=this.list(dir).filter(p=>p!==path);
    paths.splice(paths.indexOf(target)+Number(side==='after'),0,path);
    return this.setOrder(dir,paths);
  }
  changePath(old,next){
    const match=p=>p===old||p.startsWith(old+'/');
    const map=p=>match(p)?next+ p.slice(old.length):p;
    const moved=next && old.split('/').slice(0,-1).join('/')!==next.split('/').slice(0,-1).join('/');
    const result=new Map();
    for(const [dir,paths] of this.orders){
      if(!next&&match(dir)) continue;
      result.set(map(dir),paths.filter(p=>next?!(moved&&p===old):!match(p)).map(map));
    }
    this.orders=result;
    this.refresh();
    return this.save();
  }
  refresh(sort=true){
    for(const [view,state] of this.views){
      if(sort) view.requestSort?.();
      state.schedule();
    }
  }
  sync(){
    if(!this.live) return;
    const active=new Set(this.app.workspace.getLeavesOfType('file-explorer').map(l=>l.view));
    for(const [view,state] of this.views) if(!active.has(view)) state.dispose();
    for(const view of active){
      if(this.views.has(view)||!view.containerEl||typeof view.getSortedFolderItems!=='function') continue;
      const root=view.containerEl, plugin=this;
      const original=view.getSortedFolderItems;
      const own=Object.hasOwn(view,'getSortedFolderItems');
      function wrapped(folder,...args){
        const items=original.call(this,folder,...args);
        return plugin.live?sorted(items,plugin.orders.get(folder.path)):items;
      }
      view.getSortedFolderItems=wrapped;
      let frame=0;
      const win=root.ownerDocument.defaultView;
      const schedule=()=>{if(!frame) frame=win.requestAnimationFrame(()=>{frame=0;this.paint(root)})};
      const observer=new win.MutationObserver(schedule);
      observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['data-path']});
      const theme=new win.MutationObserver(schedule);
      theme.observe(root.ownerDocument.body,{attributes:true,attributeFilter:['class']});
      const events={
        dragstart:e=>{
          this.clearDrag();
          if(!this.config.drag || e.altKey || root.querySelectorAll('.is-selected[data-path]').length>1) return;
          const r=e.target.closest?.(rowSelector)||e.target.querySelector?.(':scope > .nav-folder-title[data-path],:scope > .nav-file-title[data-path]');
          if(r) this.source=r.dataset.path;
        },
        dragover:e=>this.drag(e,false),drop:e=>this.drag(e,true),
        dragleave:e=>{if(!root.contains(e.relatedTarget))this.clearMark()},
        dragend:()=>this.clearDrag()
      };
      for(const [k,fn] of Object.entries(events)) root.addEventListener(k,fn,true);
      const dispose=()=>{
        observer.disconnect();theme.disconnect();win.cancelAnimationFrame(frame);
        for(const [k,fn] of Object.entries(events)) root.removeEventListener(k,fn,true);
        if(view.getSortedFolderItems===wrapped){
          if(own)view.getSortedFolderItems=original;
          else delete view.getSortedFolderItems;
        }
        this.views.delete(view);
        root.classList.remove('ct-explorer');
        root.querySelectorAll('[data-ct]').forEach(el=>{
          delete el.dataset.ct;delete el.dataset.ctNum;
          for(const k of ['bg','ink','guide','gap','width'])el.style.removeProperty('--ct-'+k);
        });
        view.requestSort?.();
      };
      this.views.set(view,{dispose,schedule});
      root.classList.add('ct-explorer');
      view.requestSort?.();schedule();
    }
  }
  clearMark(){this.mark?.removeAttribute('data-ct-drop');this.mark=null}
  clearDrag(){this.clearMark();this.source=null}
  drag(e,drop){
    this.clearMark();
    const src=this.source;
    if(drop)this.source=null;
    const row=e.target.closest?.(rowSelector);
    if(!src||!row||e.altKey)return;
    const target=row.dataset.path;
    const a=this.app.vault.getAbstractFileByPath(src), b=this.app.vault.getAbstractFileByPath(target);
    if(!a?.parent||a.parent!==b?.parent||a===b)return;
    const rect=row.getBoundingClientRect(),y=(e.clientY-rect.top)/rect.height;
    if(b instanceof TFolder && y>.3 && y<.7)return;
    e.preventDefault();e.stopImmediatePropagation();
    const side=y<.5?'before':'after';
    if(!drop){
      if(e.dataTransfer)e.dataTransfer.dropEffect='move';
      this.mark=row;row.dataset.ctDrop=side;
    }else{
      try{this.move(src,target,side)}catch(err){new Notice(err.message)}
    }
  }
  paint(root){
    const s=this.config, colors=s.palette==='custom'?s.custom:palettes[s.palette];
    const dark=root.ownerDocument.body.classList.contains('theme-dark');
    const paper=dark?[31,33,39]:[255,255,255];
    const groups=new Map();
    for(const row of root.querySelectorAll(rowSelector)){
      const p=row.dataset.path;
      if(!p||p==='/')continue;
      const dir=p.split('/').slice(0,-1).join('/');
      if(!groups.has(dir))groups.set(dir,[]);
      groups.get(dir).push(row);
    }
    const walk=(dir,base,prefix,depth)=>{
      const rows=groups.get(dir)||[];
      let branch=0;
      rows.forEach((row,i)=>{
        const path=row.dataset.path, folder=row.classList.contains('nav-folder-title');
        const name=path.split('/').pop();
        const existing=name.match(/^(\d+(?:\.\d+)*)(?=[.、_\s-]|$)/)?.[1];
        const num=s.numbers==='auto'&&existing?(existing.includes('.')?existing:prefix+existing):prefix+(i+1);
        const hue=base||rgb(colors[(folder?branch++:i)%colors.length]);
        const fraction=rows.length===1 ? .5 : i/(rows.length-1);
        const t=s.direction==='flat' ? .5 : s.direction==='up'?1-fraction:fraction;
        const shade=depth?blend(hue,[255,255,255],.73-.67*t):hue;
        const tone=depth?blend(shade,[10,15,24],.22*t):shade;
        const bg=blend(paper,tone,s.strength/100);
        const set=(el,k,v)=>el.style.setProperty('--ct-'+k,v);
        row.dataset.ct='row';
        set(row,'bg',css(bg));set(row,'ink',ink(bg));set(row,'gap',s.gap+'px');
        if(s.numbers==='all'||(s.numbers==='auto'&&!existing))row.dataset.ctNum=num;
        else delete row.dataset.ctNum;
        if(folder){
          const children=row.parentElement.querySelector(':scope > .nav-folder-children');
          if(children){
            children.dataset.ct='lines';
            set(children,'guide',css(blend(hue,dark?[255,255,255]:[0,0,0],.13+Math.min(.32,depth*.09))));
            set(children,'width',(s.guides?s.line:0)+'px');
          }
          walk(path,hue,num+'.',depth+1);
        }
      });
    };
    walk('',null,'',0);
  }
  onunload(){this.live=false;this.clearDrag();for(const state of this.views.values())state.dispose()}
};
const labels={morandi:'莫兰迪',rainbow:'彩虹',sea:'海盐',tea:'秋茶',custom:'自定义'};
class Panel extends PluginSettingTab {
  constructor(app,plugin){super(app,plugin);this.plugin=plugin}
  display(){
    const p=this.plugin, el=this.containerEl, s=p.config;
    el.empty();
    const setting=(name,desc='')=>new Setting(el).setName(name).setDesc(desc);
    const select=(name,k,choices)=>setting(name).addDropdown(c=>c.addOptions(choices).setValue(s[k]).onChange(v=>{
      p.configure({[k]:v});this.display();
    }));
    const toggle=(name,k,desc)=>setting(name,desc).addToggle(c=>c.setValue(s[k]).onChange(v=>p.configure({[k]:v})));
    const slider=(name,k,min,max)=>setting(name).addSlider(c=>c.setLimits(min,max,1).setValue(s[k]).setDynamicTooltip().onChange(v=>p.configure({[k]:v})));
    el.createEl('h2',{text:'彩序 · 文件列表'});
    select('配色方案','palette',labels);
    const swatches=el.createDiv({cls:'ct-swatches'});
    for(const color of s.palette==='custom'?s.custom:palettes[s.palette])swatches.createDiv({attr:{title:color}}).style.backgroundColor=color;
    if(s.palette==='custom'){
      let value=s.custom.join(', ');
      setting('自定义颜色','输入 1–64 个 #RRGGBB 色值，以逗号或空格分隔。')
        .addTextArea(c=>c.setValue(value).onChange(v=>value=v))
        .addButton(c=>c.setButtonText('应用').onClick(()=>{
          const custom=value.trim().split(/[,，\s]+/);
          if(!valid(custom))return new Notice('请检查色值，例如 #829DB6');
          p.configure({custom});this.display();
        }));
    }
    slider('颜色强度','strength',10,100);
    select('同级渐变','direction',{down:'由浅到深',up:'由深到浅',flat:'统一色调'});
    select('层级序号','numbers',{auto:'跳过已有数字前缀的项目',all:'全部显示',off:'隐藏'});
    toggle('彩色层级引导线','guides','每层保留一条同色系竖线。');
    slider('引导线宽度（像素）','line',1,5);
    slider('行间距（像素）','gap',0,10);
    el.createEl('h3',{text:'排序'});
    toggle('同级拖拽排序','drag','拖到插入线再松手。拖到文件夹中央会移入该文件夹。按住 Option 开始拖动可使用原生行为。建议关闭其他排序插件。');
    const dirs=[...p.orders.keys()].filter(d=>d==='/'||p.app.vault.getAbstractFileByPath(d));
    if(dirs.length){
      let dir=dirs[0];
      setting('恢复原生排序','只清除所选目录的手动顺序。')
        .addDropdown(c=>{for(const d of dirs)c.addOption(d,d==='/'?'根目录':d);c.setValue(dir).onChange(v=>dir=v)})
        .addButton(c=>c.setButtonText('恢复').onClick(()=>{p.reset(dir);this.display()}));
    }
  }
}
