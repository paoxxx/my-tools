// The editor and the PDF dialog share the same edge, timing and hover behavior.
window.createTopDrawer = function (drawer, surface, enabled, busy) {
  const edgeHeight = 6, hideDelay = 1500;
  let timer;
  function hide() {
    clearTimeout(timer);
    drawer.classList.remove('shown');
  }
  function scheduleHide() {
    clearTimeout(timer);
    if (!drawer.classList.contains('shown')) return;
    timer = setTimeout(() => {
      if (drawer.matches(':hover') || drawer.querySelector(':active') || busy()) return;
      hide();
    }, hideDelay);
  }
  function reveal() {
    drawer.classList.add('shown');
    scheduleHide();
  }
  function atEdge(e) {
    return e.clientY >= 0 && e.clientY < edgeHeight && enabled();
  }
  surface.addEventListener('pointermove', e => {
    if (!e.buttons && atEdge(e)) reveal();
  }, true);
  surface.addEventListener('pointerdown', e => {
    if (e.button === 0 && atEdge(e) && (surface === window || e.pointerType !== 'mouse')) {
      e.preventDefault();
      e.stopPropagation();
      reveal();
    }
  }, true);
  drawer.addEventListener('pointerenter', () => clearTimeout(timer));
  drawer.addEventListener('pointerleave', scheduleHide);
  for (const type of ['pointerup','pointercancel','focusout','dragend','drop']) {
    drawer.addEventListener(type, scheduleHide, true);
  }
  return {hide, reveal, scheduleHide};
};
