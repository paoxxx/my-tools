/* 手绘图形。几何控制点和采样墨迹分开保存，编辑器和导出使用相同的种子。 */
(function () {
  const generator = rough.generator();
  const add = (a,b) => [a[0]+b[0], a[1]+b[1]];
  const sub = (a,b) => [a[0]-b[0], a[1]-b[1]];
  const mul = (a,k) => [a[0]*k, a[1]*k];
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1];
  const normal = a => [-a[1],a[0]];
  const len = a => Math.hypot(...a);
  const unit = a => mul(a,1/(len(a)||1));
  const mix = (a,b,t=.5) => add(a,mul(sub(b,a),t));
  const seedOf = id => (Array.from(id).reduce((v,c) => (31*v+c.charCodeAt(0))|0, 1) & 0x7fffffff) || 1;
  function inkPath(d,id,roughness=1.28) {
    const drawing = generator.path(d,{seed:seedOf(id),roughness,preserveVertices:true});
    return generator.toPaths(drawing).map(p=>p.d).join(' ');
  }
  function arrow(a,b,c,d,w) {
    const tangent = unit(len(sub(b,d)) > 1 ? sub(b,d) : sub(b,a));
    const size = Math.min(11+w*2,len(sub(b,a))*.34);
    const base = sub(b,mul(tangent,size)), wing = mul(normal(tangent),size*.45);
    return `M${a} C${c} ${d} ${b} L${add(base,wing)} M${b} L${sub(base,wing)}`;
  }
  // 开口沿两端点的连线，尖端沿法线移动，可穿过中轴翻转。
  // 导图两端的子树高度可以不同。画板手动绘制时仍然居中。
  function brace(a,b,tip,at=.5) {
    const v = sub(b,a), n = sub(tip,mix(a,b,at));
    const h = Math.min(.20,at*.45,(1-at)*.45,Math.max(.06,len(n)*.55/(len(v)||1)));
    const p = (t,k) => add(add(a,mul(v,t)),mul(n,k));
    return `M${a} C${p(0,.44)} ${p(h*.32,.5)} ${p(h,.5)}
      L${p(at-h,.5)} C${p(at-h*.25,.5)} ${p(at,.62)} ${tip}
      C${p(at,.62)} ${p(at+h*.25,.5)} ${p(at+h,.5)}
      L${p(1-h,.5)} C${p(1-h*.32,.5)} ${p(1,.44)} ${b}`;
  }
  function ellipse(center,right,bottom) {
    const x = sub(right,center), y = sub(bottom,center);
    const axes = [x,y,mul(x,-1),mul(y,-1),x];
    let d = 'M'+right;
    for (let i=0;i<4;i++) {
      const a = add(center,axes[i]), b = add(center,axes[i+1]);
      d += ` C${add(a,mul(axes[i+1],.552285))} ${add(b,mul(axes[i],.552285))} ${b}`;
    }
    return d;
  }
  // 每个标记由独立的折线组成，工具栏缩略图和纸面使用同一组轮廓。
  const marks = {
    asterisk: [
      [[-.04,-1],[.04,1]],
      [[-.91,-.5],[.91,.5]],
      [[-.88,.56],[.88,-.56]],
    ],
    triangle: [[[0,-1],[1,1],[-1,1],[0,-1]]],
    emphasis: [
      [[-.96,.22],[-.78,-.83]],
      [[-.68,.37],[.46,-1]],
      [[-.43,.88],[1,.5]],
    ],
  };
  const isMark = shape => Object.hasOwn(marks,shape);
  const usesAxes = shape => shape==='ellipse' || isMark(shape);
  const ratio = shape => shape==='triangle' ? Math.sqrt(3)/2 : 1;
  function markLines(shape,[center,right,bottom]) {
    const x = sub(right,center), y = sub(bottom,center);
    const point = ([u,v]) => add(center,add(mul(x,u),mul(y,v)));
    return marks[shape].map(line=>'M'+line.map(point).join(' L'));
  }
  function markIcon(shape) {
    return markLines(shape,[[12,12],[21,12],[12,12+9*ratio(shape)]]).join(' ');
  }
  function stamp(shape,center) {
    return [center,add(center,[12,0]),add(center,[0,12*ratio(shape)])];
  }
  function outline(s,g) {
    if (isMark(s.shape)) return markLines(s.shape,g).join(' ');
    if (s.shape==='brace') return brace(...g);
    if (s.shape==='ellipse') return ellipse(...g);
    return arrow(...g,s.w);
  }
  function geometry(s,ay=0) {
    const origin = [s.pts[0][0],s.pts[0][1]+ay];
    return s.controls.map(q=>add(origin,q));
  }
  function path(s,g=geometry(s)) { return inkPath(outline(s,g),s.id); }
  function store(layout,s,g) {
    const C = window.Core, guide = document.createElementNS(C.SVGNS,'path');
    const lines = isMark(s.shape) ? markLines(s.shape,g) : [outline(s,g)];
    const points = [];
    // 断笔处不参与命中检测，避免擦过空隙也删掉整个标记。
    if (lines.length>1) s.breaks = [];
    for (const line of lines) {
      guide.setAttribute('d',line);
      const length = guide.getTotalLength();
      const count = Math.min(2048,Math.max(lines.length>1 ? 8 : 20,Math.ceil(length/4)));
      if (points.length) s.breaks.push(points.length);
      for (let i=0;i<=count;i++) {
        const p = guide.getPointAtLength(length*i/count);
        points.push([p.x,p.y,.5]);
      }
    }
    // 相对于第一采样点存储，锚点重排或套索移动后无需同步第二套绝对坐标。
    s.controls = g.map(p=>sub(p,points[0]).map(C.r2));
    C.anchorStroke(layout,s,points);
  }

  function create(shape,a,b,shift) {
    let v = sub(b,a);
    if (usesAxes(shape)) {
      const scale = [1,ratio(shape)];
      const size = Math.max(8,Math.abs(v[0]),Math.abs(v[1])/scale[1]);
      v = v.map((t,i)=>(Math.sign(t)||1)*(shift ? size*scale[i] : Math.max(8,Math.abs(t))));
      const center = add(a,mul(v,.5));
      return [center,add(center,[Math.abs(v[0])/2,0]),add(center,[0,Math.abs(v[1])/2])];
    }
    if (shift) {
      const angle = Math.round(Math.atan2(v[1],v[0])/(Math.PI/4))*Math.PI/4;
      b = add(a,mul([Math.cos(angle),Math.sin(angle)],len(v)));
    }
    if (shape==='brace') {
      const depth = Math.min(38,Math.max(7,len(v)*.18));
      return [a,b,add(mix(a,b),mul(unit(normal(sub(b,a))),depth))];
    }
    return [a,b,mix(a,b,1/3),mix(a,b,2/3)];
  }
  function handles(shape,g,zoom) {
    const [a,b,c,d] = g;
    if (usesAxes(shape)) {
      return {right:b,left:sub(mul(a,2),b),bottom:c,top:sub(mul(a,2),c),
        rotate:sub(a,mul(unit(sub(c,a)),len(sub(c,a))+23/zoom))};
    }
    if (shape==='brace') return {a,b,tip:c};
    const mid = mix(mix(a,b),mix(c,d),.75);
    return {a,b,mid,c,d};
  }
  function edit(shape,g,part,delta,shift,zoom=1) {
    if (part==='move') return g.map(p=>add(p,delta));
    const [a,b,c,d] = g;
    if (usesAxes(shape)) {
      let x = sub(b,a), y = sub(c,a);
      if (part==='rotate') {
        const arm = sub(handles(shape,g,zoom).rotate,a);
        let angle = Math.atan2(arm[1]+delta[1],arm[0]+delta[0])+Math.PI/2;
        if (shift) angle = Math.round(angle/(Math.PI/12))*Math.PI/12;
        const u = [Math.cos(angle),Math.sin(angle)];
        x = mul(u,len(x)); y = mul(normal(u),len(y));
      } else {
        const horiz = part==='left'||part==='right', axis = horiz?x:y;
        const sign = part==='left'||part==='top'?-1:1;
        const radius = Math.max(4,len(axis)+sign*dot(delta,unit(axis)));
        if (horiz||shift) x = mul(unit(x),horiz ? radius : radius/ratio(shape));
        if (!horiz||shift) y = mul(unit(y),horiz ? radius*ratio(shape) : radius);
      }
      return [a,add(a,x),add(a,y)];
    }
    if (part==='a'||part==='b') {
      const start = part==='a'?add(a,delta):a, end = part==='b'?add(b,delta):b;
      if (len(sub(end,start))<6) return g;
      // 拖端点时保持控制柄相对于箭杆的方向与比例，大括号保持原深度。
      const axis = unit(sub(b,a)), next = sub(end,start);
      if (shape==='brace') {
        const depth = dot(sub(c,mix(a,b)),normal(axis));
        return [start,end,add(mix(start,end),mul(unit(normal(next)),depth))];
      }
      const transform = p => {
        const r = mul(sub(p,a),1/len(sub(b,a)));
        return add(start,add(mul(next,dot(r,axis)),mul(normal(next),dot(r,normal(axis)))));
      };
      return [start,end,transform(c),transform(d)];
    }
    if (part==='tip') {
      const n = unit(normal(sub(b,a))), center = mix(a,b);
      const depth = dot(sub(add(c,delta),center),n);
      return [a,b,add(center,mul(n,(Math.sign(depth)||1)*Math.max(5,Math.abs(depth))))];
    }
    if (part==='mid') return [a,b,add(c,mul(delta,4/3)),add(d,mul(delta,4/3))];
    return [a,b,part==='c'?add(c,delta):c,part==='d'?add(d,delta):d];
  }
  window.Sketch = {isMark,markIcon,stamp,path,store,geometry,create,edit,handles,inkPath,arrow,brace};
})();
