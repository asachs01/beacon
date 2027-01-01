import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { showConnectionBanners, showHaSurfaces } from './gating';

const APP = path.resolve(__dirname, '../App.tsx');

describe('demo chrome matches main', () => {
  it('keeps Intercom/Assist/Music in demo and hides Connecting plus the unpaired badge', () => {
    // Demo: HA surfaces on (like main), connection chrome off (like main's !demoMode).
    expect(showHaSurfaces(false, true)).toBe(true);
    expect(showConnectionBanners(false, true)).toBe(false);

    // On-device: both off.
    expect(showHaSurfaces(true, false)).toBe(false);
    expect(showConnectionBanners(true, false)).toBe(false);

    // Paired / local server session: both on.
    expect(showHaSurfaces(false, false)).toBe(true);
    expect(showConnectionBanners(false, false)).toBe(true);
  });

  it('wires App.tsx connecting indicator and badge to connectionBanners, not haUi', () => {
    const source = readFileSync(APP, 'utf8');
    expect(source).toMatch(/showConnectionBanners\(onDeviceMode,\s*demoMode\)/);
    expect(source).toMatch(/showConnectingIndicator\(connected,\s*connectionBanners,\s*haStatus\)/);
    expect(source).toMatch(/\{connectingIndicator && \(/);
    expect(source).toMatch(/\{!connected && !isHaManaged && connectionBanners && \(/);
    expect(source).not.toMatch(/\{!connected && connectionBanners && \(/);
    expect(source).not.toMatch(/\{!connected && haUi && \(/);
    expect(source).not.toMatch(/\{!connected && !isHaManaged && haUi && \(/);
    // Demo still mounts Intercom the same way main does (gated only off on-device).
    expect(source).toMatch(/\{haUi && <IntercomCall/);
    expect(source).toMatch(/\? getDemoEvents\(\)/);
  });
});
