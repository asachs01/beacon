import { afterEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: false }));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
  },
}));

import { openExternalUrl } from './open-external';

describe('openExternalUrl', () => {
  afterEach(() => {
    cap.native = false;
    vi.restoreAllMocks();
  });

  it('opens https links with target=_blank so native shells hand them to the system browser', () => {
    const clicks: Array<{ href: string; target: string; rel: string; native: string | null }> = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const el = create(tag, options);
      if (tag === 'a') {
        vi.spyOn(el, 'click').mockImplementation(() => {
          clicks.push({
            href: (el as HTMLAnchorElement).href,
            target: (el as HTMLAnchorElement).target,
            rel: (el as HTMLAnchorElement).rel,
            native: el.getAttribute('data-beacon-external'),
          });
        });
      }
      return el;
    });

    cap.native = true;
    openExternalUrl('https://open-meteo.com/');
    expect(clicks).toEqual([
      {
        href: 'https://open-meteo.com/',
        target: '_blank',
        rel: 'noopener noreferrer',
        native: '1',
      },
    ]);
  });

  it('ignores non-http(s) URLs', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    openExternalUrl('javascript:alert(1)');
    expect(click).not.toHaveBeenCalled();
  });
});
