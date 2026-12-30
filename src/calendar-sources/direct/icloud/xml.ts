/** Tiny CalDAV/WebDAV XML helpers — no DOM dependency required in tests. */

export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function firstTagText(xml: string, localName: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${localName}>`, 'i');
  const m = xml.match(re);
  if (!m) return null;
  return m[1].replace(/<[^>]+>/g, '').trim() || m[1].trim();
}

export function firstHrefIn(xml: string, parentLocal: string): string | null {
  const parent = firstTagText(xml, parentLocal);
  if (!parent) {
    const re = new RegExp(
      `<(?:[\\w-]+:)?${parentLocal}[\\s\\S]*?<(?:[\\w-]+:)?href[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?href>`,
      'i',
    );
    const m = xml.match(re);
    return m ? decodeXml(m[1].trim()) : null;
  }
  const href = parent.match(/<(?:[\w-]+:)?href[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?href>/i);
  if (href) return decodeXml(href[1].trim());
  if (parent.startsWith('/') || parent.startsWith('http')) return decodeXml(parent);
  return null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

export interface DavResponse {
  href: string;
  xml: string;
}

export function splitDavResponses(xml: string): DavResponse[] {
  const out: DavResponse[] = [];
  const re = /<(?:[\w-]+:)?response\b[\s\S]*?<\/(?:[\w-]+:)?response>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const block = m[0];
    const href = firstTagText(block, 'href');
    if (href) out.push({ href: decodeXml(href), xml: block });
  }
  return out;
}

export function propfindPrincipalBody(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop><d:current-user-principal/></d:prop>
</d:propfind>`;
}

export function propfindHomeBody(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><c:calendar-home-set/></d:prop>
</d:propfind>`;
}

export function propfindCalendarsBody(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:a="http://apple.com/ns/ical/">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <d:current-user-privilege-set/>
    <a:calendar-color/>
    <c:supported-calendar-component-set/>
  </d:prop>
</d:propfind>`;
}

export function calendarQueryBody(start: Date, end: Date): string {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${stamp(start)}" end="${stamp(end)}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;
}

export function calendarDataFromResponse(block: string): string | null {
  const re = /<(?:[\w-]+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?calendar-data>/i;
  const m = block.match(re);
  if (!m) return null;
  return decodeXml(m[1].trim());
}

export function etagFromResponse(block: string): string | undefined {
  const etag = firstTagText(block, 'getetag');
  return etag ? etag.replace(/^"|"$/g, '') : undefined;
}

export function isCalendarCollection(block: string): boolean {
  return /<(?:[\w-]+:)?calendar\b/i.test(block);
}

export function calendarIsReadOnly(block: string): boolean {
  const priv = block.toLowerCase();
  if (priv.includes('write-content') || priv.includes('write')) return false;
  if (priv.includes('current-user-privilege-set')) return true;
  return false;
}
