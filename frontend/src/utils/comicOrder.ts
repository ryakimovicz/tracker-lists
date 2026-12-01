const SPECIAL_ISSUE_REGEX =
  /\b(annual|special|one[- ]?shot|preview|secret\s+files|giant[- ]?size|king[- ]?size|holiday|fcbd|free\s+comic\s+book\s+day|prologue|epilogue|rebirth|directors?\s+cut|ashcan|wizard\s+1\/2)\b/i;

const FRACTION_ISSUE_REGEX = /(?:^|[\s#])(?:1\/2|½)(?:\s|$|-)/i;

function parseDateMs(ep: any): number | null {
  const raw = ep?.air_date || ep?.airdate || ep?.store_date || ep?.cover_date || '';
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'None') return null;
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) ? ts : null;
}

function extractIssueNumber(ep: any): number | null {
  const nameStr = String(ep?.name || ep?.title || '');
  // Check explicit #number in title/name first if it has decimals or negative (e.g. "#23.1", "#-1")
  const hashMatch = nameStr.match(/#(-?\d+(?:\.\d+)?)\b/);
  if (hashMatch) {
    const parsed = parseFloat(hashMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const raw = ep?.issue_number ?? ep?.episode_number;
  if (raw !== null && raw !== undefined && raw !== '') {
    const parsed = parseFloat(String(raw));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isSpecialIssue(ep: any, parsedNum: number | null): boolean {
  const label = `${ep?.name || ''} ${ep?.title || ''}`;
  if (SPECIAL_ISSUE_REGEX.test(label) || FRACTION_ISSUE_REGEX.test(label)) {
    return true;
  }
  if (parsedNum === null || parsedNum < 0) {
    return true;
  }
  // Outlier numbers like DC One Million (#1000000) belong by publication date, not at the end
  if (parsedNum >= 100000) {
    return true;
  }
  return false;
}

/**
 * Sorts comic volume issues using a hybrid strategy:
 * 1. Regular numbered issues (#0, #1, #2, ..., #10, #11, #12...) always stay in
 *    strict ascending numeric order, immune to occasional wrong store_date typos
 *    in community databases like Metron.
 * 2. Special / non-sequential issues (Annuals, Specials, One-Shots, #1/2, #-1,
 *    #1000000, unnumbered extras) are interleaved chronologically by their
 *    publication date against the sanitized timeline of the regular issues.
 */
export function sortComicIssues<T = any>(issues: T[]): T[] {
  if (!Array.isArray(issues) || issues.length <= 1) {
    return Array.isArray(issues) ? [...issues] : [];
  }

  interface Entry {
    item: T;
    num: number | null;
    dateMs: number | null;
    isSpecial: boolean;
    origIdx: number;
  }

  const entries: Entry[] = issues.map((item, origIdx) => {
    const num = extractIssueNumber(item);
    return {
      item,
      num,
      dateMs: parseDateMs(item),
      isSpecial: isSpecialIssue(item, num),
      origIdx,
    };
  });

  const regulars = entries
    .filter((e) => !e.isSpecial)
    .sort((a, b) => {
      const nA = a.num ?? Infinity;
      const nB = b.num ?? Infinity;
      if (nA !== nB) return nA - nB;
      if (a.dateMs !== null && b.dateMs !== null && a.dateMs !== b.dateMs) {
        return a.dateMs - b.dateMs;
      }
      if (a.dateMs !== null && b.dateMs === null) return -1;
      if (a.dateMs === null && b.dateMs !== null) return 1;
      return a.origIdx - b.origIdx;
    });

  const specials = entries
    .filter((e) => e.isSpecial)
    .sort((a, b) => {
      if (a.dateMs !== null && b.dateMs !== null && a.dateMs !== b.dateMs) {
        return a.dateMs - b.dateMs;
      }
      if (a.dateMs !== null && b.dateMs === null) return -1;
      if (a.dateMs === null && b.dateMs !== null) return 1;
      const nA = a.num ?? Infinity;
      const nB = b.num ?? Infinity;
      if (nA !== nB) return nA - nB;
      return a.origIdx - b.origIdx;
    });

  if (specials.length === 0) {
    return regulars.map((e) => e.item);
  }
  if (regulars.length === 0) {
    return specials.map((e) => e.item);
  }

  // Compute sanitized effective dates for regular issues so a single mistyped date
  // (e.g. #11 having 2017 instead of 2016 between #10 and #12) does not distort
  // where specials are interleaved.
  const effectiveDates: (number | null)[] = regulars.map((r) => r.dateMs);
  for (let i = 0; i < regulars.length; i++) {
    const curr = effectiveDates[i];
    const prev = i > 0 ? effectiveDates[i - 1] : null;
    // Find next regular with a valid date
    let next: number | null = null;
    for (let j = i + 1; j < regulars.length; j++) {
      if (regulars[j].dateMs !== null) {
        next = regulars[j].dateMs;
        break;
      }
    }
    if (curr !== null && prev !== null && next !== null && prev <= next) {
      if (curr < prev || curr > next) {
        effectiveDates[i] = Math.round((prev + next) / 2);
      }
    } else if (curr === null && prev !== null && next !== null && prev <= next) {
      effectiveDates[i] = Math.round((prev + next) / 2);
    } else if (curr === null && prev !== null) {
      effectiveDates[i] = prev;
    }
  }

  // Interleave dated specials into the regular sequence by date
  const datedSpecials = specials.filter((s) => s.dateMs !== null);
  const undatedSpecials = specials.filter((s) => s.dateMs === null);

  // Buckets: bucket[i] holds specials placed BEFORE regulars[i]; bucket[regulars.length] holds specials AFTER all regulars
  const buckets: Entry[][] = Array.from({ length: regulars.length + 1 }, () => []);

  for (const sp of datedSpecials) {
    const spTs = sp.dateMs!;
    let insertPos = 0;
    for (let i = 0; i < regulars.length; i++) {
      const regTs = effectiveDates[i];
      if (regTs !== null && regTs <= spTs) {
        insertPos = i + 1;
      } else if (regTs !== null && regTs > spTs) {
        break;
      }
    }
    buckets[insertPos].push(sp);
  }

  const result: T[] = [];
  for (let i = 0; i < regulars.length; i++) {
    for (const sp of buckets[i]) result.push(sp.item);
    result.push(regulars[i].item);
  }
  for (const sp of buckets[regulars.length]) result.push(sp.item);
  for (const sp of undatedSpecials) result.push(sp.item);

  return result;
}
