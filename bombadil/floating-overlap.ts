/**
 * Geometry check behind `floatingControlsStayClear` (#367, #377, #425).
 *
 * Kept free of Bombadil imports so the vitest layout suite can run the same
 * function inside Chromium. It is serialized into the page there, so it must
 * not close over anything in this module. Filters are documented in
 * bombadil/FALSE_ALARMS.md.
 */
export type FloatingOverlap = {
  float: string;
  control: string;
};

export function findFloatingOverlaps(document: Document, window: Window): FloatingOverlap[] {
  const FLOATS = '.voice-assist-mic, .voice-assist-type, .omni-add-fab';
  const CLUSTERS = '.voice-assist, .omni-add';
  const CONTROLS = [
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="dialog"]',
    '[tabindex]:not([tabindex="-1"])',
    '.event-card--clickable',
    '.task-checklist-assignee',
    '.photo-frame-overlay > *',
  ].join(', ');
  // Rounding and the hover scale on the round buttons stay under this.
  const TOLERANCE = 3;

  type Box = { left: number; top: number; right: number; bottom: number };

  const boxOf = (el: Element): Box => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return { left, top, right, bottom };
  };

  const isShown = (el: Element): boolean => {
    if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
    if (window.getComputedStyle(el).visibility !== 'visible') return false;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || Number(style.opacity) === 0) return false;
    }
    const box = boxOf(el);
    return box.right > box.left
      && box.bottom > box.top
      && box.left < window.innerWidth
      && box.right > 0
      && box.top < window.innerHeight
      && box.bottom > 0;
  };

  const isUnderFullScreenLayer = (float: Element): boolean => {
    const box = boxOf(float);
    const top = document.elementFromPoint(
      (box.left + box.right) / 2,
      (box.top + box.bottom) / 2,
    );
    if (!top || float.contains(top)) return false;
    for (let node: Element | null = top; node; node = node.parentElement) {
      if (window.getComputedStyle(node).position !== 'fixed') continue;
      const layer = boxOf(node);
      if (
        layer.left <= 0
        && layer.top <= 0
        && layer.right >= window.innerWidth
        && layer.bottom >= window.innerHeight
      ) {
        return true;
      }
    }
    return false;
  };

  /** Part of the control that is painted, and how far its scrollers can still raise it. */
  const visiblePart = (el: Element): { box: Box; canRise: number } => {
    const box = boxOf(el);
    let canRise = 0;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      const clip = boxOf(node);
      if (style.overflowX !== 'visible') {
        box.left = Math.max(box.left, clip.left);
        box.right = Math.min(box.right, clip.right);
      }
      if (style.overflowY !== 'visible') {
        box.top = Math.max(box.top, clip.top);
        box.bottom = Math.min(box.bottom, clip.bottom);
      }
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        canRise += Math.max(0, node.scrollHeight - node.clientHeight - node.scrollTop);
      }
      if (style.position === 'fixed') break;
    }
    return { box, canRise };
  };

  const nameOf = (el: Element): string => {
    const label = el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 40);
    const className = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    return `${el.tagName.toLowerCase()}${className ? `.${className}` : ''}${label ? ` "${label}"` : ''}`;
  };

  const floats = Array.from(document.querySelectorAll(FLOATS))
    .filter((el) => isShown(el) && !isUnderFullScreenLayer(el));
  if (floats.length === 0) return [];

  const hits: FloatingOverlap[] = [];
  for (const control of Array.from(document.querySelectorAll(CONTROLS))) {
    if (control.matches('.month-day') || !isShown(control)) continue;
    const { box, canRise } = visiblePart(control);
    const naturalBottom = boxOf(control).bottom;
    for (const float of floats) {
      if (float.closest(CLUSTERS)?.contains(control)) continue;
      const target = boxOf(float);
      const width = Math.min(target.right, box.right) - Math.max(target.left, box.left);
      const height = Math.min(target.bottom, box.bottom) - Math.max(target.top, box.top);
      if (width <= TOLERANCE || height <= TOLERANCE) continue;
      if (canRise >= naturalBottom - target.top - TOLERANCE) continue;
      hits.push({ float: nameOf(float), control: nameOf(control) });
    }
  }
  return hits;
}
