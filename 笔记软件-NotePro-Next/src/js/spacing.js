// 新笔记按单倍行高设置倍数。旧版 ls 数值是字号倍数，原样读取以保留批注位置。
(function () {
  const single = 1.4;
  const normal = Object.freeze({ multiple: 1 });
  function height(ls, size) {
    if (ls?.gap) return single * size + ls.gap;
    if (ls?.multiple) return single * size * ls.multiple;
    return size * (ls || 1.8);
  }
  function label(ls) {
    if (ls?.gap) return '宽';
    const n = ls?.multiple || ls || 1.8;
    return Number.isInteger(n) ? n.toFixed(1) : String(n);
  }
  function css(ls) {
    return ls?.gap ? `calc(${single}em + ${ls.gap}px)` : String(height(ls,1));
  }
  // Word 自动行距以 1/240 行计；宽行距按该段最大字号换算为 1/20 磅。
  function word(ls, size) {
    if (ls?.gap) return `w:line="${Math.round(height(ls,size)*15)}" w:lineRule="atLeast"`;
    return `w:line="${Math.round((ls?.multiple || normal.multiple)*240)}" w:lineRule="auto"`;
  }
  const spacing = { single, normal, height, label, css, word };
  if (typeof module !== 'undefined' && module.exports) module.exports = spacing;
  else window.NoteSpacing = spacing;
})();
