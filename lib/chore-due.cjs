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
 * - `unscheduled` — the chore has `daysOfWeek` (0 Sunday–6 Saturday) and
 *   this chore day's weekday is not in it. Not listed, not left, not
 *   required, and a streak skips the day. A completion made on an
 *   unscheduled day never covers a scheduled day.
 *
 * A missing or empty `daysOfWeek` means every day, which is how every chore
 * worked before #319.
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

/**
 * Weekdays a chore runs on, 0 Sunday–6 Saturday, sorted and unique.
 * Anything else is dropped. An empty result means every day.
 */
function normalizeDaysOfWeek(value) {
  if (!Array.isArray(value)) return [];
  const days = new Set();
  for (const entry of value) {
    const day = typeof entry === 'string' && /^\d$/.test(entry.trim()) ? Number(entry) : entry;
    if (Number.isInteger(day) && day >= 0 && day <= 6) days.add(day);
  }
  return [...days].sort((a, b) => a - b);
}

/** Weekday (0 Sunday–6 Saturday) of a YYYY-MM-DD chore day, or -1. */
function choreDayWeekday(choreDay) {
  const match = BARE_DATE.exec(typeof choreDay === 'string' ? choreDay.trim() : '');
  if (!match) return -1;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

/**
 * Whether a chore runs on this chore day. No `daysOfWeek` is every day.
 * An unreadable chore day is treated as scheduled, the old behavior.
 */
function isScheduledOn(chore, choreDay) {
  const days = normalizeDaysOfWeek(chore && chore.daysOfWeek);
  if (days.length === 0) return true;
  const weekday = choreDayWeekday(choreDay);
  return weekday === -1 || days.includes(weekday);
}

/**
 * Streak helper: true when `memberId` has daily or weekly chores and none of
 * them runs on `choreDay`. One-time chores are left out. A person with no
 * assigned chores has no rest days, so their streak works as before.
 */
function isRestDayFor(chores, memberId, choreDay) {
  if (!memberId) return false;
  const list = Array.isArray(chores) ? chores : [];
  const own = list.filter((chore) => (
    chore
    && Array.isArray(chore.assigned_to)
    && chore.assigned_to.includes(memberId)
    && frequencyOf(chore) !== 'once'
  ));
  if (own.length === 0) return false;
  return !own.some((chore) => isScheduledOn(chore, choreDay));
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

/**
 * Whether a completion's chore day can count for this chore. Daily and
 * weekly chores ignore completions made on a day the chore did not run;
 * one-time chores keep every completion so they still retire.
 */
function completionCounts(chore, completionDay) {
  if (!completionDay) return false;
  if (frequencyOf(chore) === 'once') return true;
  return isScheduledOn(chore, completionDay);
}

function completionDays(input) {
  const days = [];
  for (const entry of relevantCompletions(input.completions, input.chore && input.chore.id, input.memberId)) {
    const day = choreDayKey(entry.completed_at, input.timeZone || null, input.resetTime);
    if (completionCounts(input.chore, day)) days.push(day);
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

function unscheduledState() {
  return { state: 'unscheduled', due: false };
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

  if (choreDay && !isScheduledOn(chore, choreDay)) return unscheduledState();

  if (days.length === 0) return dueState();

  if (frequency === 'once') {
    if (choreDay && days.includes(choreDay)) return doneState();
    return retiredState();
  }

  const periodCount = countCompletionsInPeriod(source);
  const max = maxCompletionsOf(chore);
  // With max_completions > 1, stay due until the member reaches the cap.
  // Without it (or max of 1), one covering completion finishes the period.
  return periodCount >= max ? doneState() : dueState();
}

function coveringCompletions(input) {
  const source = input || {};
  const frequency = frequencyOf(source.chore);
  const weekStartsOn = normalizeWeekStartsOn(source.weekStartsOn);
  const covers = [];
  for (const entry of relevantCompletions(source.completions, source.chore && source.chore.id, source.memberId)) {
    const day = choreDayKey(entry.completed_at, source.timeZone || null, source.resetTime);
    if (!completionCounts(source.chore, day)) continue;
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

/**
 * Effective completion cap for a period. One-time chores and blank/invalid/
 * <=1 values mean a single covering completion finishes the period. Values
 * >= 2 allow that many timestamped completions before the chore is done.
 */
function maxCompletionsOf(chore) {
  if (frequencyOf(chore) === 'once') return 1;
  const raw = chore && chore.max_completions;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 2) return 1;
  return Math.floor(n);
}

/**
 * Persistable max_completions: omit when blank, <=1, or frequency is once.
 */
function normalizeMaxCompletions(frequency, value) {
  if (frequency === 'once') return undefined;
  if (value == null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 2) return undefined;
  return Math.floor(n);
}

function periodProgress(input) {
  const count = countCompletionsInPeriod(input);
  const max = maxCompletionsOf(input && input.chore);
  return { count, max, done: count >= max };
}

module.exports = {
  normalizeWeekStartsOn,
  normalizeDaysOfWeek,
  choreDayWeekday,
  isScheduledOn,
  isRestDayFor,
  frequencyOf,
  choreWeekStart,
  weekStartsOnFromSettings,
  readStoredWeekStartsOn,
  resolveWeekStartsOn,
  choreDayStatus,
  coveringCompletions,
  countCompletionsInPeriod,
  maxCompletionsOf,
  normalizeMaxCompletions,
  periodProgress,
};
