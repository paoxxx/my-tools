/* Same-window PDF library, page contact sheet and classroom reader. */
(() => {
  const root = document.getElementById('pdf');
  const $ = selector => root.querySelector(selector);
  const button = name => $('[data-pdf="' + name + '"]');
  const scroll = $('#pdf-scroll'), grid = $('#pdf-grid'), empty = $('#pdf-empty');
  const view = $('#pdf-view'), sheet = $('#pdf-sheet img'), pageInput = $('#pdf-page');
  const slider = $('#pdf-slider'), search = $('#pdf-filter input'), status = $('#pdf-status');
  const clamp = (n,min,max) => Math.min(max, Math.max(min,n));
  const positionKey = () => 'pdf-page-' + doc.id;
  let docs = [], filtered = [], doc, page, importing = false, statusTimer;
  let mode, cols, rowHeight, total, frame, libraryTop = 0;
  let ratio = 1, generation = 0, zoom = 1, wide = false, quality = 0, zoomTimer, drag;
  const cells = new Map();
  const landscape = new Set();
  let thumbnailBusy = false, detailBusy = false, warmTimer;
  const nearby = new Map();
  // The drawer floats over all three views without changing the page fit or scroll position.
  const {hide:hideDrawer, reveal:revealDrawer} = window.createTopDrawer(
    $('.pdf-header'), root, () => !drag,
    () => document.activeElement === pageInput || document.activeElement === search
  );
  function message(text, duration = 3000) {
    clearTimeout(statusTimer);
    status.textContent = text;
    status.hidden = !text;
    if (duration) statusTimer = setTimeout(() => status.hidden = true, duration);
  }
  function reset(next) {
    if (next !== mode) hideDrawer();
    mode = next;
    generation++;
    clearTimeout(zoomTimer);
    clearTimeout(warmTimer);
    if (next !== 'reading') nearby.clear();
    cancelAnimationFrame(frame);
    cells.clear();
    grid.replaceChildren();
    sheet.removeAttribute('src');
    sheet.hidden = true;
    root.className = next;
    drag = null;
    view.classList.remove('panning');
    if (!importing) message('');
  }
  async function open() {
    if (!root.open) {
      root.showModal();
      search.value = '';
      libraryTop = 0;
    }
    if (docs.length) { showLibrary(); return; }
    showLibrary();
    const token = generation;
    try {
      docs = await api.pdfList();
      if (token === generation) showLibrary();
    } catch { message('资料库读取失败，请重启后再试'); }
  }
  function close() {
    reset('');
    root.close();
  }
  function back() {
    if (mode === 'reading') overview(doc);
    else if (mode === 'overview') showLibrary();
    else close();
  }
  function showLibrary() {
    reset('library');
    doc = null;
    $('#pdf-name').textContent = 'PDF 资料库';
    $('#pdf-name').title = '';
    root.classList.toggle('blank', !docs.length);
    filter();
    scroll.scrollTop = libraryTop;
    scroll.focus({preventScroll:true});
    paint();
  }
  function filter() {
    const q = search.value.trim().toLowerCase();
    filtered = docs.filter(d => (d.name + ' ' + d.group).toLowerCase().includes(q));
    total = filtered.length;
    $('#pdf-count').textContent = total + ' 份';
    empty.hidden = total > 0;
    $('#pdf-empty h2').textContent = docs.length ? '没有匹配的资料' : '把课堂资料拖到这里';
    $('#pdf-empty p').textContent = docs.length ? '换一个文件名或资料包名称试试' : '支持多份 PDF、文件夹和 ZIP 资料包';
    button('choose').hidden = !!docs.length;
    grid.replaceChildren();
    cells.clear();
    scroll.scrollTop = 0;
    layout();
  }
  function overview(item) {
    if (mode === 'library') libraryTop = scroll.scrollTop;
    reset('overview');
    doc = item;
    total = doc.pages;
    page = clamp(Number(Store.pref(positionKey())) || 1, 1, total);
    $('#pdf-name').textContent = $('#pdf-name').title = doc.name;
    $('#pdf-count').textContent = total + ' 页';
    button('resume').textContent = page === 1 ? '从首页预览' : '继续第 ' + page + ' 页';
    empty.hidden = true;
    scroll.focus({preventScroll:true});
    layout(page-1, true);
  }

  // Only mount visible rows and one spare row on each side. Queue at most three
  // IPC calls, dropping offscreen work before it reaches the native renderer.
  let inFlight = 0;
  function pump() {
    if (!root.open || mode === 'reading') return;
    const waiting = [...cells.values()].filter(c => !c.started);
    waiting.sort((a,b) => a.distance - b.distance);
    while (inFlight < 3 && waiting.length) {
      const c = waiting.shift();
      c.started = true;
      inFlight++;
      api.pdfImage(c.id,c.number,480).then(url => {
        if (c.el.isConnected) c.img.src = url;
      }).catch(() => { c.img.alt = '预览失败'; }).finally(() => { inFlight--; pump(); });
    }
  }
  function createCell(index) {
    const cover = mode === 'library', d = cover ? filtered[index] : doc;
    const number = cover ? 1 : index + 1;
    const el = document.createElement('div');
    el.className = 'pdf-cell';
    el.innerHTML = '<button class="pdf-tile"><span class="pdf-cover"><img alt="" draggable="false"></span><span class="pdf-caption"></span></button>';
    const tile = el.firstChild, img = tile.querySelector('img');
    tile.querySelector('.pdf-caption').textContent = cover ? d.name : number;
    tile.title = cover ? d.name + ' · ' + d.pages + ' 页' : '预览第 ' + number + ' 页';
    tile.onclick = () => cover ? overview(d) : read(number,img.src);
    img.onload = () => {
      if (!el.isConnected || img.naturalWidth <= img.naturalHeight || landscape.has(d.id)) return;
      if (number !== 1 && index !== page-1) return;
      landscape.add(d.id);
      if (!cover) layout(page-1,true);
    };
    if (cover) {
      const sub = document.createElement('span');
      sub.className = 'pdf-sub';
      sub.textContent = d.pages + ' 页' + (d.group ? ' · ' + d.group : '');
      tile.append(sub);
      const remove = document.createElement('button');
      remove.className = 'pdf-delete';
      remove.title = '从资料库移除';
      remove.innerHTML = '<i class="ti ti-trash"></i>';
      remove.onclick = async () => {
        if (importing) return;
        try {
          if (!await api.pdfRemove(d.id)) return;
          Store.pref('pdf-page-' + d.id, null);
          docs = docs.filter(x => x.id !== d.id);
          libraryTop = scroll.scrollTop;
          if (!docs.length) search.value = '';
          showLibrary();
        } catch { message('无法移除这份资料'); }
      };
      el.append(remove);
    } else if (number === page) tile.classList.add('current');
    grid.append(el);
    return {el,img,id:d.id,number};
  }
  function layout(anchor, center = false) {
    const w = scroll.clientWidth;
    slider.value = Store.pref('pdf-size-' + mode) || (mode === 'library' ? 204 : 174);
    cols = Math.max(1, Math.round((w - 24) / (+slider.value + 18)));
    const width = (w-24) / cols;
    const horizontal = mode === 'overview' && landscape.has(doc.id);
    rowHeight = Math.round((width-26) * (horizontal ? 0.69 : 1.28)) + (mode === 'library' ? 86 : 62);
    grid.style.height = total ? (Math.ceil(total/cols)*rowHeight + 22) + 'px' : '0';
    $('#pdf-cols').textContent = cols + ' 列';
    button('out').disabled = cols >= Math.round((w-24) / (+slider.min+18));
    button('in').disabled = cols <= Math.max(1,Math.round((w-24) / (+slider.max+18)));
    if (anchor != null) scroll.scrollTop = Math.floor(anchor/cols)*rowHeight - (center ? Math.max(0,(scroll.clientHeight-rowHeight)/2) : 0);
    paint();
  }
  function paint() {
    if (!root.open || mode === 'reading') return;
    const first = Math.max(0,Math.floor(scroll.scrollTop/rowHeight)-1)*cols;
    const end = Math.min(total,(Math.ceil((scroll.scrollTop+scroll.clientHeight)/rowHeight)+1)*cols);
    const width = (scroll.clientWidth-24)/cols;
    for (const [i,c] of cells) {
      if (i<first || i>=end) { c.el.remove(); cells.delete(i); }
    }
    for (let i=first; i<end; i++) {
      if (!cells.has(i)) cells.set(i,createCell(i));
      const c = cells.get(i), y = Math.floor(i/cols)*rowHeight;
      c.distance = Math.abs(y + rowHeight/2 - scroll.scrollTop - scroll.clientHeight/2);
      Object.assign(c.el.style, {left:25 + (i%cols)*width+'px',top:y+24+'px',width:width-26+'px',height:rowHeight-32+'px'});
    }
    pump();
  }
  const topIndex = () => Math.floor(scroll.scrollTop/rowHeight)*cols;
  function scaleGrid(value) {
    const size = clamp(value,+slider.min,+slider.max);
    Store.pref('pdf-size-' + mode,size);
    slider.value = size;
    const next = Math.max(1,Math.round((scroll.clientWidth-24)/(+slider.value+18)));
    if (next === cols) return;
    const middle = Math.floor((scroll.scrollTop + scroll.clientHeight/2)/rowHeight)*cols + Math.floor(cols/2);
    if (scroll.scrollTop < 5) layout(0);
    else layout(Math.min(total-1,middle),true);
  }
  scroll.onscroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
  slider.oninput = () => scaleGrid(+slider.value);
  search.oninput = filter;

  // Keep the thumbnail visible during a high-resolution render. Ignore stale
  // completions after a page turn, close, or switch to a different document.
  function read(number, thumbnail) {
    const start = mode !== 'reading';
    reset('reading');
    page = clamp(Math.round(number) || 1,1,doc.pages);
    Store.pref(positionKey(),page);
    pageInput.value = page;
    $('#pdf-total').textContent = doc.pages;
    button('prev').disabled = page === 1;
    button('next').disabled = page === doc.pages;
    quality = 0;
    if (start) { wide = false; zoom = 1; }
    view.focus({preventScroll:true});
    const preview = thumbnail || nearby.get(page);
    if (preview) display(Promise.resolve(preview),480);
    else requestThumbnail();
    // A held arrow key should not enqueue a full-size render for every skipped page.
    zoomTimer = setTimeout(requestQuality,85);
    warmTimer = setTimeout(warmNeighbors,350);
  }
  async function requestThumbnail() {
    if (thumbnailBusy || quality || mode !== 'reading') return;
    thumbnailBusy = true;
    const token = generation;
    await display(api.pdfImage(doc.id,page,480),480);
    thumbnailBusy = false;
    if (token !== generation) requestThumbnail();
  }
  async function warmNeighbors() {
    const token = generation;
    nearby.clear();
    for (const n of [page+1,page-1]) {
      if (n<1 || n>doc.pages) continue;
      try {
        const url = await api.pdfImage(doc.id,n,480);
        if (generation !== token) return;
        nearby.set(n,url);
      } catch { return; }
    }
  }
  async function display(result, size) {
    const token = generation;
    try {
      const url = await result;
      if (generation !== token || quality >= size) return;
      const img = new Image();
      img.src = url;
      await img.decode();
      if (generation !== token || quality >= size) return;
      const first = !quality;
      quality = size;
      ratio = img.naturalWidth / img.naturalHeight;
      sheet.src = url;
      sheet.hidden = false;
      resizePage(first);
    } catch {
      if (generation === token && size > 480) message('这一页预览失败，请重新打开或切换页面');
    }
  }
  async function requestQuality() {
    if (detailBusy || mode !== 'reading') return;
    const token = generation;
    const need = (quality ? Math.max(sheet.width,sheet.height) : Math.max(view.clientWidth,view.clientHeight)) * Math.max(1,devicePixelRatio);
    const size = need <= 1600 ? 1600 : need <= 2560 ? 2560 : 4096;
    if (quality >= size) return;
    detailBusy = true;
    await display(api.pdfImage(doc.id,page,size),size);
    detailBusy = false;
    if (token !== generation) requestQuality();
  }
  function resizePage(first = false, focus) {
    if (!quality) return;
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    const x = focus?.x ?? w/2, y = focus?.y ?? h/2;
    const rx = (view.scrollLeft+x - Math.max(0,(w-sheet.width)/2))/Math.max(1,sheet.width);
    const ry = (view.scrollTop+y - Math.max(0,(h-sheet.height)/2))/Math.max(1,sheet.height);
    const fit = Math.min(w,h*ratio);
    if (wide) zoom = w/fit;
    sheet.style.width = Math.round(fit*zoom) + 'px';
    sheet.style.height = Math.round(fit*zoom/ratio) + 'px';
    view.scrollLeft = first ? (sheet.width-w)/2 : rx*sheet.width-x;
    view.scrollTop = first ? 0 : ry*sheet.height-y;
    view.classList.toggle('zoomed',zoom>1);
    button('fit').textContent = zoom === 1 ? '整页' : Math.round(zoom*100) + '%';
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(requestQuality, first && quality === 480 ? 65 : 160);
  }
  function magnify(value, focus) {
    wide = value === 'wide';
    if (!wide) zoom = clamp(value,0.5,6);
    resizePage(wide,focus);
  }
  function step(direction) {
    if (mode === 'reading') magnify(zoom * (direction>0 ? 1.25 : 0.8));
    else {
      const next = Math.max(1,cols-direction);
      scaleGrid(Math.floor((scroll.clientWidth-24)/next)-18);
    }
  }
  function turn(n) {
    if (n>=1 && n<=doc.pages && n !== page) read(n);
  }
  view.ondblclick = e => magnify(zoom>1 ? 1 : 2, {x:e.clientX,y:e.clientY-view.offsetTop});
  view.onpointerdown = e => {
    if (e.button || zoom <= 1) return;
    drag = {x:e.clientX+view.scrollLeft,y:e.clientY+view.scrollTop};
    view.setPointerCapture(e.pointerId);
    view.classList.add('panning');
  };
  view.onpointermove = e => {
    if (drag) view.scrollTo(drag.x-e.clientX,drag.y-e.clientY);
  };
  view.onlostpointercapture = () => { drag = null; view.classList.remove('panning'); };
  root.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.012);
    if (mode === 'reading') magnify(zoom*factor,{x:e.clientX,y:e.clientY-view.offsetTop});
    else scaleGrid(+slider.value*factor);
  },{passive:false});
  pageInput.onfocus = () => pageInput.select();
  pageInput.onchange = () => {
    const n = Number(pageInput.value);
    pageInput.value = page;
    if (Number.isInteger(n)) turn(n);
  };

  async function add(paths) {
    if (importing) return;
    importing = true;
    button('add').disabled = button('choose').disabled = true;
    message('正在导入课堂资料…',0);
    try {
      const result = await api.pdfAdd(paths);
      if (!result) { message(''); return; }
      docs = await api.pdfList();
      if (!root.open) return;
      search.value = '';
      libraryTop = 0;
      showLibrary();
      const {added,errors,duplicates} = result;
      if (added.length === 1) overview(docs.find(d => d.id === added[0]));
      const info = [];
      if (added.length > duplicates) info.push('新增 ' + (added.length-duplicates) + ' 份');
      if (duplicates) info.push('已在库中 ' + duplicates + ' 份');
      if (errors.length) info.push(errors.length + ' 份未导入，' + errors[0]);
      message(info.join(' · ') || '没有找到 PDF 文件',errors.length ? 8000 : 2500);
    } catch { message('导入失败，请检查文件或剩余空间'); }
    finally { importing = false; button('add').disabled = button('choose').disabled = false; }
  }
  window.addEventListener('drop', e => {
    if (!window.api?.pdfAdd) return;
    const files = [...(e.dataTransfer?.files || [])];
    if (!root.open && !files.some(f => /\.pdf$/i.test(f.name))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const paths = files.map(f => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    if (!root.open) { search.value = ''; libraryTop = 0; root.showModal(); showLibrary(); }
    add(paths);
  },true);
  const commands = {
    back, close, add:() => add(), choose:() => add(), resume:() => read(page), grid:back,
    prev:() => turn(page-1), next:() => turn(page+1), fit:() => magnify(1), wide:() => magnify('wide'),
    smaller:() => step(-1), larger:() => step(1), in:() => step(1), out:() => step(-1)
  };
  for (const [key,fn] of Object.entries(commands)) button(key).onclick = fn;
  function action(key) {
    if (key === 'pdfLibrary') close();
    if (key === 'toggleZen' && mode === 'library' && docs.length) { revealDrawer(); search.focus(); }
    if (key === 'zoomIn' || key === 'zoomOut') step(key === 'zoomIn' ? 1 : -1);
    if (key === 'zoomFit') mode === 'reading' ? magnify('wide') : scaleGrid(mode === 'library' ? 204 : 174);
  }
  root.oncancel = e => { e.preventDefault(); back(); };
  window.addEventListener('keydown',e => {
    if (!root.open) return;
    if (window.VideoPlayer?.active()) return;
    if (!e.isComposing && window.App?.matchSidebarShortcut?.(e, e.target === search || e.target === pageInput)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) window.App.doAction('toggleSidebar');
      return;
    }
    e.stopImmediatePropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); back(); return; }
    if (e.key === 'Tab') revealDrawer();
    if (e.target === search || e.target === pageInput) {
      if (e.key === 'Enter' && e.target === search) { e.preventDefault(); scroll.focus(); }
      if (e.key === 'Enter' && e.target === pageInput) { e.preventDefault(); pageInput.onchange(); view.focus(); }
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      if (e.code === 'KeyO') { e.preventDefault(); close(); }
      else if (e.code === 'KeyF' && mode === 'library' && docs.length) { e.preventDefault(); revealDrawer(); search.focus(); }
      else if (['Equal','Minus','Digit0'].includes(e.code)) {
        e.preventDefault();
        action(e.code === 'Equal' ? 'zoomIn' : e.code === 'Minus' ? 'zoomOut' : 'zoomFit');
      }
      return;
    }
    if (['+','=','-','0'].includes(e.key)) {
      e.preventDefault();
      if (e.key === '0') mode === 'reading' ? magnify(1) : action('zoomFit');
      else step(e.key === '-' ? -1 : 1);
    } else if (mode === 'reading') {
      const next = {ArrowLeft:page-1,ArrowRight:page+1,PageUp:page-1,PageDown:page+1,Home:1,End:doc.pages};
      if (e.key in next) { e.preventDefault(); turn(next[e.key]); }
    }
  },true);
  for (const type of ['paste','copy','cut','keyup']) window.addEventListener(type,e => {
    if (root.open) e.stopImmediatePropagation();
  },true);
  window.addEventListener('resize',() => {
    if (!root.open) return;
    if (mode === 'reading') resizePage();
    else layout(topIndex());
  });
  window.PdfPreview = {open,close,back,handleEscape:() => { if (!root.open) return false; back(); return true; },active:() => root.open,action};
})();
