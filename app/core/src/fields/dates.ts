/** Small, dependency-free date helpers for placeholders. Dates are local calendar dates (no time zones). */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Parse `YYYY-MM-DD` (optionally `THH:mm[:ss]`) or `today` as a local date. Returns null when invalid. */
export function parseDate(s: string, now: Date): Date | null {
  if (s === 'today') return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (s === 'now') return new Date(now.getTime());
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** `add:30d`, `add:-1w`, `add:6m`, `add:1y`, `add:12h`. Month/year adds clamp to the month's last day. */
export function addToDate(d: Date, spec: string): Date | null {
  const m = /^([+-]?\d+)\s*([dwmyh])$/i.exec(spec.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  const r = new Date(d.getTime());
  if (unit === 'd') r.setDate(r.getDate() + n);
  else if (unit === 'w') r.setDate(r.getDate() + 7 * n);
  else if (unit === 'h') r.setHours(r.getHours() + n);
  else {
    const months = unit === 'y' ? 12 * n : n;
    const day = r.getDate();
    r.setDate(1);
    r.setMonth(r.getMonth() + months);
    const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
    r.setDate(Math.min(day, last));
  }
  return r;
}

const TOKEN = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DDDD|DDD|DD|Do|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g;

/**
 * Format with Day.js-style tokens: YYYY YY · MMMM MMM MM M · DD D Do · dddd ddd · HH H hh h mm ss A a.
 * Text in [brackets] is literal. Example: `DD MMM YYYY` → `05 Dec 2026`.
 */
export function formatDate(d: Date, fmt: string): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  const h12 = d.getHours() % 12 || 12;
  return fmt.replace(TOKEN, (tok, lit: string | undefined) => {
    if (lit !== undefined) return lit;
    switch (tok) {
      case 'YYYY': return String(d.getFullYear());
      case 'YY': return p2(d.getFullYear() % 100);
      case 'MMMM': return MONTHS[d.getMonth()]!;
      case 'MMM': return MONTHS[d.getMonth()]!.slice(0, 3);
      case 'MM': return p2(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'DD': return p2(d.getDate());
      case 'D': return String(d.getDate());
      case 'Do': return ordinal(d.getDate());
      case 'dddd': return DAYS[d.getDay()]!;
      case 'ddd': return DAYS[d.getDay()]!.slice(0, 3);
      case 'HH': return p2(d.getHours());
      case 'H': return String(d.getHours());
      case 'hh': return p2(h12);
      case 'h': return String(h12);
      case 'mm': return p2(d.getMinutes());
      case 'ss': return p2(d.getSeconds());
      case 'A': return d.getHours() < 12 ? 'AM' : 'PM';
      case 'a': return d.getHours() < 12 ? 'am' : 'pm';
      default: return tok; // DDD/DDDD: not supported, kept literally
    }
  });
}

/** True when the string contains at least one date token (used for bare `{date|DD MMM}` formatters). */
export function looksLikeDateFormat(s: string): boolean {
  return /YYYY|YY|MMM|MM|DD|HH|mm|dddd|ddd/.test(s);
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}
