/** True when this device exposes the Web Speech API at all. */
export function speechSynthesisPresent(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.speechSynthesis?.getVoices === 'function';
}

/**
 * Voices load asynchronously on some WebViews (including Portal).
 * Resolves false when none arrive, so the speaker stays hidden.
 */
export function voicesAvailable(timeoutMs = 800): Promise<boolean> {
  if (!speechSynthesisPresent()) return Promise.resolve(false);
  const synth = window.speechSynthesis;
  if (synth.getVoices().length > 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      synth.removeEventListener('voiceschanged', onVoices);
      resolve(ok);
    };
    const onVoices = () => finish(synth.getVoices().length > 0);
    synth.addEventListener('voiceschanged', onVoices);
    window.setTimeout(() => finish(synth.getVoices().length > 0), timeoutMs);
    try {
      synth.getVoices();
    } catch {
      finish(false);
    }
  });
}

export function speakAloud(text: string): void {
  if (!speechSynthesisPresent() || !text.trim()) return;
  const synth = window.speechSynthesis;
  if (synth.getVoices().length === 0) return;
  const utterance = new SpeechSynthesisUtterance(text);
  synth.cancel();
  synth.speak(utterance);
}
