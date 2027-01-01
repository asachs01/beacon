import { describe, expect, it } from 'vitest';
import {
  dashboardEditPinRequired,
  dashboardEditVisible,
  normalizeDashboardEditAccess,
} from './dashboard-edit-access';

describe('dashboard edit access (#385)', () => {
  it('normalizes unknown values to open', () => {
    expect(normalizeDashboardEditAccess('pin')).toBe('pin');
    expect(normalizeDashboardEditAccess('hidden')).toBe('hidden');
    expect(normalizeDashboardEditAccess('open')).toBe('open');
    expect(normalizeDashboardEditAccess('nope')).toBe('open');
    expect(normalizeDashboardEditAccess(undefined)).toBe('open');
  });

  it('hides the button for guests and when access is hidden', () => {
    expect(dashboardEditVisible('open', false)).toBe(true);
    expect(dashboardEditVisible('pin', false)).toBe(true);
    expect(dashboardEditVisible('hidden', false)).toBe(false);
    expect(dashboardEditVisible('open', true)).toBe(false);
    expect(dashboardEditVisible('pin', true)).toBe(false);
  });

  it('requires a family PIN only in pin mode when one is configured', () => {
    expect(dashboardEditPinRequired('open', [{ hasPin: true }])).toBe(false);
    expect(dashboardEditPinRequired('hidden', [{ hasPin: true }])).toBe(false);
    expect(dashboardEditPinRequired('pin', [])).toBe(false);
    expect(dashboardEditPinRequired('pin', [{ hasPin: true }])).toBe(true);
    expect(dashboardEditPinRequired('pin', [{ pin: '1234' }])).toBe(true);
  });
});
