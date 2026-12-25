// 只处理时间分隔符，保留“复盘：第一次”等标题中的中文标点。
(function () {
  function normalizeNoteTitle(title) {
    if (typeof title !== 'string') return title;
    return title.replace(/(^|[^0-9])([01]?\d|2[0-3])[:：]([0-5]\d)(?:[:：]([0-5]\d))?(?!\d)/g,
      (_, prefix, hour, minute, second) => prefix + hour + '.' + minute + (second ? '.' + second : ''));
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = normalizeNoteTitle;
  else window.normalizeNoteTitle = normalizeNoteTitle;
})();
