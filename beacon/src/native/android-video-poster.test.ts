import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('Android WebView default video poster', () => {
  it('overrides getDefaultVideoPoster with a 1×1 transparent bitmap', () => {
    const source = readFileSync(
      join(root, 'android/app/src/main/java/com/sachshaus/beacon/BeaconMediaWebChromeClient.java'),
      'utf8',
    );
    expect(source).toContain('import android.graphics.Bitmap;');
    expect(source).toContain('public Bitmap getDefaultVideoPoster()');
    expect(source).toContain('Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)');
    const overrideAt = source.indexOf('public Bitmap getDefaultVideoPoster()');
    const permissionAt = source.indexOf('public void onPermissionRequest');
    expect(overrideAt).toBeGreaterThan(-1);
    expect(permissionAt).toBeGreaterThan(overrideAt);
  });
});
