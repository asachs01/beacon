import { afterEach, describe, expect, it } from 'vitest';
import {
  isBeaconOwnOrigin,
  isMixedContentUrl,
  rewriteAddonUrl,
  setAddonBaseUrl,
} from './addon-connection';

const ADDON = 'http://homeassistant.local:3000';

describe('add-on base URL', () => {
  afterEach(() => {
    setAddonBaseUrl(null);
  });

  it('rewrites Beacon API, media, and websocket URLs onto the stored origin', () => {
    setAddonBaseUrl(`${ADDON}/`);
    expect(rewriteAddonUrl('/api/states')).toBe(`${ADDON}/api/states`);
    expect(rewriteAddonUrl('/api/media_source/local/a.jpg?v=1'))
      .toBe(`${ADDON}/api/media_source/local/a.jpg?v=1`);
    expect(rewriteAddonUrl('/beacon-api/google-photos/file/abc/one.jpg'))
      .toBe(`${ADDON}/beacon-api/google-photos/file/abc/one.jpg`);
    expect(rewriteAddonUrl('/beacon-auth/pair')).toBe(`${ADDON}/beacon-auth/pair`);
    expect(rewriteAddonUrl('/beacon-data/beacon-settings')).toBe(`${ADDON}/beacon-data/beacon-settings`);

    const pageSocket = `${window.location.origin.replace(/^http/, 'ws')}/api/websocket`;
    expect(rewriteAddonUrl(pageSocket)).toBe(`${ADDON.replace(/^http/, 'ws')}/api/websocket`);
    expect(rewriteAddonUrl(`${ADDON}/api/states`)).toBe(`${ADDON}/api/states`);
  });

  it('does not rewrite another host, even when the URL contains the add-on text', () => {
    setAddonBaseUrl(ADDON);
    const others = [
      'https://ha.local/api/states',
      'http://homeassistant.local:3000.evil.com/api/states',
      'http://homeassistant.local:3001/api/media_source/local/a.jpg',
      'https://homeassistant.local:3000/api/states',
      'http://evil.example/api/states?next=http://homeassistant.local:3000',
      'http://not-homeassistant.local:3000/beacon-ws/ha',
      'https://cdn.example/photo.jpg',
    ];
    for (const url of others) {
      expect(rewriteAddonUrl(url), url).toBe(url);
    }
    expect(rewriteAddonUrl('/favicon.ico')).toBe('/favicon.ico');
  });

  it('treats only the exact add-on origin as Beacon', () => {
    setAddonBaseUrl(ADDON);
    expect(isBeaconOwnOrigin(ADDON)).toBe(true);
    expect(isBeaconOwnOrigin('http://homeassistant.local:3000.evil.com')).toBe(false);
    expect(isBeaconOwnOrigin('http://homeassistant.local:3001')).toBe(false);
    expect(isBeaconOwnOrigin('https://homeassistant.local:3000')).toBe(false);
    expect(isBeaconOwnOrigin(window.location.origin)).toBe(false);
    expect(isBeaconOwnOrigin('http://evil.example')).toBe(false);

    setAddonBaseUrl(null);
    expect(isBeaconOwnOrigin(window.location.origin)).toBe(true);
    expect(isBeaconOwnOrigin('http://homeassistant.local:3000')).toBe(false);
  });

  it('flags HTTP add-on URLs opened from an HTTPS page as mixed content', () => {
    expect(isMixedContentUrl('http://homeassistant.local:3000', 'https:')).toBe(true);
    expect(isMixedContentUrl('https://homeassistant.local:3000', 'https:')).toBe(false);
    expect(isMixedContentUrl('http://homeassistant.local:3000', 'http:')).toBe(false);
    expect(isMixedContentUrl('HTTP://homeassistant.local:3000', 'https:')).toBe(true);
  });
});
