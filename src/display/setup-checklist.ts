/**
 * First-run setup checklist visibility and completion (issue #339).
 *
 * Shown after pairing on a fresh / empty household. Existing households with
 * family members already configured are never interrupted. Skip/dismiss is
 * persistent so the checklist does not nag again.
 */

import { DEFAULT_WEATHER_ENTITY } from '../config';

export const SETUP_CHECKLIST_STORAGE_KEY = 'beacon_setup_checklist';

export type SetupChecklistItemId = 'family' | 'calendars' | 'weather' | 'pin';

export type SetupChecklistPersisted = {
  /** User chose Skip / Done — never show again. */
  dismissed: boolean;
  /**
   * Checklist was offered on an empty household. Stays true so remaining
   * steps still show after the first family member is added.
   */
  active: boolean;
};

export const DEFAULT_SETUP_CHECKLIST_STATE: SetupChecklistPersisted = {
  dismissed: false,
  active: false,
};

export type SetupChecklistProgress = {
  family: boolean;
  calendars: boolean;
  weather: boolean;
  /** Optional — does not block overall completion. */
  pin: boolean;
};

export type SetupChecklistEvaluation = {
  show: boolean;
  /** Persist `active: true` when offering on a fresh empty household. */
  shouldActivate: boolean;
  /** Persist dismissed when every required step is done. */
  shouldAutoDismiss: boolean;
  progress: SetupChecklistProgress;
  complete: boolean;
};

/** The default entity is filled in on every install, so on its own it is not a choice. */
function isWeatherConfigured(weatherEntity: string, weatherConnected = false): boolean {
  const entity = weatherEntity.trim();
  return weatherConnected || (entity !== '' && entity !== DEFAULT_WEATHER_ENTITY);
}

export function computeSetupChecklistProgress(input: {
  memberCount: number;
  haCalendarCount: number;
  weatherEntity: string;
  /** Home Assistant has returned weather, so the default entity (or discovery) works. */
  weatherConnected?: boolean;
  hasFamilyPin: boolean;
  /** On-device mode cannot complete HA calendar / HA weather steps. */
  onDeviceMode?: boolean;
}): SetupChecklistProgress {
  const onDevice = !!input.onDeviceMode;
  return {
    family: input.memberCount > 0,
    // Treat HA-only steps as done when they are not offered.
    calendars: onDevice ? true : input.haCalendarCount > 0,
    weather: onDevice ? true : isWeatherConfigured(input.weatherEntity, input.weatherConnected),
    pin: input.hasFamilyPin,
  };
}

/** Required steps only — family PIN is optional. */
export function isSetupChecklistComplete(
  progress: SetupChecklistProgress,
  onDeviceMode = false,
): boolean {
  if (onDeviceMode) return progress.family;
  return progress.family && progress.calendars && progress.weather;
}

/**
 * Decide whether the first-run checklist should appear.
 *
 * - Wait until family/settings (and checklist state) have loaded.
 * - Never interrupt demo, guest mode, or a dismissed checklist.
 * - Existing households (`memberCount > 0` before activation) are skipped.
 * - Fresh empty installs are offered; once `active`, keep showing until
 *   skip/complete even after members are added.
 */
export function evaluateSetupChecklist(input: {
  loaded: boolean;
  dismissed: boolean;
  active: boolean;
  memberCount: number;
  haCalendarCount: number;
  weatherEntity: string;
  /** Home Assistant has returned weather, so the default entity (or discovery) works. */
  weatherConnected?: boolean;
  hasFamilyPin: boolean;
  demoMode?: boolean;
  guestActive?: boolean;
  onDeviceMode?: boolean;
}): SetupChecklistEvaluation {
  const progress = computeSetupChecklistProgress(input);
  const complete = isSetupChecklistComplete(progress, !!input.onDeviceMode);

  if (!input.loaded || input.demoMode || input.guestActive || input.dismissed) {
    return {
      show: false,
      shouldActivate: false,
      shouldAutoDismiss: false,
      progress,
      complete,
    };
  }

  if (complete) {
    return {
      show: false,
      shouldActivate: false,
      shouldAutoDismiss: !input.dismissed,
      progress,
      complete,
    };
  }

  // Already configured household upgrading into this feature: do not nag.
  if (!input.active && input.memberCount > 0) {
    return {
      show: false,
      shouldActivate: false,
      shouldAutoDismiss: false,
      progress,
      complete,
    };
  }

  const freshEmpty = !input.active && input.memberCount === 0;
  const show = input.active || freshEmpty;

  return {
    show,
    shouldActivate: freshEmpty,
    shouldAutoDismiss: false,
    progress,
    complete,
  };
}

export const SETUP_CHECKLIST_ITEMS: Array<{
  id: SetupChecklistItemId;
  section: 'family' | 'calendar' | 'integrations';
  optional?: boolean;
}> = [
  { id: 'family', section: 'family' },
  { id: 'calendars', section: 'calendar' },
  { id: 'weather', section: 'integrations' },
  { id: 'pin', section: 'family', optional: true },
];

/**
 * The Home Assistant calendar and weather steps can only be completed with HA.
 * On-device installs have no HA, and a Docker standalone server without HA
 * reports `not_configured`, so hide those steps there instead of leaving a
 * checklist the user can never finish (#379).
 */
export function haSetupStepsUnavailable(onDeviceMode: boolean, haStatus: string): boolean {
  return onDeviceMode || haStatus === 'not_configured';
}

/** HA calendar/weather steps cannot be completed without a server. */
export function setupChecklistItemsForMode(onDeviceMode: boolean): typeof SETUP_CHECKLIST_ITEMS {
  if (!onDeviceMode) return SETUP_CHECKLIST_ITEMS;
  return SETUP_CHECKLIST_ITEMS.filter((item) => item.id === 'family' || item.id === 'pin');
}
