/* 题本：每次上课手动粘贴一题或整套题；字号可调，一键清空。
   内容保留到主动清空，避免软件意外重启时丢题；界面按钮只用图标。 */
(function () {
  const SIZES = [16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56];
  const saved = (window.Store && window.Store.pref('questions')) || {};
  const cfg = { text: typeof saved.text === 'string' ? saved.text : '', size: SIZES.includes(saved.size) ? saved.size : 28 };
  const persist = () => { if (window.Store) window.Store.pref('questions', cfg); };

  const root = document.createElement('div');
  root.className = 'qb';
  root.innerHTML = `
    <div class="qb-bar">
      <i class="ti ti-clipboard-text qb-mark"></i>
      <button class="qb-btn qb-sm" title="缩小"><i class="ti ti-minus"></i></button>
      <span class="qb-size"></span>
      <button class="qb-btn qb-lg" title="放大"><i class="ti ti-plus"></i></button>
      <button class="qb-btn qb-clear" title="清空"><i class="ti ti-trash"></i></button>
    </div>
    <textarea class="qb-text" data-nodrag placeholder="⌘V" spellcheck="false"></textarea>`;

  const text = root.querySelector('.qb-text');
  const sizeLabel = root.querySelector('.qb-size');
  text.value = cfg.text;
  let saveTimer = 0;
  let firstShow = true;

  function applySize() {
    root.style.setProperty('--qsize', cfg.size + 'px');
    sizeLabel.textContent = cfg.size;
  }
  function step(delta) {
    const index = Math.max(0, SIZES.indexOf(cfg.size));
    cfg.size = SIZES[Math.max(0, Math.min(SIZES.length - 1, index + delta))];
    applySize(); persist(); text.focus(); text.scrollLeft = 0;
  }
  function saveText() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { cfg.text = text.value; persist(); }, 180);
  }

  root.querySelector('.qb-sm').onclick = () => step(-1);
  root.querySelector('.qb-lg').onclick = () => step(1);
  root.querySelector('.qb-clear').onclick = () => {
    clearTimeout(saveTimer);
    text.value = '';
    cfg.text = '';
    persist();
    text.focus();
  };
  text.addEventListener('input', saveText);
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) return;
    if (window.App?.matchSidebarShortcut?.(e, true)) return;
    e.stopPropagation();
  });
  text.addEventListener('pointerdown', (e) => e.stopPropagation());
  window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); cfg.text = text.value; persist(); });

  applySize();
  window.Float.create('questions', {
    content: root, w: 480, h: 360, minW: 260, minH: 180, layer: 10, cls: 'fp-questions',
    onShow: () => setTimeout(() => {
      text.scrollLeft = 0;
      if (firstShow) { text.scrollTop = 0; text.setSelectionRange(0, 0); firstShow = false; }
      text.focus();
    }, 0),
  });
})();
