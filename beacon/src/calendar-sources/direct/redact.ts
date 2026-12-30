const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._\-+=/]+/gi,
  /Basic\s+[A-Za-z0-9+/=]+/gi,
  /(?:access_token|refresh_token|id_token|client_secret|code_verifier|app[_-]?specific[_-]?password)\s*[:=]\s*[^&\s"]+/gi,
];

/** Strip credentials from any string that might be logged or shown. */
export function redactSecrets(value: string): string {
  let out = value;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, '[redacted]');
  }
  return out;
}

export function safeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return redactSecrets(err.message);
  return fallback;
}
