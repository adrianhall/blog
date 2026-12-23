// RFC 9110 Section 12.5.1 content negotiation for choosing between the
// default `text/html` representation and the `text/markdown` alternative.

interface MediaRange {
  type: string;
  subtype: string;
  q: number;
  specificity: number;
}

// RFC 9110 Section 12.4.2: qvalue = ( "0" [ "." 0*3DIGIT ] ) / ( "1" [ "." 0*3("0") ] )
const QVALUE_RE = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/;

function parseAccept(header: string): MediaRange[] {
  const ranges: MediaRange[] = [];

  for (const rawPart of header.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;

    const segments = part.split(';').map((s) => s.trim());
    const mediaType = segments[0]?.toLowerCase();
    if (!mediaType) continue;

    const slash = mediaType.indexOf('/');
    if (slash <= 0 || slash === mediaType.length - 1) continue;

    const type = mediaType.slice(0, slash).trim();
    const subtype = mediaType.slice(slash + 1).trim();
    if (!type || !subtype) continue;

    let q = 1;
    let valid = true;
    let mediaParamCount = 0;
    let seenQ = false;

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg) continue;
      const eq = seg.indexOf('=');
      if (eq <= 0) continue;

      const key = seg.slice(0, eq).trim().toLowerCase();
      let value = seg.slice(eq + 1).trim();
      if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
        value = value.slice(1, -1);
      }

      if (key === 'q') {
        if (!QVALUE_RE.test(value)) {
          valid = false;
          break;
        }
        q = Number(value);
        seenQ = true;
      } else if (!seenQ) {
        mediaParamCount++;
      }
    }

    if (!valid) continue;

    const baseSpecificity = type === '*' && subtype === '*' ? 1 : subtype === '*' ? 2 : 3;
    ranges.push({
      type,
      subtype,
      q,
      specificity: baseSpecificity * 100 + mediaParamCount,
    });
  }

  return ranges;
}

function qualityFor(ranges: MediaRange[], targetType: string, targetSubtype: string): number {
  let bestSpecificity = -1;
  let bestQ = 0;

  for (const range of ranges) {
    const matches =
      (range.type === '*' && range.subtype === '*') ||
      (range.type === targetType && range.subtype === '*') ||
      (range.type === targetType && range.subtype === targetSubtype);

    if (!matches) continue;

    if (range.specificity > bestSpecificity) {
      bestSpecificity = range.specificity;
      bestQ = range.q;
    } else if (range.specificity === bestSpecificity && range.q > bestQ) {
      bestQ = range.q;
    }
  }

  return bestQ;
}

// Returns true when the request's Accept header prefers text/markdown over
// text/html. Missing headers, wildcards, browser headers, text/markdown;q=0,
// and ties all return false so HTML remains the default.
export function prefersMarkdown(acceptHeader: string | null): boolean {
  if (!acceptHeader || !acceptHeader.trim()) {
    return false;
  }

  const ranges = parseAccept(acceptHeader);
  if (ranges.length === 0) {
    return false;
  }

  const markdownQ = qualityFor(ranges, 'text', 'markdown');
  if (markdownQ <= 0) {
    return false;
  }

  const htmlQ = qualityFor(ranges, 'text', 'html');
  return markdownQ > htmlQ;
}
