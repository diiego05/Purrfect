const letters: Record<string, string> = {
  a: '[aàáảãạăằắẳẵặâầấẩẫậ]',
  e: '[eèéẻẽẹêềếểễệ]',
  i: '[iìíỉĩị]',
  o: '[oòóỏõọôồốổỗộơờớởỡợ]',
  u: '[uùúủũụưừứửữự]',
  y: '[yỳýỷỹỵ]',
  d: '[dđ]',
};

const tones: Record<string, string> = {
  '\u0301': 's',
  '\u0300': 'f',
  '\u0309': 'r',
  '\u0303': 'x',
  '\u0323': 'j',
};

export function searchTerms(query: string) {
  const decomposed = query.trim().toLowerCase().normalize('NFD');
  const plain = decomposed.replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  // A Vietnamese keyboard can turn "test" into "tét" before submission.
  const telex = decomposed
    .replace(/[\u0301\u0300\u0309\u0303\u0323]/g, (tone) => tones[tone])
    .replace(/\p{M}/gu, '');
  return { plain, telex };
}

export function courseSearchPattern(query: string) {
  const { plain, telex } = searchTerms(query);
  if (!plain) return /a^/;
  const escape = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const folded = Array.from(
    plain,
    (char) => letters[char] ?? escape(char),
  ).join('');
  return new RegExp(
    telex === plain ? folded : folded + '|' + escape(telex),
    'i',
  );
}

// One insertion, deletion, substitution or adjacent transposition per word.
function closeWord(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  if (b.length > a.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

export function courseScorer(query: string) {
  const { plain, telex } = searchTerms(query);
  const variants = [...new Set([plain, telex])].filter(Boolean).map((term) => ({
    term,
    words: /^[a-z0-9 ]{1,128}$/.test(term) ? term.split(/ +/) : [],
  }));
  return (name: string, summary = '') => {
    const title = searchTerms(name).plain;
    const description = searchTerms(summary).plain;
    let score = 0;
    for (const { term, words } of variants) {
      if (title === term) return 100;
      if (title.includes(term)) score = Math.max(score, 90);
      if (description.includes(term)) score = Math.max(score, 60);
      if (!words.length || score >= 90) continue;
      const tokens = title.split(/[^a-z0-9]+/);
      const missing = words.filter((word) => !tokens.includes(word));
      if (!missing.length) score = Math.max(score, 80);
      else {
        const rest = missing.filter(
          (word) => !tokens.some((t) => closeWord(word, t)),
        );
        if (!rest.length) score = Math.max(score, 70);
        else if (!score) {
          const details = description.split(/[^a-z0-9]+/);
          if (rest.every((word) => details.some((t) => closeWord(word, t))))
            score = 40;
        }
      }
    }
    return score;
  };
}
