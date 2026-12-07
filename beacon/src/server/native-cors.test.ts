import { describe, expect, it } from 'vitest';
import {
  installNativeCors,
  nativeAppOrigin,
  nativeCorsHeaders,
} from '../../lib/native-cors.cjs';

describe('native app CORS', () => {
  it('allows only the Capacitor origins, with no wildcard or prefix match', () => {
    expect(nativeAppOrigin('https://localhost')).toBe('https://localhost');
    expect(nativeAppOrigin('capacitor://localhost')).toBe('capacitor://localhost');
    for (const origin of [
      'http://localhost',
      'https://localhost:3000',
      'https://localhost.evil.com',
      'https://evil.localhost',
      'http://homeassistant.local:3000',
      'https://evil.example',
      '*',
      '',
      null,
      undefined,
    ]) {
      expect(nativeAppOrigin(origin as string), String(origin)).toBeNull();
      expect(nativeCorsHeaders(origin as string), String(origin)).toBeNull();
    }
  });

  it('replaces any upstream allow-origin, including a wildcard, with the native origin', () => {
    const res = {
      status: 0,
      headers: {} as Record<string, string>,
      writeHead(status: number, headers: Record<string, string>) {
        this.status = status;
        this.headers = headers;
      },
    };
    expect(installNativeCors({ headers: { origin: 'https://localhost' } }, res)).toBe(true);
    res.writeHead(401, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    expect(res.status).toBe(401);
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://localhost');
    expect(res.headers['Access-Control-Allow-Headers']).toContain('Authorization');
    expect(res.headers.Vary).toBe('Origin');
    expect(JSON.stringify(res.headers)).not.toContain('*');
  });

  it('does not wrap responses for any other origin', () => {
    const res = {
      writeHead(status: number, headers: Record<string, string>) {
        return { status, headers };
      },
    };
    expect(installNativeCors({ headers: { origin: 'https://localhost.evil.com' } }, res)).toBe(false);
    expect(installNativeCors({ headers: { origin: 'http://homeassistant.local:3000' } }, res)).toBe(false);
  });
});
