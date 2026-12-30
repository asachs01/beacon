import { describe, expect, it, vi } from 'vitest';
import {
  SETUP_CHECKLIST_OVERLAY,
  SETUP_CHECKLIST_SKIP_NAME,
  dismissSetupChecklist,
} from '../../scripts/ui-audit.mjs';

function createMockPage({ skipFails = false, overlayNeverShows = false } = {}) {
  const overlayState = { visible: !overlayNeverShows };
  const skip = {
    waitFor: vi.fn(async () => {
      if (!overlayState.visible) throw new Error('skip not visible');
    }),
    click: vi.fn(async () => {
      if (skipFails) throw new Error('click intercepted');
      overlayState.visible = false;
    }),
  };
  const overlay = {
    waitFor: vi.fn(async ({ state }: { state: string }) => {
      if (state === 'visible') {
        if (!overlayState.visible) throw new Error('overlay not visible');
        return;
      }
      if (state === 'hidden' || state === 'detached') {
        if (overlayState.visible) throw new Error('overlay still visible');
        return;
      }
    }),
  };

  return {
    page: {
      locator: vi.fn((sel: string) => {
        expect(sel).toBe(SETUP_CHECKLIST_OVERLAY);
        return overlay;
      }),
      getByRole: vi.fn((role: string, opts: { name: string }) => {
        expect(role).toBe('button');
        expect(opts.name).toBe(SETUP_CHECKLIST_SKIP_NAME);
        return skip;
      }),
    },
    overlay,
    skip,
    overlayState,
  };
}

describe('dismissSetupChecklist', () => {
  it('clicks Skip for now and waits for the overlay to hide', async () => {
    const { page, skip, overlay } = createMockPage();
    const onShown = vi.fn();

    const result = await dismissSetupChecklist(page, { onShown });

    expect(result).toEqual({ dismissed: true });
    expect(onShown).toHaveBeenCalledTimes(1);
    expect(page.locator).toHaveBeenCalledWith(SETUP_CHECKLIST_OVERLAY);
    expect(page.getByRole).toHaveBeenCalledWith('button', { name: SETUP_CHECKLIST_SKIP_NAME });
    expect(skip.click).toHaveBeenCalledTimes(1);
    expect(overlay.waitFor).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'hidden' }),
    );
  });

  it('fails when the checklist never appears', async () => {
    const { page } = createMockPage({ overlayNeverShows: true });
    await expect(dismissSetupChecklist(page, { timeoutMs: 50 })).rejects.toThrow(
      /setup checklist overlay not shown/i,
    );
  });

  it('fails when Skip cannot dismiss the overlay', async () => {
    const { page } = createMockPage({ skipFails: true });
    await expect(dismissSetupChecklist(page)).rejects.toThrow(/click intercepted/i);
  });
});
