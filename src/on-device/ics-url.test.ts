import { describe, expect, it } from 'vitest';
import { isValidIcsFeedUrl } from './ics-url';

describe('isValidIcsFeedUrl', () => {
  it('accepts https and http calendar URLs', () => {
    expect(isValidIcsFeedUrl('https://calendar.google.com/calendar/ical/x/public/basic.ics')).toBe(true);
    expect(isValidIcsFeedUrl('http://example.com/cal.ics')).toBe(true);
    expect(isValidIcsFeedUrl('  https://outlook.office365.com/owa/calendar/x/calendar.ics  ')).toBe(true);
  });

  it('rejects non-http schemes and empty values', () => {
    expect(isValidIcsFeedUrl('')).toBe(false);
    expect(isValidIcsFeedUrl('   ')).toBe(false);
    expect(isValidIcsFeedUrl('javascript:alert(1)')).toBe(false);
    expect(isValidIcsFeedUrl('file:///tmp/cal.ics')).toBe(false);
    expect(isValidIcsFeedUrl('data:text/calendar,BEGIN')).toBe(false);
    expect(isValidIcsFeedUrl('ftp://example.com/cal.ics')).toBe(false);
    expect(isValidIcsFeedUrl('/relative/path.ics')).toBe(false);
    expect(isValidIcsFeedUrl('not a url')).toBe(false);
  });
});
