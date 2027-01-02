import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from '../i18n';
import { verifyFamilyPin } from '../api/verify-pin';
import {
  HIDDEN_GESTURE_HOT_ZONE_PX,
  HIDDEN_GESTURE_LONG_PRESS_MS,
  HIDDEN_GESTURE_MOVE_CANCEL_PX,
  familyPinConfigured,
  initialHiddenGestureState,
  normalizePin,
  reduceHiddenGesture,
  type HiddenGestureEvent,
  type HiddenGestureOptions,
  type HiddenGestureState,
  type KioskHotCorner,
} from '../display/hidden-gesture';
import { classifyGesturePin, guestExitWithoutPin, guestPinConfigured } from '../display/guest-mode';
import { isOnDeviceMode } from '../on-device/mode';
import { verifyOnDeviceGesturePin } from '../on-device/pins';

export interface HiddenCornerGestureHandle {
  /** Open the same PIN or confirm path the corner gesture uses. */
  request: () => void;
  /** Return to idle so Kid Display can show the parent menu after unlock. */
  reset: () => void;
}

interface HiddenCornerGestureProps {
  /** Kiosk reveals navigation. Kid Display asks before leaving the screen. Guest only starts or leaves guest mode. */
  purpose: 'kiosk' | 'kid-display' | 'guest';
  memberName?: string;
  corner: KioskHotCorner;
  members: readonly { hasPin?: boolean; pin?: string | null }[];
  onGrantedChange: (granted: boolean) => void;
  /** Empty means guest mode cannot be started from this gesture. */
  guestPin?: string;
  guestActive?: boolean;
  onEnterGuest?: () => void;
  onExitGuest?: () => void;
  /**
   * Kid Display parent unlock. After a PIN (when set) the caller shows
   * Open Settings / Exit Kid Display. Missing-member lock keeps confirm-to-exit.
   */
  parentMenu?: boolean;
  /** Fired when the PIN or confirm dialog is dismissed without granting. */
  onDismiss?: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement;
}

export const HiddenCornerGesture = forwardRef<HiddenCornerGestureHandle, HiddenCornerGestureProps>(
  function HiddenCornerGesture({
    purpose,
    memberName,
    corner,
    members,
    onGrantedChange,
    guestPin = '',
    guestActive = false,
    onEnterGuest,
    onExitGuest,
    parentMenu = false,
    onDismiss,
  }, ref) {
    const { t } = useTranslation();
    const [state, setState] = useState<HiddenGestureState>(initialHiddenGestureState);
    const [draft, setDraft] = useState('');
    /**
     * Keep the hot zone mounted for the pointer that started a press, even after
     * the gesture grants. Unmounting a captured target mid-touch makes Chromium
     * on Pi kiosk panels drop touchend and invent a stuck mouse pointer, which
     * pins the sidebar hide timer and dim/screensaver awake (#432).
     */
    const [holdingPointer, setHoldingPointer] = useState(false);
    const stateRef = useRef(state);
    stateRef.current = state;
    const onGrantedChangeRef = useRef(onGrantedChange);
    onGrantedChangeRef.current = onGrantedChange;
    const onDismissRef = useRef(onDismiss);
    onDismissRef.current = onDismiss;
    const pressTimer = useRef<number | null>(null);
    const activePointerId = useRef<number | null>(null);
    /** Ignore leftover events from the granting pointer briefly after release (#432). */
    const suppressPointerId = useRef<number | null>(null);
    const suppressPointerUntil = useRef(0);
    const origin = useRef<{ x: number; y: number } | null>(null);
    const pinInputRef = useRef<HTMLInputElement>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const hotZoneRef = useRef<HTMLButtonElement>(null);

    const familyConfigured = familyPinConfigured(members);
    const guestConfigured = guestPinConfigured(guestPin);
    const exitWithoutPin = guestExitWithoutPin({
      guestActive,
      familyPinConfigured: familyConfigured,
      guestPin,
    });
    const optionsRef = useRef<HiddenGestureOptions>({ pinRequired: false, whenNoPin: 'grant' });
    optionsRef.current = {
      // Guest mode must not fall through to an immediate kiosk or Kid Display grant.
      // With no family PIN and no guest PIN, the gesture itself leaves guest mode.
      pinRequired: exitWithoutPin ? false : (familyConfigured || guestConfigured || guestActive),
      whenNoPin: (exitWithoutPin || parentMenu) ? 'grant' : (purpose === 'kid-display' ? 'confirm' : 'grant'),
    };
    const exitWithoutPinRef = useRef(exitWithoutPin);
    exitWithoutPinRef.current = exitWithoutPin;
    const pendingGuestExitRef = useRef(false);
    const membersRef = useRef(members);
    membersRef.current = members;
    const guestPinRef = useRef(guestPin);
    guestPinRef.current = guestPin;
    const guestActiveRef = useRef(guestActive);
    guestActiveRef.current = guestActive;
    const onEnterGuestRef = useRef(onEnterGuest);
    onEnterGuestRef.current = onEnterGuest;
    const onExitGuestRef = useRef(onExitGuest);
    onExitGuestRef.current = onExitGuest;

    const reduce = (event: HiddenGestureEvent) => {
      setState((prev) => {
        const next = reduceHiddenGesture(prev, event, optionsRef.current);
        if (next.phase === 'granted' && exitWithoutPinRef.current) {
          pendingGuestExitRef.current = true;
          return initialHiddenGestureState();
        }
        return next;
      });
    };

    useEffect(() => {
      if (!pendingGuestExitRef.current) return;
      pendingGuestExitRef.current = false;
      onExitGuestRef.current?.();
    });

    const clearPressTimer = () => {
      if (pressTimer.current != null) {
        window.clearTimeout(pressTimer.current);
        pressTimer.current = null;
      }
    };

    const releaseActivePointer = (pointerId?: number) => {
      if (pointerId != null && activePointerId.current != null && pointerId !== activePointerId.current) {
        return false;
      }
      if (activePointerId.current == null && !holdingPointer) return false;
      const capturedId = activePointerId.current;
      activePointerId.current = null;
      setHoldingPointer(false);
      if (capturedId != null) {
        suppressPointerId.current = capturedId;
        suppressPointerUntil.current = Date.now() + 1500;
      }
      const el = hotZoneRef.current;
      if (el && capturedId != null) {
        try {
          if (el.hasPointerCapture?.(capturedId)) el.releasePointerCapture(capturedId);
        } catch { /* jsdom / already released */ }
      }
      return true;
    };

    const isSuppressedPointer = (pointerId: number) => (
      activePointerId.current === pointerId
      || (
        suppressPointerId.current === pointerId
        && Date.now() < suppressPointerUntil.current
      )
    );

    const beginPress = (x?: number, y?: number, pointerId?: number) => {
      if (stateRef.current.phase !== 'idle') return;
      if (pointerId != null) {
        activePointerId.current = pointerId;
        setHoldingPointer(true);
      }
      origin.current = x == null || y == null ? null : { x, y };
      reduce({ type: 'press-start', now: Date.now() });
      clearPressTimer();
      pressTimer.current = window.setTimeout(() => {
        pressTimer.current = null;
        origin.current = null;
        const started = stateRef.current.pressStartedAt ?? Date.now();
        reduce({
          type: 'press-hold-elapsed',
          now: Math.max(Date.now(), started + HIDDEN_GESTURE_LONG_PRESS_MS),
        });
      }, HIDDEN_GESTURE_LONG_PRESS_MS);
    };

    const finishPress = (inside: boolean, pointerId?: number) => {
      const pending = pressTimer.current != null;
      clearPressTimer();
      origin.current = null;
      releaseActivePointer(pointerId);
      if (!pending) return;
      reduce({ type: 'press-end', now: Date.now(), inside });
    };

    const cancelHold = (pointerId?: number) => {
      const pending = pressTimer.current != null;
      clearPressTimer();
      origin.current = null;
      releaseActivePointer(pointerId);
      if (!pending) return;
      reduce({ type: 'press-cancel' });
    };

    const dismissPrompt = () => {
      const phase = stateRef.current.phase;
      reduce({ type: 'cancel' });
      if (phase === 'pin' || phase === 'confirm') onDismissRef.current?.();
    };

    useImperativeHandle(ref, () => ({
      request: () => reduce({ type: 'request', now: Date.now() }),
      reset: () => {
        clearPressTimer();
        origin.current = null;
        activePointerId.current = null;
        setHoldingPointer(false);
        setState(initialHiddenGestureState());
      },
    }), []);

    useEffect(() => {
      onGrantedChangeRef.current(state.phase === 'granted');
    }, [state.phase]);

    const promptPhaseRef = useRef(state.phase);
    useEffect(() => {
      const previous = promptPhaseRef.current;
      promptPhaseRef.current = state.phase;
      // Timeout and a guest PIN both return to idle without Cancel. Callers
      // that hid the kiosk corner for this prompt need that signal.
      if ((previous === 'pin' || previous === 'confirm') && state.phase === 'idle') {
        onDismissRef.current?.();
      }
    }, [state.phase]);

    useEffect(() => () => onGrantedChangeRef.current(false), []);

    // Poll idle hide like the screensaver. A one-shot timeout that fires even
    // 1ms early used to be ignored by idle-elapsed with nothing rescheduling it.
    useEffect(() => {
      if (state.phase === 'idle' || state.lastActivityAt == null) return;
      const id = window.setInterval(() => {
        reduce({ type: 'idle-elapsed', now: Date.now() });
      }, 1000);
      return () => window.clearInterval(id);
      // `reduce` is recreated each render and closes over the latest options ref.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.phase, state.lastActivityAt]);

    // Finish the press on document when the hot zone was removed mid-touch
    // (grant/pin/confirm) or the browser cancelled capture. While still idle the
    // button handlers own tap counting so swipe cancel stays accurate.
    useEffect(() => {
      if (!holdingPointer) return;
      const onEnd = (event: PointerEvent) => {
        if (activePointerId.current != null && event.pointerId !== activePointerId.current) return;
        if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
          cancelHold(event.pointerId);
          return;
        }
        if (stateRef.current.phase === 'idle' && hotZoneRef.current) return;
        finishPress(true, event.pointerId);
      };
      document.addEventListener('pointerup', onEnd, true);
      document.addEventListener('pointercancel', onEnd, true);
      document.addEventListener('lostpointercapture', onEnd, true);
      return () => {
        document.removeEventListener('pointerup', onEnd, true);
        document.removeEventListener('pointercancel', onEnd, true);
        document.removeEventListener('lostpointercapture', onEnd, true);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [holdingPointer]);

    useEffect(() => {
      if (state.phase === 'pin') {
        setDraft('');
        pinInputRef.current?.focus();
      } else if (state.phase === 'confirm') {
        cancelRef.current?.focus();
      }
    }, [state.phase]);

    useEffect(() => {
      const noteActivity = () => reduce({ type: 'activity', now: Date.now() });

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') {
          if (stateRef.current.phase !== 'idle' && !event.repeat) noteActivity();
          return;
        }
        if (event.repeat) return;
        const phase = stateRef.current.phase;
        if (phase === 'pin' || phase === 'confirm') {
          event.preventDefault();
          dismissPrompt();
          return;
        }
        if (phase !== 'idle') {
          noteActivity();
          return;
        }
        if (isTypingTarget(event.target)) return;
        event.preventDefault();
        beginPress();
      };

      const onKeyUp = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        // A short Escape must not count as a tap. Only the full hold reveals.
        cancelHold();
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        clearPressTimer();
      };
      // Listeners read the latest phase and options through refs.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      if (state.phase === 'idle') return;
      const noteActivity = (event: PointerEvent) => {
        // The finger (and Chromium's leftover mouse with the same id) that just
        // granted must not keep resetting the hide timer.
        if (isSuppressedPointer(event.pointerId)) return;
        reduce({ type: 'activity', now: Date.now() });
      };
      window.addEventListener('pointerdown', noteActivity, true);
      window.addEventListener('pointerup', noteActivity, true);
      return () => {
        window.removeEventListener('pointerdown', noteActivity, true);
        window.removeEventListener('pointerup', noteActivity, true);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.phase]);

    const movedTooFar = (x: number, y: number) => {
      const start = origin.current;
      if (!start) return false;
      const dx = x - start.x;
      const dy = y - start.y;
      return dx * dx + dy * dy > HIDDEN_GESTURE_MOVE_CANCEL_PX * HIDDEN_GESTURE_MOVE_CANCEL_PX;
    };

    const applyOutcome = (
      pin: string,
      familyAccepted: boolean,
      guestAccepted?: boolean,
    ) => {
      const outcome = classifyGesturePin({
        pin,
        guestPin: guestPinRef.current,
        guestActive: guestActiveRef.current,
        familyPinConfigured: familyPinConfigured(membersRef.current),
        familyAccepted,
        guestAccepted,
      });
      if (outcome === 'enter-guest') {
        onEnterGuestRef.current?.();
        reduce({ type: 'cancel' });
        return;
      }
      if (outcome === 'exit-guest') {
        onExitGuestRef.current?.();
        reduce({ type: 'cancel' });
        return;
      }
      reduce({
        type: 'submit-pin',
        now: Date.now(),
        accepted: outcome === 'grant-family',
      });
    };

    const submitPin = (pin: string) => {
      setDraft('');
      if (isOnDeviceMode()) {
        void verifyOnDeviceGesturePin(pin).then((result) => {
          if (result.status === 'locked') {
            reduce({ type: 'submit-pin', now: Date.now(), accepted: false, locked: {} });
            return;
          }
          applyOutcome(pin, result.familyAccepted, result.guestAccepted);
        });
        return;
      }
      const entered = normalizePin(pin);
      const guest = normalizePin(guestPinRef.current);
      const guestOk = guestPinConfigured(guestPinRef.current) && entered.length > 0 && entered === guest;
      const needsServer = familyPinConfigured(membersRef.current) && !guestOk;
      if (!needsServer) {
        applyOutcome(pin, false);
        return;
      }
      void verifyFamilyPin(pin).then((result) => {
        if (result.status === 'unreachable') {
          reduce({ type: 'submit-pin', now: Date.now(), accepted: false, unreachable: true });
          return;
        }
        if (result.status === 'locked') {
          reduce({
            type: 'submit-pin',
            now: Date.now(),
            accepted: false,
            locked: { retryAfter: result.retryAfter },
          });
          return;
        }
        applyOutcome(pin, result.status === 'accepted');
      });
    };

    const lockedSeconds = state.pinLocked?.retryAfter ?? 0;
    const pinLockedMessage = lockedSeconds >= 60
      ? t('pairing.locked', { minutes: Math.ceil(lockedSeconds / 60) })
      : t('gesture.pinLocked');
    const pinProblem = state.pinError || state.pinUnreachable || state.pinLocked != null;

    const pinPrompt = guestActive
      ? (familyConfigured ? t('gesture.pinPromptLeaveGuest') : t('gesture.pinPromptLeaveGuestPin'))
      : guestConfigured && purpose === 'kiosk'
        ? t('gesture.pinPromptGuestOrNav')
        : guestConfigured && purpose === 'kid-display'
          ? (parentMenu ? t('gesture.pinPromptGuestOrParent') : t('gesture.pinPromptGuestOrExit'))
          : purpose === 'guest'
            ? t('gesture.pinPromptGuest')
            : purpose === 'kid-display'
              ? (parentMenu ? t('gesture.pinPromptParent') : t('gesture.pinPromptExit'))
              : t('gesture.pinPromptNav');
    const pinSubmit = guestActive
      ? t('gesture.leaveGuest')
      : guestConfigured
        ? t('gesture.continue')
        : purpose === 'kid-display'
          ? (parentMenu ? t('gesture.continue') : t('gesture.exit'))
          : purpose === 'guest'
            ? t('gesture.startGuest')
            : t('gesture.showNavigation');

    const showHotZone = state.phase === 'idle' || holdingPointer;

    return (
      <>
        {showHotZone && (
          <button
            ref={hotZoneRef}
            type="button"
            className={`kiosk-reveal-hotzone kiosk-reveal-hotzone--${corner}`}
            style={{ width: HIDDEN_GESTURE_HOT_ZONE_PX, height: HIDDEN_GESTURE_HOT_ZONE_PX }}
            aria-label={t('gesture.hotZone')}
            aria-describedby="kiosk-reveal-hint"
            aria-keyshortcuts="Escape"
            aria-hidden={state.phase !== 'idle' || undefined}
            tabIndex={state.phase === 'idle' ? undefined : -1}
            onContextMenu={(event) => event.preventDefault()}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              if (stateRef.current.phase !== 'idle') return;
              const el = event.currentTarget;
              try { el.setPointerCapture(event.pointerId); } catch { /* jsdom */ }
              beginPress(event.clientX, event.clientY, event.pointerId);
            }}
            onPointerMove={(event) => {
              if (movedTooFar(event.clientX, event.clientY)) cancelHold(event.pointerId);
            }}
            onPointerUp={(event) => {
              finishPress(!movedTooFar(event.clientX, event.clientY), event.pointerId);
            }}
            onPointerCancel={(event) => cancelHold(event.pointerId)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              if (event.repeat) return;
              event.preventDefault();
              beginPress();
            }}
            onKeyUp={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              finishPress(true);
            }}
          >
            <span id="kiosk-reveal-hint" className="kiosk-reveal-sr">
              {t('gesture.hotZoneHint')}
            </span>
          </button>
        )}

        {state.phase === 'pin' && (
          // No backdrop dismiss: a leftover touch/compat click after the corner
          // gesture (or an on-screen keyboard extension focusing the field) can
          // land on the backdrop and close the PIN before anyone types (#433).
          // Cancel, Escape, and the idle timer still close it.
          <div className="kiosk-reveal-backdrop">
            <form
              role="dialog"
              aria-modal="true"
              aria-labelledby="kiosk-reveal-pin-title"
              className="kiosk-reveal-dialog"
              onSubmit={(event) => {
                event.preventDefault();
                submitPin(draft);
              }}
            >
              <h2 id="kiosk-reveal-pin-title" className="kiosk-reveal-title">{t('gesture.pinTitle')}</h2>
              <p className="kiosk-reveal-copy">{pinPrompt}</p>
              <label className="kiosk-reveal-label" htmlFor="kiosk-reveal-pin">
                {t('gesture.pinLabel')}
              </label>
              <input
                id="kiosk-reveal-pin"
                ref={pinInputRef}
                className="settings-input"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                value={draft}
                aria-invalid={pinProblem || undefined}
                onChange={(event) => {
                  setDraft(event.target.value.replace(/\D/g, '').slice(0, 6));
                  if (pinProblem) {
                    setState((prev) => (
                      prev.pinError || prev.pinUnreachable || prev.pinLocked
                        ? { ...prev, pinError: false, pinUnreachable: false, pinLocked: null }
                        : prev
                    ));
                  }
                }}
              />
              {state.pinUnreachable && (
                <p className="kiosk-reveal-error" role="alert">{t('gesture.pinUnreachable')}</p>
              )}
              {state.pinLocked && (
                <p className="kiosk-reveal-error" role="alert">{pinLockedMessage}</p>
              )}
              {state.pinError && (
                <p className="kiosk-reveal-error" role="alert">{t('gesture.pinError')}</p>
              )}
              <div className="kiosk-reveal-actions">
                <button
                  type="button"
                  className="settings-btn"
                  onClick={() => dismissPrompt()}
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" className="settings-btn settings-btn--primary">
                  {pinSubmit}
                </button>
              </div>
            </form>
          </div>
        )}

        {state.phase === 'confirm' && (
          <div className="kiosk-reveal-backdrop">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="kiosk-reveal-confirm-title"
              className="kiosk-reveal-dialog"
            >
              <h2 id="kiosk-reveal-confirm-title" className="kiosk-reveal-title">
                {t('gesture.confirmExitTitle')}
              </h2>
              <p className="kiosk-reveal-copy">
                {t('gesture.confirmExitBody', { name: memberName ?? '' })}
              </p>
              <div className="kiosk-reveal-actions">
                <button
                  ref={cancelRef}
                  type="button"
                  className="settings-btn"
                  onClick={() => dismissPrompt()}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="settings-btn settings-btn--primary"
                  onClick={() => reduce({ type: 'confirm', now: Date.now() })}
                >
                  {t('gesture.exit')}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  },
);
