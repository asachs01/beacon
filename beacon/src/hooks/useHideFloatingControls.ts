import { useLayoutEffect } from 'react';

const HIDDEN_CLASS = 'floating-controls-hidden';
let openSheets = 0;

/**
 * Hide the fixed voice and Call buttons while the calling sheet is mounted.
 * They live outside the sheet and stack above it, so they would cover its
 * controls. Counted, so closing one sheet does not reveal them over another.
 */
export function useHideFloatingControls(): void {
  useLayoutEffect(() => {
    openSheets += 1;
    document.documentElement.classList.add(HIDDEN_CLASS);
    return () => {
      openSheets -= 1;
      if (openSheets === 0) document.documentElement.classList.remove(HIDDEN_CLASS);
    };
  }, []);
}
