import { loadBuiltinFont, registerFontFace } from '../../fonts/load';

/**
 * Kid Display faces. Plus Jakarta Sans and JetBrains Mono are latin woff2
 * files loaded only on this screen. Inter is the body face the app already ships.
 */
export async function loadKidDisplayFonts(): Promise<void> {
  const [jakarta, mono] = await Promise.all([
    import('@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2?url'),
    import('@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url'),
    loadBuiltinFont('inter'),
  ]);
  await registerFontFace({
    key: 'kid:jakarta',
    family: 'Plus Jakarta Sans',
    weight: '200 800',
    source: `url(${JSON.stringify(jakarta.default)})`,
  });
  await registerFontFace({
    key: 'kid:jetbrains',
    family: 'JetBrains Mono',
    weight: '100 800',
    source: `url(${JSON.stringify(mono.default)})`,
  });
}
