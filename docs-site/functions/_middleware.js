// Cloudflare Pages Function: www.<docs host> -> https://<docs host>
// 301, path and query kept. Host-based redirects can't be expressed in
// _redirects, so this lives here. Pages only picks up functions/ when the
// deploy runs from docs-site/ (see deploy-docs-cloudflare.yml). The host
// comes from site.config.mjs so the host is only defined in one place.
import { SITE_URL } from '../site.config.mjs';

const apex = new URL(SITE_URL);

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === `www.${apex.hostname}`) {
    url.hostname = apex.hostname;
    url.protocol = apex.protocol;
    url.port = apex.port;
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
