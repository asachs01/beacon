/**
 * Edit Dashboard access for the advanced dashboard (#385).
 *
 * Guest mode always hides the control. When access is "pin", a family PIN
 * (same verify path as Magic Import / kiosk) is required to enter edit mode
 * if any family member has one. The guest PIN never unlocks edit mode.
 */
import { familyPinConfigured } from './hidden-gesture';

export type DashboardEditAccess = 'open' | 'pin' | 'hidden';

export function normalizeDashboardEditAccess(value: unknown): DashboardEditAccess {
  if (value === 'pin' || value === 'hidden' || value === 'open') return value;
  return 'open';
}

export function dashboardEditVisible(
  access: DashboardEditAccess,
  guestActive: boolean,
): boolean {
  if (guestActive) return false;
  return access !== 'hidden';
}

export function dashboardEditPinRequired(
  access: DashboardEditAccess,
  members: readonly { hasPin?: boolean; pin?: string | null }[],
): boolean {
  return access === 'pin' && familyPinConfigured(members);
}
