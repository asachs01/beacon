import { describe, expect, it } from 'vitest';
import { DEFAULT_WEATHER_ENTITY } from '../config';
import {
  computeSetupChecklistProgress,
  evaluateSetupChecklist,
  haSetupStepsUnavailable,
  isSetupChecklistComplete,
  setupChecklistItemsForMode,
} from './setup-checklist';

describe('setup checklist progress', () => {
  it('marks required steps from household state', () => {
    expect(computeSetupChecklistProgress({
      memberCount: 0,
      haCalendarCount: 0,
      weatherEntity: '',
      hasFamilyPin: false,
    })).toEqual({
      family: false,
      calendars: false,
      weather: false,
      pin: false,
    });

    expect(computeSetupChecklistProgress({
      memberCount: 2,
      haCalendarCount: 1,
      weatherEntity: 'weather.forecast_home',
      hasFamilyPin: true,
    })).toEqual({
      family: true,
      calendars: true,
      weather: true,
      pin: true,
    });
  });

  it.each(['weather.home', ' weather.home ', DEFAULT_WEATHER_ENTITY, '', '  '])(
    'leaves weather unchecked when nobody has configured it (%j)',
    (weatherEntity) => {
      const input = { memberCount: 0, haCalendarCount: 0, weatherEntity, hasFamilyPin: false };
      expect(computeSetupChecklistProgress(input).weather).toBe(false);
      expect(computeSetupChecklistProgress({ ...input, weatherConnected: false }).weather).toBe(false);
    },
  );

  it('checks weather once the user picks another entity', () => {
    expect(computeSetupChecklistProgress({
      memberCount: 0,
      haCalendarCount: 0,
      weatherEntity: 'weather.backyard',
      hasFamilyPin: false,
    }).weather).toBe(true);
  });

  it('checks weather when the default entity really returns weather', () => {
    expect(computeSetupChecklistProgress({
      memberCount: 0,
      haCalendarCount: 0,
      weatherEntity: 'weather.home',
      weatherConnected: true,
      hasFamilyPin: false,
    }).weather).toBe(true);
  });

  it.each(['', DEFAULT_WEATHER_ENTITY])(
    'never blocks standalone on-device installs on the HA weather step (%j)',
    (weatherEntity) => {
      // On-device weather comes from Open-Meteo and a saved location, not an HA
      // entity, so the HA weather step must count as done there (#379 review).
      const input = {
        memberCount: 1,
        haCalendarCount: 0,
        weatherEntity,
        weatherConnected: false,
        hasFamilyPin: false,
        onDeviceMode: true,
      };
      expect(computeSetupChecklistProgress(input).weather).toBe(true);
      expect(computeSetupChecklistProgress(input).calendars).toBe(true);
      expect(isSetupChecklistComplete(computeSetupChecklistProgress(input))).toBe(true);
    },
  );

  it('treats family PIN as optional for overall completion', () => {
    const withoutPin = computeSetupChecklistProgress({
      memberCount: 1,
      haCalendarCount: 1,
      weatherEntity: 'weather.forecast_home',
      hasFamilyPin: false,
    });
    expect(isSetupChecklistComplete(withoutPin)).toBe(true);
    expect(withoutPin.pin).toBe(false);
  });
});

describe('evaluateSetupChecklist', () => {
  const emptyFresh = {
    loaded: true,
    dismissed: false,
    active: false,
    memberCount: 0,
    haCalendarCount: 0,
    weatherEntity: 'weather.home',
    hasFamilyPin: false,
  };

  it('offers the checklist on a fresh empty household', () => {
    const result = evaluateSetupChecklist(emptyFresh);
    expect(result.show).toBe(true);
    expect(result.shouldActivate).toBe(true);
    expect(result.shouldAutoDismiss).toBe(false);
  });

  it('keeps showing after activation even once members exist', () => {
    const result = evaluateSetupChecklist({
      ...emptyFresh,
      active: true,
      memberCount: 1,
      haCalendarCount: 0,
    });
    expect(result.show).toBe(true);
    expect(result.shouldActivate).toBe(false);
  });

  it('does not interrupt an already configured household', () => {
    const result = evaluateSetupChecklist({
      ...emptyFresh,
      memberCount: 3,
      haCalendarCount: 2,
    });
    expect(result.show).toBe(false);
    expect(result.shouldActivate).toBe(false);
  });

  it('hides after dismiss and never re-offers', () => {
    const result = evaluateSetupChecklist({
      ...emptyFresh,
      dismissed: true,
      active: true,
    });
    expect(result.show).toBe(false);
  });

  it('auto-dismisses when required steps are complete', () => {
    const result = evaluateSetupChecklist({
      ...emptyFresh,
      active: true,
      memberCount: 1,
      haCalendarCount: 1,
      weatherEntity: 'weather.forecast_home',
      hasFamilyPin: false,
    });
    expect(result.show).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.shouldAutoDismiss).toBe(true);
  });

  it('keeps showing when only the default weather entity is left', () => {
    const almostDone = {
      ...emptyFresh,
      active: true,
      memberCount: 1,
      haCalendarCount: 1,
    };
    const result = evaluateSetupChecklist(almostDone);
    expect(result.show).toBe(true);
    expect(result.complete).toBe(false);
    expect(result.shouldAutoDismiss).toBe(false);
    expect(evaluateSetupChecklist({ ...almostDone, weatherConnected: true }).shouldAutoDismiss).toBe(true);
  });

  it('waits for data to load and skips demo or guest mode', () => {
    expect(evaluateSetupChecklist({ ...emptyFresh, loaded: false }).show).toBe(false);
    expect(evaluateSetupChecklist({ ...emptyFresh, demoMode: true }).show).toBe(false);
    expect(evaluateSetupChecklist({ ...emptyFresh, guestActive: true }).show).toBe(false);
  });
});

describe('Docker standalone without Home Assistant (#379)', () => {
  it('treats the HA calendar and weather steps as unavailable when HA is not configured', () => {
    expect(haSetupStepsUnavailable(false, 'not_configured')).toBe(true);
    expect(haSetupStepsUnavailable(true, 'connected')).toBe(true);
    expect(haSetupStepsUnavailable(false, 'connected')).toBe(false);
    // HA configured but temporarily down still needs the HA steps.
    expect(haSetupStepsUnavailable(false, 'disconnected')).toBe(false);
  });

  it('lets a no-HA server install finish the checklist with only the family step', () => {
    const noHa = haSetupStepsUnavailable(false, 'not_configured');
    const evaluation = evaluateSetupChecklist({
      loaded: true,
      dismissed: false,
      active: true,
      memberCount: 1,
      haCalendarCount: 0,
      weatherEntity: DEFAULT_WEATHER_ENTITY,
      weatherConnected: false,
      hasFamilyPin: false,
      onDeviceMode: noHa,
    });
    expect(evaluation.complete).toBe(true);
    expect(setupChecklistItemsForMode(noHa).map((item) => item.id)).toEqual(['family', 'pin']);
  });
});
