import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('Android keep screen on', () => {
  it('sets FLAG_KEEP_SCREEN_ON in MainActivity.onCreate before the WebView setup', () => {
    const source = readFileSync(
      join(root, 'android/app/src/main/java/com/sachshaus/beacon/MainActivity.java'),
      'utf8',
    );
    expect(source).toContain('import android.view.WindowManager;');
    expect(source).toContain('import androidx.activity.EdgeToEdge;');
    const onCreate = source.slice(source.indexOf('void onCreate'));
    const edgeAt = onCreate.indexOf('EdgeToEdge.enable(this);');
    const superAt = onCreate.indexOf('super.onCreate(savedInstanceState);');
    const flag = 'getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);';
    const flagAt = onCreate.indexOf(flag);
    const bridgeAt = onCreate.indexOf('if (bridge == null || bridge.getWebView() == null)');
    expect(edgeAt).toBeGreaterThan(-1);
    expect(superAt).toBeGreaterThan(edgeAt);
    expect(flagAt).toBeGreaterThan(superAt);
    expect(bridgeAt).toBeGreaterThan(flagAt);
  });
});
