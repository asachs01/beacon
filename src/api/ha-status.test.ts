import { describe, expect, it } from 'vitest';
import {
  coerceHaStatus,
  haConnectionStatusFromPayload,
} from './ha-status';

describe('coerceHaStatus', () => {
  it('accepts a valid payload', () => {
    expect(coerceHaStatus({ configured: false, ok: false, mode: 'standalone' })).toEqual({
      configured: false,
      ok: false,
      mode: 'standalone',
    });
  });

  it('rejects missing fields and unknown modes', () => {
    expect(coerceHaStatus({ configured: true, ok: true })).toBeNull();
    expect(coerceHaStatus({ configured: true, ok: true, mode: 'lab' })).toBeNull();
    expect(coerceHaStatus(null)).toBeNull();
  });
});

describe('haConnectionStatusFromPayload', () => {
  it('maps configured/ok to Settings labels', () => {
    expect(haConnectionStatusFromPayload(null)).toBe('disconnected');
    expect(haConnectionStatusFromPayload({ configured: false, ok: false, mode: 'standalone' }))
      .toBe('not_configured');
    expect(haConnectionStatusFromPayload({ configured: true, ok: false, mode: 'addon' }))
      .toBe('not_reachable');
    expect(haConnectionStatusFromPayload({ configured: true, ok: true, mode: 'addon' }))
      .toBe('connected');
  });
});
