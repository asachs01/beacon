/**
 * Thin launcher for repo checkouts. package.json sets "type": "module", so a
 * CommonJS server.js would fail with `require is not defined`. The real server
 * is server.cjs (also what Docker and the Home Assistant add-on run).
 *
 * Prefer: npm start   or   node server.cjs
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('./server.cjs').startBeaconServer();
