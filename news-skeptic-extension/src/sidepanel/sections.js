export const SECTION_ORDER = [
  'naked_truth',
  'follow_the_money',
  'logic_audit',
  'lessons',
  'actions',
  'opportunities'
];

export const SECTION_PATTERNS = {
  naked_truth: /^(?:#{1,3}\s*)?(?:\*\*)?(?:1\.\s*)?Trần trụi\b.*$/im,
  follow_the_money: /^(?:#{1,3}\s*)?(?:\*\*)?(?:2\.\s*)?Soi lợi ích(?:\s*&\s*PR)?\b.*$/im,
  logic_audit: /^(?:#{1,3}\s*)?(?:\*\*)?(?:3\.\s*)?Bắt lỗi logic\b.*$/im,
  lessons: /^(?:#{1,3}\s*)?(?:\*\*)?(?:4\.\s*)?Bài học(?:\s+rút ra)?\b.*$/im,
  actions: /^(?:#{1,3}\s*)?(?:\*\*)?(?:5\.\s*)?Hành động(?:\s+cho người dân)?\b.*$/im,
  opportunities: /^(?:#{1,3}\s*)?(?:\*\*)?(?:6\.\s*)?Cơ hội\b.*$/im
};

export function extractSectionFromText(fullText, filterId) {
  if (!fullText || filterId === 'all') return fullText;
  const idx = SECTION_ORDER.indexOf(filterId);
  if (idx === -1) return fullText;

  const startMatch = fullText.match(SECTION_PATTERNS[filterId]);
  if (!startMatch) return fullText;

  const startIndex = startMatch.index;
  let endIndex = fullText.length;

  for (let i = idx + 1; i < SECTION_ORDER.length; i++) {
    const nextMatch = fullText
      .slice(startIndex + startMatch[0].length)
      .match(SECTION_PATTERNS[SECTION_ORDER[i]]);
    if (nextMatch) {
      endIndex = startIndex + startMatch[0].length + nextMatch.index;
      break;
    }
  }

  return fullText.slice(startIndex, endIndex).trim();
}

export function safeHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
