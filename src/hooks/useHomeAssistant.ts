import { useState, useEffect, useRef, useCallback } from 'react';
import { HomeAssistantClient } from '../api/homeassistant';
import { getConfig } from '../config';
import { setHaToken } from '../api/ha-rest';
import {
  fetchHaStatus,
  haConnectionStatusFromPayload,
  type HaConnectionStatus,
} from '../api/ha-status';
import { isAddOn, isIngress } from '../utils/ha-env';

function resolveHaUrl(): string {
  const config = getConfig();

  if (config.ha_url && !config.ha_url.includes('supervisor')) return config.ha_url;

  if (isIngress()) {
    try {
      return window.parent.location.origin;
    } catch {
      return window.location.origin;
    }
  }

  return window.location.origin;
}

/**
 * Request an access token from the HA frontend via the ingress postMessage API.
 */
function requestIngressToken(): Promise<string | null> {
  return new Promise((resolve) => {
    if (!isIngress()) {
      resolve(null);
      return;
    }

    const timeout = setTimeout(() => {
      window.removeEventListener('message', handler);
      resolve(null);
    }, 3000);

    // Determine the expected origin for postMessage validation
    let expectedOrigin = '';
    try { expectedOrigin = window.parent.location.origin; } catch { /* cross-origin */ }

    function handler(event: MessageEvent) {
      // Validate origin to prevent token injection from other frames
      if (expectedOrigin && event.origin !== expectedOrigin) return;
      if (event.data?.type === 'auth/token') {
        clearTimeout(timeout);
        window.removeEventListener('message', handler);
        resolve(event.data.access_token || null);
      }
    }

    window.addEventListener('message', handler);

    try {
      window.parent.postMessage({ type: 'auth/request' }, '*');
    } catch {
      clearTimeout(timeout);
      window.removeEventListener('message', handler);
      resolve(null);
    }
  });
}

export function useHomeAssistant() {
  const clientRef = useRef<HomeAssistantClient | null>(null);
  const [connected, setConnected] = useState(false);
  const [haStatus, setHaStatus] = useState<HaConnectionStatus>('disconnected');

  useEffect(() => {
    let cancelled = false;

    async function connect() {
      const config = getConfig();
      let token = config.ha_token;
      const url = resolveHaUrl();

      // Beacon server proxy mode: the browser has no token. Ask the server
      // whether Home Assistant is configured and reachable before claiming
      // Connected. Standalone containers also inject __BEACON_CONFIG__, so
      // isAddOn() alone is not proof that HA answers.
      if (isAddOn() && !token) {
        console.info('Beacon: Proxy mode — checking Home Assistant status via Beacon server.');
        const status = await fetchHaStatus();
        if (cancelled) return;
        const next = haConnectionStatusFromPayload(status);
        setHaStatus(next);
        setConnected(next === 'connected');
        if (next !== 'connected') {
          console.warn(`Beacon: Home Assistant status is ${next}.`);
        }
        return;
      }

      // If no token from config, try requesting one from HA ingress
      if (!token && isIngress()) {
        token = await requestIngressToken() || '';
      }

      if (!token) {
        console.warn('Beacon: No HA token available. Running in demo mode.');
        if (!cancelled) {
          setHaStatus('not_configured');
          setConnected(false);
        }
        return;
      }

      setHaToken(token);

      if (cancelled) return;

      const client = new HomeAssistantClient(url, token);
      client.setConnectionChangeHandler((isConnected) => {
        setConnected(isConnected);
        setHaStatus(isConnected ? 'connected' : 'not_reachable');
      });
      clientRef.current = client;

      client.connect().catch((err) => {
        console.error('Beacon: Failed to connect to Home Assistant', err);
        if (!cancelled) {
          setConnected(false);
          setHaStatus('not_reachable');
        }
      });
    }

    connect();

    return () => {
      cancelled = true;
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, []);

  const getClient = useCallback(() => clientRef.current, []);

  return { client: getClient, connected, haStatus };
}

export type { HaConnectionStatus };
