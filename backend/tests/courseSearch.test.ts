import { expect, it } from 'vitest';
import { courseScorer, courseSearchPattern } from '../src/utils/courseSearch';

it.each([
  ['lap trinh', 'Lập trình căn bản'],
  ['do hoa', 'Đồ họa'],
  ['pythno', 'Python'],
  ['javascrit', 'JavaScript'],
  ['reacct', 'React'],
  ['pythun', 'Python'],
  ['tét', 'test1'],
  ['python lap trinh', 'Lập trình với Python'],
  ['C++', 'Học C++ cơ bản'],
])('matches %s against %s', (query, title) => {
  expect(courseScorer(query)(title)).toBeGreaterThan(0);
});

it('requires all words and avoids fuzzy short or symbolic terms', () => {
  expect(courseScorer('python excel')('Python')).toBe(0);
  expect(courseScorer('sql')('SSL')).toBe(0);
  expect(courseScorer('C++')('CSS')).toBe(0);
  expect(courseScorer('.*')('Python')).toBe(0);
});

it('ranks exact titles above typos and description matches', () => {
  const score = courseScorer('react');
  expect(score('React')).toBeGreaterThan(score('React cơ bản'));
  expect(score('React cơ bản')).toBeGreaterThan(score('Recat'));
  expect(score('Recat')).toBeGreaterThan(score('Frontend', 'React'));
  expect(score('Frontend', 'Recat library')).toBe(40);
});

it('builds case- and accent-insensitive regex patterns', () => {
  expect(courseSearchPattern('   ').test('anything')).toBe(false);
  expect(courseSearchPattern('lap trinh').test('Lập trình')).toBe(true);
  expect(courseSearchPattern('tét').test('test')).toBe(true);
  expect(courseSearchPattern('c++').test('Học C++')).toBe(true);
});
