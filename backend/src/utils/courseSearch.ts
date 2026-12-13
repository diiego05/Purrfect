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
