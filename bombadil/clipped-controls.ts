/**
 * Finds controls whose text is cut off or squeezed.
 *
 * Shared by the standalone Bombadil property and the Playwright regression
 * test (`src/components/settings-clipping.test.tsx`), which stringifies this
 * function into the page. Keep it self-contained: no imports, and no
 * references to anything outside the function body.
 *
 * Filters are listed in `bombadil/FALSE_ALARMS.md`.
 */
export function findClippedControls(document: Document, window: Window): string[] {
  /** Narrower than this, a wrapped description is an unreadable column (#369). */
  const MIN_WRAPPED_TEXT_WIDTH = 150;
  /** Sub-pixel layout can report a 1px difference on text that fits. */
  const TOLERANCE_PX = 1;
  const hits: string[] = [];

  const isShown = (el: Element): boolean => {
    if (el.closest('[aria-hidden="true"], [hidden]')) return false;
    const style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const describe = (el: Element, text: string): string => {
    const classes = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean);
    const name = [el.tagName.toLowerCase(), ...classes].join('.');
    return `${name} "${text.replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
  };

  // Buttons, labels and segmented controls: content wider than the box.
  const boxes = document.querySelectorAll(
    'button, [role="button"], a.settings-btn, label, .settings-row-label, .settings-segment, .settings-row > *',
  );
  for (const el of boxes) {
    // Form fields report their own scrolling text; they are measured below.
    if (el.matches('input, select, textarea')) continue;
    // The active tab's indicator bar is drawn outside the button on purpose.
    if (el.matches('.sidebar-icon--active')) continue;
    // Inline boxes have no clientWidth to compare against.
    if (el.clientWidth === 0 || !isShown(el)) continue;
    if (el.scrollWidth > el.clientWidth + TOLERANCE_PX) {
      hits.push(`clipped ${describe(el, el.textContent || '')} ${el.scrollWidth}>${el.clientWidth}`);
    }
  }

  // scrollWidth does not cover placeholders or a closed select's text, so
  // measure those against the field's content box.
  const canvas = document.createElement('canvas').getContext('2d');
  for (const el of document.querySelectorAll('input, select')) {
    if (!canvas || !isShown(el)) continue;
    let text = '';
    if (el.tagName === 'SELECT') {
      const select = el as HTMLSelectElement;
      // A chosen entity or calendar has a user-supplied name of any length.
      if (select.value === '') text = select.selectedOptions[0]?.text ?? '';
    } else {
      const input = el as HTMLInputElement;
      if (input.value === '') text = input.placeholder;
    }
    if (!text) continue;
    const style = window.getComputedStyle(el);
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const needed = canvas.measureText(text).width;
    // Not clientWidth: newer Chrome leaves an input's padding out of it.
    const room = (el as HTMLElement).offsetWidth
      - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)
      - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    if (needed > room + TOLERANCE_PX) {
      hits.push(`clipped ${describe(el, text)} ${Math.ceil(needed)}>${Math.floor(room)}`);
    }
  }

  // Settings rows: description crushed into a thin column beside its control.
  for (const el of document.querySelectorAll('.settings-row .settings-row-sublabel')) {
    if (!isShown(el) || el.clientWidth === 0 || el.clientWidth >= MIN_WRAPPED_TEXT_WIDTH) continue;
    // Count per text node: status lines stacked on purpose are not a wrap.
    let lines = 0;
    const texts = document.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    while (texts.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      lines = Math.max(lines, tops.size);
    }
    if (lines > 1) {
      hits.push(`squeezed ${describe(el, el.textContent || '')} ${el.clientWidth}px wide, ${lines} lines`);
    }
  }

  return hits;
}
