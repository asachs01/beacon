'use strict';

/**
 * Whether one chore assignment is due on a chore day.
 *
 * Shared by the chore chart, chores-left, voice completion, privilege
 * switches, and the MCP chore tools. Completions stay the existing
 * `{ chore_id, member_id, completed_at }` rows. Nothing new is stored.
 *
 * `choreDay` is a YYYY-MM-DD chore day from `choreDayKey` (Daily Reset
 * Time applied in the household zone). Completion instants are bucketed
 * with that same helper. The week helper below only reads those chore-day
 * keys. It does not take a UTC date from the timestamp.
 *
 * `timeZone` is an IANA name (Home Assistant's time_zone on the server).
 * Omit it in the browser so the device zone is used. Never UTC.
 *
 * `weekStartsOn` is Settings → General → Week Starts On: 0 Sunday, 1 Monday.
 * Missing or invalid values are Sunday, the app default.
 *
 * Return `state`:
 * - `due` — no covering completion. Counts as left and toward privileges.
 * - `done` — a completion covers this chore day, so the chart shows it done
 *   the same way a finished daily chore is shown. Not left. Counts as finished
 *   for privileges.
 * - `retired` — a one-time chore completed on an earlier chore day. Not
 *   listed, not left, not required. The definition and the completion stay.
 *
 * #319 can teach this function a `daysOfWeek` list (0 Sunday–6 Saturday)
 * without a new call shape. Before the empty-history check, a chore day
 * whose weekday is outside that list should return
 * `{ state: 'unscheduled', due: false }`. Callers already ignore every
 * state other than `due` and `done`, so that day is not required and a
 * streak can skip it. A completion on an unscheduled day must not cover
 * a different scheduled day.
 */

const fs = require('fs/promises');
const path = require('path');
const { choreDayKey } = require('./chore-day.cjs');

const BARE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const SETTINGS_FILE = 'beacon-settings.json';

function normalizeWeekStartsOn(value) {
  if (value === 1 || value === '1') return 1;
  return 0;
}

function frequencyOf(chore) {
  const value = chore && chore.frequency;
  if (value === 'weekly' || value === 'once' || value === 'daily') return value;
  return 'daily';
}

/**
 * First chore day of the week that contains `choreDay`.
 * `choreDay` is already the household chore day, so the week rolls at
 * Daily Reset Time in that zone. The UTC calendar date of the stored
 * instant is not consulted.
 */
function choreWeekStart(choreDay, weekStartsOn) {
  const match = BARE_DATE.exec(typeof choreDay === 'string' ? choreDay.trim() : '');
  if (!match) return '';
  const start = normalizeWeekStartsOn(weekStartsOn);
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const delta = (utc.getUTCDay() - start + 7) % 7;
  utc.setUTCDate(utc.getUTCDate() - delta);
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const day = String(utc.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function weekStartsOnFromSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 0;
  return normalizeWeekStartsOn(settings.weekStartsOn);
}

async function readStoredWeekStartsOn(dataDir) {
  try {
    const raw = await fs.readFile(path.join(dataDir, SETTINGS_FILE), 'utf8');
    return weekStartsOnFromSettings(JSON.parse(raw));
  } catch {
    return 0;
  }
}

/**
 * Explicit `deps.weekStartsOn` wins, including 0. Otherwise call
 * `deps.readWeekStartsOn`, otherwise read beacon-settings.json.
 * Missing settings are Sunday.
 */
async function resolveWeekStartsOn(deps) {
  if (deps && Object.prototype.hasOwnProperty.call(deps, 'weekStartsOn')) {
    return normalizeWeekStartsOn(deps.weekStartsOn);
  }
  if (deps && typeof deps.readWeekStartsOn === 'function') {
    try {
      return normalizeWeekStartsOn(await deps.readWeekStartsOn());
    } catch {
      return 0;
    }
  }
  if (deps && deps.dataDir) return readStoredWeekStartsOn(deps.dataDir);
  return 0;
}

function relevantCompletions(completions, choreId, memberId) {
  if (!choreId) return [];
  const list = Array.isArray(completions) ? completions : [];
  const matched = [];
  for (const entry of list) {
    if (!entry || entry.chore_id !== choreId) continue;
    if (memberId != null && entry.member_id !== memberId) continue;
    matched.push(entry);
  }
  return matched;
}

function completionCovers(frequency, completionDay, choreDay, weekStartsOn) {
  if (!completionDay || !choreDay) return false;
  if (frequency === 'once') return true;
  if (frequency === 'weekly') {
    const week = choreWeekStart(choreDay, weekStartsOn);
    return week !== '' && choreWeekStart(completionDay, weekStartsOn) === week;
  }
  return completionDay === choreDay;
}

function completionDays(input) {
  const days = [];
  for (const entry of relevantCompletions(input.completions, input.chore && input.chore.id, input.memberId)) {
    const day = choreDayKey(entry.completed_at, input.timeZone || null, input.resetTime);
    if (day) days.push(day);
  }
  return days;
}

function dueState() {
  return { state: 'due', due: true };
}

function doneState() {
  return { state: 'done', due: false };
}

function retiredState() {
  return { state: 'retired', due: false };
}

/**
 * Status of one assignment on one chore day.
 * No completion history is due. `memberId` null counts any member's
 * completion (an unassigned chore). A string, including '', matches that
 * member only.
 */
function choreDayStatus(input) {
  const source = input || {};
  const chore = source.chore;
  const choreDay = typeof source.choreDay === 'string' ? source.choreDay.trim() : '';
  const frequency = frequencyOf(chore);
  const weekStartsOn = normalizeWeekStartsOn(source.weekStartsOn);
  const days = completionDays(source);

  // #319: if chore.daysOfWeek is a non-empty weekday list and choreDay is
  // not in it, return { state: 'unscheduled', due: false } here, before
  // treating an empty history as due.

  if (days.length === 0) return dueState();

  if (frequency === 'once') {
    if (choreDay && days.includes(choreDay)) return doneState();
    return retiredState();
  }

  const covered = days.some((day) => completionCovers(frequency, day, choreDay, weekStartsOn));
  return covered ? doneState() : dueState();
}

function coveringCompletions(input) {
  const source = input || {};
  const frequency = frequencyOf(source.chore);
  const weekStartsOn = normalizeWeekStartsOn(source.weekStartsOn);
  const covers = [];
  for (const entry of relevantCompletions(source.completions, source.chore && source.chore.id, source.memberId)) {
    const day = choreDayKey(entry.completed_at, source.timeZone || null, source.resetTime);
    if (completionCovers(frequency, day, source.choreDay, weekStartsOn)) covers.push(entry);
  }
  return covers;
}

function countCompletionsInPeriod(input) {
  const source = input || {};
  return coveringCompletions({
    chore: source.chore,
    choreDay: source.choreDay,
    completions: source.completions,
    memberId: source.memberId,
    timeZone: source.timeZone,
    resetTime: source.resetTime,
    weekStartsOn: source.weekStartsOn,
  }).length;
}

module.exports = {
  normalizeWeekStartsOn,
  frequencyOf,
  choreWeekStart,
  weekStartsOnFromSettings,
  readStoredWeekStartsOn,
  resolveWeekStartsOn,
  choreDayStatus,
  coveringCompletions,
  countCompletionsInPeriod,
};
