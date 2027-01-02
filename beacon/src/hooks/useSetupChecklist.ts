import { useCallback, useEffect, useState } from 'react';
import { loadData, loadDataSync, saveData } from '../api/beacon-store';
import {
  DEFAULT_SETUP_CHECKLIST_STATE,
  evaluateSetupChecklist,
  SETUP_CHECKLIST_STORAGE_KEY,
  type SetupChecklistPersisted,
  type SetupChecklistProgress,
} from '../display/setup-checklist';

export function useSetupChecklist(input: {
  loaded: boolean;
  memberCount: number;
  haCalendarCount: number;
  weatherEntity: string;
  weatherConnected: boolean;
  hasFamilyPin: boolean;
  demoMode: boolean;
  guestActive: boolean;
  onDeviceMode?: boolean;
}): {
  show: boolean;
  progress: SetupChecklistProgress;
  dismiss: () => void;
} {
  const [persisted, setPersisted] = useState<SetupChecklistPersisted>(() =>
    loadDataSync(SETUP_CHECKLIST_STORAGE_KEY, DEFAULT_SETUP_CHECKLIST_STATE),
  );
  const [stateLoaded, setStateLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadData(SETUP_CHECKLIST_STORAGE_KEY, DEFAULT_SETUP_CHECKLIST_STATE).then((data) => {
      if (cancelled) return;
      setPersisted({
        dismissed: !!data?.dismissed,
        active: !!data?.active,
      });
      setStateLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const evaluation = evaluateSetupChecklist({
    loaded: input.loaded && stateLoaded,
    dismissed: persisted.dismissed,
    active: persisted.active,
    memberCount: input.memberCount,
    haCalendarCount: input.haCalendarCount,
    weatherEntity: input.weatherEntity,
    weatherConnected: input.weatherConnected,
    hasFamilyPin: input.hasFamilyPin,
    demoMode: input.demoMode,
    guestActive: input.guestActive,
    onDeviceMode: input.onDeviceMode,
  });

  const persist = useCallback((next: SetupChecklistPersisted) => {
    setPersisted(next);
    void saveData(SETUP_CHECKLIST_STORAGE_KEY, next);
  }, []);

  useEffect(() => {
    if (evaluation.shouldActivate && !persisted.active) {
      persist({ ...persisted, active: true });
    }
  }, [evaluation.shouldActivate, persist, persisted]);

  useEffect(() => {
    if (evaluation.shouldAutoDismiss && !persisted.dismissed) {
      persist({ dismissed: true, active: false });
    }
  }, [evaluation.shouldAutoDismiss, persist, persisted]);

  const dismiss = useCallback(() => {
    persist({ dismissed: true, active: false });
  }, [persist]);

  return {
    show: evaluation.show,
    progress: evaluation.progress,
    dismiss,
  };
}
