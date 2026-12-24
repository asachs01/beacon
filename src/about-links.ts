/**
 * Legal pages linked from Settings → About.
 * Both URLs live in this one constant so the About screen does not inline them.
 */
export const ABOUT_LEGAL_LINKS = {
  privacyPolicy: 'https://beaconfamily.app/docs/privacy/',
  termsOfUse: 'https://beaconfamily.app/docs/terms/',
} as const;

/** Pairing docs linked from the Pair this device screen. */
export const PAIRING_DOCS_URL = 'https://beaconfamily.app/docs/getting-started/pairing/';
