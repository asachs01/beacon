import { describe, expect, it } from 'vitest';
import {
  computeSetupChecklistProgress,
  evaluateSetupChecklist,
  isSetupChecklistComplete,
  setupChecklistItemsForMode,
} from '../display/setup-checklist';

describe('setup checklist on-device', () => {
  it('hides HA calendar and weather steps in on-device mode', () => {
    const items = setupChecklistItemsForMode(true).map((item) => item.id);
    expect(items).toEqual(['family', 'pin']);
    expect(setupChecklistItemsForMode(false).map((i) => i.id)).toEqual([
      'family',
      'calendars',
      'weather',
      'pin',
    ]);
  });

  it('completes without HA calendars or weather when on-device', () => {
    const onDevice = computeSetupChecklistProgress({
      memberCount: 1,
      haCalendarCount: 0,
      weatherEntity: '',
      hasFamilyPin: false,
      onDeviceMode: true,
    });
    expect(onDevice.calendars).toBe(true);
    expect(onDevice.weather).toBe(true);
    expect(isSetupChecklistComplete(onDevice, true)).toBe(true);

    const server = computeSetupChecklistProgress({
      memberCount: 1,
      haCalendarCount: 0,
      weatherEntity: '',
      hasFamilyPin: false,
      onDeviceMode: false,
    });
    expect(isSetupChecklistComplete(server, false)).toBe(false);
  });

  it('still offers the checklist for an empty on-device household', () => {
    const evaluation = evaluateSetupChecklist({
      loaded: true,
      dismissed: false,
      active: false,
      memberCount: 0,
      haCalendarCount: 0,
      weatherEntity: '',
      hasFamilyPin: false,
      onDeviceMode: true,
    });
    expect(evaluation.show).toBe(true);
    expect(evaluation.shouldActivate).toBe(true);
  });
});
