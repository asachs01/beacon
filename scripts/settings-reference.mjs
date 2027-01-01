/**
 * Build the settings reference from useSettings defaults, English labels,
 * and the Home Assistant add-on options. The page is committed; CI fails
 * when this output drifts from the source.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const OUTPUT = path.join(root, 'docs-site/src/content/docs/reference/settings.md');

/** label/description keys are English UI strings. A literal is used only when the UI has no locale key. */
const COPY = {
  familyName: { labelKey: 'settings.general.familyNameLabel', descriptionKey: 'settings.general.familyNameSublabel' },
  saveConfigInBrowser: {
    label: 'Save Configuration in Browser',
    description: 'Keep a local browser copy of settings when the add-on allows it.',
  },
  defaultView: { labelKey: 'settings.general.defaultViewLabel', descriptionKey: 'settings.general.defaultViewSublabel' },
  timeFormat: { labelKey: 'settings.general.timeFormatLabel', description: '12-hour or 24-hour clock.' },
  weekStartsOn: { labelKey: 'settings.general.weekStartsOnLabel', description: '0 is Sunday, 1 is Monday.' },
  locale: { labelKey: 'settings.general.languageLabel', description: 'Language for the interface and for formatting dates.' },
  themeId: { labelKey: 'settings.appearance.themeTitle', description: 'Color theme id. The in-app picker overrides the add-on option.' },
  autoDarkMode: { labelKey: 'settings.appearance.autoDarkModeLabel', descriptionKey: 'settings.appearance.autoDarkModeSublabel' },
  darkModeStart: { labelKey: 'settings.appearance.darkModeStartLabel', description: 'Local time (HH:mm) when auto dark mode begins.' },
  darkModeEnd: { labelKey: 'settings.appearance.darkModeEndLabel', description: 'Local time (HH:mm) when auto dark mode ends.' },
  fontScale: { labelKey: 'settings.appearance.fontSizeLabel', descriptionKey: 'settings.appearance.fontSizeSublabel' },
  headingFont: { labelKey: 'settings.appearance.headingFontLabel' },
  bodyFont: { labelKey: 'settings.appearance.bodyFontLabel' },
  backgroundImage: {
    labelKey: 'settings.appearance.backgroundTitle',
    description: 'Id of the uploaded landscape picture shown behind the screens, stored on the Beacon server so every paired screen shows it. Portrait screens use it too when no portrait picture is set. Empty shows the plain theme background.',
  },
  backgroundImagePortrait: {
    labelKey: 'settings.appearance.backgroundPortraitLabel',
    description: 'Id of an optional uploaded picture for portrait screens (taller than wide). Empty uses the landscape picture, cropped to fit.',
  },
  backgroundImageStrength: { labelKey: 'settings.appearance.backgroundStrengthLabel', description: 'Percent of the picture shown over the theme background, 10 to 100.' },
  backgroundImageBlur: { labelKey: 'settings.appearance.backgroundBlurLabel', description: 'Blur on the picture in px, 0 to 20.' },
  sidebarPosition: { labelKey: 'settings.appearance.sidebarPositionLabel', description: 'Which edge the navigation sits on.' },
  hideDashboardSidebar: { labelKey: 'settings.appearance.hideSidebarLabel', descriptionKey: 'settings.appearance.hideSidebarSublabel' },
  hiddenTabs: {
    labelKey: 'settings.appearance.sidebarTabsTitle',
    description: 'Tab ids left out of the sidebar, the phone tab bar and its More menu, on every screen. Settings cannot be hidden, and at least one other tab stays. Only the menus change: the page of a hidden tab still opens by number key or a beacon_navigate event, so automations keep working.',
  },
  defaultCalendarView: { labelKey: 'settings.calendar.defaultViewLabel', descriptionKey: 'settings.calendar.defaultViewSublabel' },
  defaultCalendar: { labelKey: 'settings.calendar.defaultCalendarLabel', description: 'Calendar selected when creating an event.' },
  permanentlyHiddenCalendars: {
    label: 'Hidden calendars',
    description: 'Calendar ids hidden from the calendar and dashboard. Settings → Calendar is the only place that writes this after the one-time view-filter migration. That migration moves ids already stored here onto the calendar pills as a temporary hide.',
  },
  calendarViewFilterMigration: {
    label: 'Calendar filter migration',
    description: 'Internal. 0 until the first load moves Hidden calendars into the calendar view filter. 1 after that, so a later Settings hide stays hidden.',
  },
  guestHiddenCalendars: {
    labelKey: 'settings.calendar.hideFromGuests',
    description: 'Calendar ids left off every calendar view and card while guest mode is on. Default is none, so the per-calendar flag starts off.',
  },
  calendarColors: { label: 'Calendar colors', description: 'Chosen color for each calendar id. Overrides the automatic palette.' },
  defaultEventDuration: { labelKey: 'settings.calendar.defaultEventDurationLabel', description: 'Length of a new timed event.', unit: 'minutes' },
  notificationMinutes: { labelKey: 'settings.calendar.notificationTimingLabel', description: 'How long before an event Beacon notifies you.', unit: 'minutes' },
  weatherEntity: { labelKey: 'settings.integrations.weatherEntityLabel', descriptionKey: 'settings.integrations.weatherEntitySublabel' },
  grocyEnabled: { labelKey: 'settings.integrations.grocyLabel', descriptionKey: 'settings.integrations.grocySublabel' },
  grocyExpiringEnabled: { labelKey: 'settings.integrations.grocyExpiringLabel', descriptionKey: 'settings.integrations.grocyExpiringSublabel' },
  grocyMissingEnabled: { labelKey: 'settings.integrations.grocyMissingLabel', descriptionKey: 'settings.integrations.grocyMissingSublabel' },
  anylistEnabled: { labelKey: 'settings.integrations.anylistLabel', descriptionKey: 'settings.integrations.anylistSublabel' },
  mealieSkipDuplicates: { labelKey: 'settings.integrations.mealieSkipDuplicatesLabel', descriptionKey: 'settings.integrations.mealieSkipDuplicatesSublabel' },
  hiddenMenuMealTypes: {
    labelKey: 'settings.meals.showOnMenu',
    description: 'MealType ids hidden on the dashboard Menu card. Empty shows Breakfast, Lunch, Dinner, and Snack. Does not delete stored meals.',
  },
  hiddenMealsPageMealTypes: {
    labelKey: 'settings.meals.showOnPage',
    description: 'MealType ids hidden on the Meals week page. Independent of the Menu card list.',
  },
  mealTypeLabels: {
    labelKey: 'settings.meals.customName',
    description: 'Optional display names keyed by MealType (Breakfast, Lunch, Dinner, Snack). Blank falls back to the translated meal name.',
  },
  defaultGroceryList: { labelKey: 'settings.integrations.defaultGroceryListLabel', descriptionKey: 'settings.integrations.defaultGroceryListSublabel' },
  groceryListIds: { labelKey: 'settings.integrations.groceryListsLabel', descriptionKey: 'settings.integrations.groceryListsSublabel' },
  shoppingEntity: { labelKey: 'settings.integrations.shoppingEntityLabel', descriptionKey: 'settings.integrations.shoppingEntitySublabel' },
  musicDefaultPlayer: { labelKey: 'settings.integrations.defaultPlayerLabel', descriptionKey: 'settings.integrations.defaultPlayerSublabel' },
  photoDirectory: { labelKey: 'settings.integrations.sourceDirectoryLabel', descriptionKey: 'settings.integrations.sourceDirectorySublabel' },
  photoInterval: { labelKey: 'settings.integrations.slideshowIntervalLabel', descriptionKey: 'settings.integrations.slideshowIntervalSublabel', unit: 'seconds' },
  photoTransition: { labelKey: 'settings.integrations.transitionStyleLabel', description: 'How the photo frame moves between pictures.' },
  showWeatherOnPhotos: { labelKey: 'settings.integrations.photoWeatherLabel', descriptionKey: 'settings.integrations.photoWeatherSublabel' },
  homeSensorsEnabled: {
    labelKey: 'settings.integrations.homeSensorsLabel',
    description: 'Show the Home sensors dashboard card. Off until enabled, so existing dashboards stay as they are. Add the card in dashboard edit mode. It is not part of the Family or Classic presets, it is hidden from guests, and it is not on Kid Display.',
  },
  homeSensors: {
    labelKey: 'settings.integrations.homeSensorsListLabel',
    description: 'Entities to show, each with an optional friendly name and icon. Empty until you pick them. The picker lists only entities the Home Assistant token can read. A reading that has not been updated for 3 hours is shown as stale instead of the last value.',
  },
  dashboardLayout: { labelKey: 'settings.general.layoutLabel', descriptionKey: 'settings.general.layoutSublabel' },
  advancedDashboard: { labelKey: 'settings.appearance.advancedDashboardLabel', descriptionKey: 'settings.appearance.advancedDashboardSublabel' },
  dashboardEditAccess: {
    labelKey: 'settings.appearance.dashboardEditAccessLabel',
    descriptionKey: 'settings.appearance.dashboardEditAccessSublabel',
  },
  screenSaverEnabled: { labelKey: 'settings.display.screenSaverLabel', descriptionKey: 'settings.display.screenSaverSublabel' },
  screenSaverMode: { labelKey: 'settings.display.screenSaverModeLabel', descriptionKey: 'settings.display.screenSaverModeSublabel' },
  screenSaverPhotoFit: { labelKey: 'settings.display.screenSaverPhotoFitLabel', descriptionKey: 'settings.display.screenSaverPhotoFitSublabel' },
  screenSaverCameraEntity: { labelKey: 'settings.display.screenSaverCameraEntityLabel', descriptionKey: 'settings.display.screenSaverCameraEntitySublabel' },
  screenSaverTiles: { labelKey: 'settings.display.screenSaverTilesLabel', descriptionKey: 'settings.display.screenSaverTilesSublabel' },
  dimTimeout: { labelKey: 'settings.display.dimAfterLabel', descriptionKey: 'settings.display.dimAfterSublabel', unit: 'minutes' },
  screenSaverTimeout: { labelKey: 'settings.display.screenSaverAfterLabel', descriptionKey: 'settings.display.screenSaverAfterSublabel', unit: 'minutes' },
  alwaysOnDisplay: { labelKey: 'settings.display.alwaysOnLabel', descriptionKey: 'settings.display.alwaysOnSublabel' },
  showSeconds: { labelKey: 'settings.display.showSecondsLabel', descriptionKey: 'settings.display.showSecondsSublabel' },
  kioskMode: { labelKey: 'settings.display.kioskModeLabel', descriptionKey: 'settings.display.kioskModeSublabel' },
  kioskRevealGesture: { labelKey: 'settings.display.kioskRevealLabel', descriptionKey: 'settings.display.kioskRevealSublabel' },
  guestPin: {
    labelKey: 'settings.display.guestPinLabel',
    description: '4-6 digits. Empty means guest mode is off. Guest mode limits what this Beacon screen shows. It is not a security boundary. Home Assistant and Beacon stay reachable on the network. Clearing or changing this PIN ends an active guest session, including one restored after reload.',
  },
  guestTimeoutHours: {
    labelKey: 'settings.display.guestTimeoutLabel',
    description: 'Hours before guest mode ends on its own. Null means no timeout. A family PIN can leave guest mode. When no family PIN is set, the guest PIN leaves it, or the corner gesture alone when neither PIN is set. Default is 4 hours.',
  },
  voiceButton: {
    labelKey: 'settings.display.voiceButtonLabel',
    descriptionKey: 'settings.display.voiceButtonSublabel',
    // Wall UI keeps a short HTTP fallback line; longer troubleshooting lives here + press-to-talk docs.
    descriptionNote: 'On by default in the Home Assistant add-on. The mic needs HTTPS or localhost; ingress over HTTPS works. The Android app (v1.65.4 and later) has no hold-to-talk mic: there this setting is called "Assist button", and it shows or hides the button for typing a command.',
  },
  magicImport: { labelKey: 'settings.display.magicImportLabel', descriptionKey: 'settings.display.magicImportSublabel' },
  magicImportUseHaAgent: { labelKey: 'settings.display.magicImportHaAgentLabel', descriptionKey: 'settings.display.magicImportHaAgentSublabel' },
  magicImportAiTaskEntity: { labelKey: 'settings.display.magicImportAiTaskLabel', descriptionKey: 'settings.display.magicImportAiTaskSublabel' },
  nightModeEnabled: { labelKey: 'settings.display.nightModeEnabledLabel', descriptionKey: 'settings.display.nightModeEnabledSublabel' },
  nightModeStart: { labelKey: 'settings.display.nightModeStartLabel', description: 'Local time (HH:mm) when night mode begins. A start later than the end crosses midnight.' },
  nightModeEnd: { labelKey: 'settings.display.nightModeEndLabel', description: 'Local time (HH:mm) when night mode ends. The end minute is not included.' },
  nightModeOverride: { labelKey: 'settings.display.nightModeOverrideLabel', descriptionKey: 'settings.display.nightModeOverrideSublabel' },
  nightModeBrightness: { labelKey: 'settings.display.nightModeBrightnessLabel', descriptionKey: 'settings.display.nightModeBrightnessSublabel' },
  nightModeClockOnly: { labelKey: 'settings.display.nightModeClockOnlyLabel', descriptionKey: 'settings.display.nightModeClockOnlySublabel' },
  choresEnabled: { labelKey: 'settings.chores.enableLabel', descriptionKey: 'settings.chores.enableSublabel' },
  choresResetTime: { labelKey: 'settings.chores.dailyResetTimeLabel', description: 'When the chore day starts (HH:mm). Privilege switches, chore-event local_date, "what chores are left," and streaks use this same day. Unset, empty, or invalid values are treated as 00:00 (local midnight).' },
  streakDays: { labelKey: 'settings.chores.streakDurationLabel', descriptionKey: 'settings.chores.streakDurationSublabel', unit: 'days' },
  currencySymbol: { labelKey: 'settings.chores.currencySymbolLabel', description: 'Symbol shown beside chore rewards.' },
  payoutSchedule: { labelKey: 'settings.chores.payoutScheduleLabel', description: 'How often chore earnings are totaled.' },
  kidSounds: { labelKey: 'settings.display.kidSounds', descriptionKey: 'settings.display.kidSoundsSublabel' },
  kidCelebration: { labelKey: 'settings.display.kidCelebration', description: 'How big the Kid Display celebration is: calm, normal, or party. Reduced motion skips the burst.' },
  personalFocusEnabled: {
    labelKey: 'settings.display.personalFocusEnabledLabel',
    descriptionKey: 'settings.display.personalFocusEnabledSublabel',
  },
  personalFocusIdleMinutes: {
    labelKey: 'settings.display.personalFocusIdleLabel',
    descriptionKey: 'settings.display.personalFocusIdleSublabel',
    unit: 'minutes',
  },
};

/**
 * Add-on option → in-app setting, or a label/description when the option
 * is only in beacon/config.yaml (ha_token never appears in the settings screen).
 * The Home Assistant add-on file is beacon/config.yaml.
 */
const ADDON_TO_SETTING = {
  family_name: 'familyName',
  ha_token: {
    label: 'Home Assistant token',
    description: 'Optional long-lived access token for the Beacon server, stored as a password. The browser never receives it. In the add-on the Supervisor token is used when this is empty. Direct-port and standalone screens pair once; ingress does not.',
  },
  save_config_in_browser: 'saveConfigInBrowser',
  theme: 'themeId',
  auto_dark_mode: 'autoDarkMode',
  weather_entity: 'weatherEntity',
  photo_directory: 'photoDirectory',
  photo_interval: 'photoInterval',
  screen_saver_timeout: 'screenSaverTimeout',
  screen_saver_mode: 'screenSaverMode',
  mcp_enabled: {
    label: 'MCP server',
    description: 'Off by default. When on, the add-on starts the MCP HTTP server on port 3001 inside the container. Map a host port before anything outside Home Assistant can connect. Whoever holds the API key can control Home Assistant through Beacon.',
  },
  mcp_api_key: {
    label: 'MCP API key',
    description: 'Required when the MCP server is on. At least 32 characters. Clients send it as Authorization: Bearer or X-API-Key. The server does not listen without a key that long.',
  },
  intercom_stun: {
    label: 'Pop In and Call STUN',
    description: 'Optional STUN URLs for Pop In and Call, separated by commas. Each URL must start with stun:. Empty, the default, uses host candidates only, so two screens have to reach each other on the home network. Beacon never uses TURN and does not relay audio or video. A public STUN server learns the devices\' public addresses.',
  },
  mealie_url: {
    label: 'Mealie URL',
    description: 'Optional base URL of a Mealie server, such as https://mealie.example.com. With mealie_token, Beacon reads that week\'s meal plan into the meal planner. The URL is not written into runtime-config.js.',
  },
  mealie_token: {
    label: 'Mealie API token',
    description: 'Optional Mealie API token for the Beacon server, stored as a password. Create one in Mealie under your user menu, then API tokens. It is never written to runtime-config.js, never sent to the browser, and never logged. Settings shows only whether Mealie is connected.',
  },
  ssl: {
    label: 'HTTPS',
    description: 'Off by default. When on, Beacon also listens on port 3443 with the certificate and key in /ssl. Port 3000 stays plain HTTP so Home Assistant ingress keeps working. Map a host port on 3443/tcp and open https://<name on the certificate>:<that port> in the mobile app.',
  },
  certfile: {
    label: 'Certificate file',
    description: 'File name inside /ssl for the certificate chain. The Let\'s Encrypt add-on, and a wildcard certificate copied into /ssl, use fullchain.pem unless you renamed the file.',
  },
  keyfile: {
    label: 'Private key file',
    description: 'File name inside /ssl for the unencrypted private key, usually privkey.pem. Beacon reads it on the server only.',
  },
};

const SCHEMA_TYPES = {
  str: 'string',
  bool: 'boolean',
  int: 'integer',
  'password?': 'password (optional)',
  'str?': 'string (optional)',
};

function read(rel) {
  return readFileSync(path.join(root, rel), 'utf8');
}

function parseFlatBlock(yaml, blockName) {
  const lines = yaml.split('\n');
  let inBlock = false;
  const out = {};
  for (const line of lines) {
    if (!inBlock) {
      if (line === `${blockName}:` || line.startsWith(`${blockName}:`)) inBlock = true;
      continue;
    }
    if (/^\S/.test(line)) break;
    const match = line.match(/^  ([A-Za-z0-9_]+):\s*(.*)$/);
    if (!match) continue;
    out[match[1]] = parseScalar(match[2].trim());
  }
  return out;
}

function parseScalar(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null' || raw === '') return '';
  if (/^-?\d+$/.test(raw)) return Number(raw);
  const quoted = raw.match(/^"(.*)"$/) || raw.match(/^'(.*)'$/);
  if (quoted) return quoted[1];
  return raw;
}

function loadConfigs() {
  const beaconYaml = read('beacon/config.yaml');
  return {
    options: parseFlatBlock(beaconYaml, 'options'),
    schema: parseFlatBlock(beaconYaml, 'schema'),
  };
}

function parseInterface(source) {
  const start = source.indexOf('export interface BeaconSettings {');
  if (start < 0) throw new Error('BeaconSettings interface not found');
  const bodyStart = source.indexOf('{', start) + 1;
  let depth = 1;
  let i = bodyStart;
  while (i < source.length && depth > 0) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') depth -= 1;
    i += 1;
  }
  const body = source.slice(bodyStart, i - 1);
  const props = [];
  let section = 'General';
  let jsdoc = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('//')) {
      section = line.replace(/^\/\/\s*/, '');
      continue;
    }
    if (line.startsWith('/**') || line.startsWith('*')) {
      jsdoc.push(line.replace(/^\/\*\*\s*/, '').replace(/^\*\s?/, '').replace(/\s*\*\/$/, '').trim());
      continue;
    }
    const match = line.match(/^([A-Za-z0-9_]+)\??:\s*([^;]+);\s*(?:\/\/\s*(.*))?$/);
    if (!match) throw new Error(`Unparsed BeaconSettings line: ${line}`);
    props.push({
      section,
      name: match[1],
      type: match[2].trim().replace(/\s+/g, ' '),
      inline: (match[3] ?? '').trim(),
      jsdoc: jsdoc.join(' ').trim(),
    });
    jsdoc = [];
  }
  return props;
}

function extractReturnObject(source) {
  const fn = source.indexOf('function buildDefaults');
  const ret = source.indexOf('return {', fn);
  if (fn < 0 || ret < 0) throw new Error('buildDefaults() return not found');
  const start = source.indexOf('{', ret);
  let depth = 0;
  let inStr = null;
  for (let i = start; i < source.length; i += 1) {
    const c = source[i];
    if (inStr) {
      if (c === '\\') { i += 1; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start + 1, i);
    }
  }
  throw new Error('unterminated buildDefaults return');
}

function parseDefaultProperties(body) {
  const props = [];
  let i = 0;
  const skip = () => {
    while (i < body.length) {
      if (/\s/.test(body[i])) { i += 1; continue; }
      if (body.startsWith('//', i)) {
        while (i < body.length && body[i] !== '\n') i += 1;
        continue;
      }
      if (body.startsWith('/*', i)) {
        const end = body.indexOf('*/', i);
        i = end < 0 ? body.length : end + 2;
        continue;
      }
      break;
    }
  };
  while (i < body.length) {
    skip();
    if (i >= body.length) break;
    const nameMatch = /^([A-Za-z0-9_]+)\s*:/.exec(body.slice(i));
    if (!nameMatch) throw new Error(`expected default property near: ${body.slice(i, i + 40)}`);
    i += nameMatch[0].length;
    skip();
    const exprStart = i;
    let depth = 0;
    let inStr = null;
    while (i < body.length) {
      const c = body[i];
      if (inStr) {
        if (c === '\\') { i += 2; continue; }
        if (c === inStr) inStr = null;
        i += 1;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { inStr = c; i += 1; continue; }
      if (c === '/' && body[i + 1] === '/') {
        while (i < body.length && body[i] !== '\n') i += 1;
        continue;
      }
      if ('{[('.includes(c)) depth += 1;
      else if ('}])'.includes(c)) depth -= 1;
      else if (c === ',' && depth === 0) break;
      i += 1;
    }
    props.push({ name: nameMatch[1], expr: body.slice(exprStart, i).trim() });
    if (body[i] === ',') i += 1;
  }
  return props;
}

function loadFontConstants(source) {
  const out = {};
  for (const name of ['DEFAULT_HEADING_FONT', 'DEFAULT_BODY_FONT']) {
    const match = new RegExp(`export const ${name}[^=]*=\\s*(\\{[\\s\\S]*?\\});`).exec(source);
    if (!match) throw new Error(`missing ${name}`);
    out[name] = JSON.parse(match[1].replace(/(\w+)\s*:/g, '"$1":').replace(/'/g, '"'));
  }
  return out;
}

function loadEnglish(source) {
  const map = {};
  const re = /'([^']+)':\s*'((?:\\'|[^'])*)'/g;
  for (let match = re.exec(source); match; match = re.exec(source)) {
    map[match[1]] = match[2].replace(/\\'/g, "'");
  }
  return map;
}

function evaluate(expr, options, constants) {
  if (expr === '[]') return [];
  if (expr === '{}') return {};
  if (expr === 'true' || expr === 'false') return expr === 'true';
  if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
  const quoted = /^'([^']*)'$/.exec(expr) || /^"([^"]*)"$/.exec(expr);
  if (quoted) return quoted[1];
  const fromConfig = /^config\.([A-Za-z0-9_]+)$/.exec(expr);
  if (fromConfig) {
    const key = fromConfig[1];
    if (!(key in options)) throw new Error(`config.${key} is not an add-on option`);
    return { value: options[key], fromConfig: key };
  }
  if (/^[A-Za-z0-9_]+$/.test(expr)) {
    if (!(expr in constants)) throw new Error(`unknown default ${expr}`);
    return constants[expr];
  }
  throw new Error(`cannot read default expression: ${expr}`);
}

function formatDefault(value, unit) {
  const raw = value && typeof value === 'object' && 'fromConfig' in value ? value.value : value;
  let text;
  if (raw && typeof raw === 'object' && raw.kind === 'builtin' && raw.id) text = `builtin: ${raw.id}`;
  else if (typeof raw === 'string') text = raw === '' ? '(empty)' : raw;
  else if (Array.isArray(raw)) text = raw.length === 0 ? '[]' : JSON.stringify(raw);
  else if (raw && typeof raw === 'object') text = Object.keys(raw).length === 0 ? '{}' : JSON.stringify(raw);
  else text = String(raw);
  if (unit && typeof raw === 'number') text = `${text} ${unit}`;
  return text;
}

function cell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function loadTypeAliases(source) {
  const aliases = {};
  const re = /export type ([A-Za-z0-9_]+) = ([^;]+);/g;
  for (let match = re.exec(source); match; match = re.exec(source)) {
    aliases[match[1]] = match[2].replace(/\s+/g, ' ').trim();
  }
  return aliases;
}

function displayType(type, aliases) {
  const resolved = aliases[type] ?? type;
  return resolved.replace(/ \| /g, ' / ');
}

function codeCell(value) {
  return `\`${cell(value).replace(/`/g, "'")}\``;
}

function textOf(meta, en, key) {
  if (meta[key]) return meta[key];
  const localeKey = meta[`${key}Key`];
  if (!localeKey) return '';
  const text = en[localeKey];
  if (!text) throw new Error(`missing English string ${localeKey}`);
  return text;
}

export function buildSettingsReference() {
  const settingsSource = read('src/hooks/useSettings.ts');
  const props = parseInterface(settingsSource);
  const defaults = new Map(
    parseDefaultProperties(extractReturnObject(settingsSource)).map((entry) => [entry.name, entry.expr]),
  );
  const { options, schema } = loadConfigs();
  const constants = loadFontConstants(read('src/fonts/selection.ts'));
  const en = loadEnglish(read('src/i18n/translations/en.ts'));
  const aliases = loadTypeAliases(read('src/types.ts'));

  const names = new Set(props.map((prop) => prop.name));
  for (const key of Object.keys(COPY)) {
    if (!names.has(key)) throw new Error(`COPY entry ${key} is not a BeaconSettings field`);
  }
  for (const prop of props) {
    if (!COPY[prop.name]) throw new Error(`Add a label for new setting ${prop.name} in scripts/settings-reference.mjs`);
    if (!defaults.has(prop.name)) throw new Error(`buildDefaults() is missing ${prop.name}`);
  }

  const rows = props.map((prop) => {
    const meta = COPY[prop.name];
    const evaluated = evaluate(defaults.get(prop.name), options, constants);
    let description = textOf(meta, en, 'description') || prop.jsdoc || prop.inline;
    if (!description) throw new Error(`Add a description for ${prop.name}`);
    const fromConfig = evaluated && typeof evaluated === 'object' && evaluated.fromConfig;
    if (fromConfig) {
      const base = description.replace(/\s+$/, '').replace(/\.$/, '');
      description = `${base}. Uses add-on option \`${fromConfig}\` when Home Assistant provides it.`;
    }
    if (meta.descriptionNote) {
      description = `${description.replace(/\s+$/, '')} ${meta.descriptionNote}`;
    }
    return {
      ...prop,
      label: textOf(meta, en, 'label'),
      description,
      defaultText: formatDefault(evaluated, meta.unit),
    };
  });

  const sections = [];
  for (const row of rows) {
    let section = sections.find((entry) => entry.name === row.section);
    if (!section) {
      section = { name: row.section, rows: [] };
      sections.push(section);
    }
    section.rows.push(row);
  }

  const addonKeys = Object.keys(options);
  const mapped = Object.keys(ADDON_TO_SETTING);
  for (const key of addonKeys) {
    if (!ADDON_TO_SETTING[key]) throw new Error(`Add-on option ${key} is not in the settings reference map`);
    if (!(key in schema)) throw new Error(`Add-on option ${key} has no schema type`);
  }
  for (const key of mapped) {
    if (!(key in options)) throw new Error(`Mapped add-on option ${key} is not in config.yaml`);
  }

  const byName = new Map(rows.map((row) => [row.name, row]));
  const addonRows = addonKeys.map((key) => {
    const mapped = ADDON_TO_SETTING[key];
    const setting = typeof mapped === 'string' ? byName.get(mapped) : mapped;
    if (!setting) throw new Error(`Add-on option ${key} does not resolve to a setting`);
    const schemaType = schema[key];
    return {
      key,
      type: SCHEMA_TYPES[schemaType] ?? String(schemaType),
      label: setting.label,
      description: setting.description,
      defaultText: formatDefault(options[key]),
    };
  });

  const lines = [
    '---',
    'title: "Settings reference"',
    'description: "Every in-app Beacon setting and Home Assistant add-on option, generated from the source defaults."',
    'order: 5',
    '---',
    '',
    '<!-- Generated by scripts/settings-reference.mjs. Do not edit by hand. -->',
    '',
    '# Settings reference',
    '',
    'Generated from `src/hooks/useSettings.ts`, the English UI strings, and the Home Assistant add-on options in `beacon/config.yaml`. Defaults that read add-on config use the value shipped in that file.',
    '',
    '## In-app settings',
    '',
  ];

  for (const section of sections) {
    lines.push(`### ${section.name}`, '');
    lines.push('| Setting | Label | Type | Default | Description |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const row of section.rows) {
      lines.push(`| ${codeCell(row.name)} | ${cell(row.label)} | ${codeCell(displayType(row.type, aliases))} | ${cell(row.defaultText)} | ${cell(row.description)} |`);
    }
    lines.push('');
  }

  lines.push('## Family member fields', '');
  lines.push('These live on each person under **Settings → Family Members**, not in the tables above. Name, avatar, color, role, PIN, calendars, kid display style, and the kid display choices are described on [Family Members](/docs/features/family/).', '');
  lines.push('| Field | Label | Type | Default | Description |');
  lines.push('| --- | --- | --- | --- | --- |');
  lines.push('| `privilegeEntityId` | Privilege switch | `string` (optional) | (omitted) | Children only, Beacon 1.45.0 and later. A Home Assistant `switch`, `input_boolean`, `light`, or `fan` that turns on when this child finishes today\'s chores. Clearing the picker removes the field. Existing members, settings, and add-on options are left unchanged. See [Chore privileges](/docs/features/chore-privileges/). |');
  lines.push('| `kidDisplayStyle` | Kid display | `\'younger\' / \'older\'` | younger | Younger is picture cards and one task at a time. Older adds a read-only My day calendar. Both use big tap targets. Missing or invalid values are saved as younger. Set on the member card, next to Routines, and in the edit form. |');
  lines.push('| `kidNowNext` | Now and next | `boolean` (optional) | on | Younger displays show one big task and a peek at the next. Omitted means on. |');
  lines.push('| `kidReadAloud` | Read aloud | `boolean` (optional) | off | Speaker on each card and a spoken celebration. Hidden when the device has no speech voices. |');
  lines.push('| `kidMakeItMine` | Make it mine | `boolean` (optional) | on | The child can pick a color, avatar, and buddy on their display without a PIN. Set false to keep those choices in Settings. |');
  lines.push('| `kidBuddy` | Buddy | `\'beam\' / \'owl\' / \'fox\' / \'star\'` | beam | The companion on Kid Display, drawn like the Beacon mark. It rests, cheers, or sleeps. It is never sad. Older saved ids still show a companion. |');
  lines.push('| `kidCalendarScope` | Calendar on Kid Display | `\'mine\' / \'all\'` | mine | Older calendar. mine is this child plus Family calendars. all is every event the dashboard already shows. |');
  lines.push('| `kidSavingsGoal` | Savings goal | `{ name, amount_cents, image? }` | (omitted) | Older Kid Display bar. Earnings come from recorded chore completions. The child cannot edit it. |');
  lines.push('');

  lines.push('## Add-on options', '');
  lines.push('These are the options in `beacon/config.yaml`, which Home Assistant uses for the add-on. The schema type is the add-on schema.', '');
  lines.push('| Option | Label | Type | Default | Description |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const row of addonRows) {
    lines.push(`| ${codeCell(row.key)} | ${cell(row.label)} | ${cell(row.type)} | ${cell(row.defaultText)} | ${cell(row.description)} |`);
  }
  lines.push('');
  return `${lines.join('\n')}`;
}

export { OUTPUT };
