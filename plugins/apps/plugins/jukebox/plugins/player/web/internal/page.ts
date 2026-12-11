/**
 * This page, as the shared playback names it: an id minted once per page
 * load (a reload is a new page — the old one released its place as it went;
 * a duplicated tab is another page, which a tab id kept in session storage
 * would not be).
 */
export const PAGE_ID: string = crypto.randomUUID();

/** Where this page plays, in words, for "Playing on Chrome on macOS". */
export function deviceLabel(userAgent: string): string {
  return `${browserOf(userAgent)} on ${osOf(userAgent)}`;
}

function browserOf(ua: string): string {
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "A browser";
}

function osOf(ua: string): string {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "another device";
}
