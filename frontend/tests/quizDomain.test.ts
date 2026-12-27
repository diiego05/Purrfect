import { it, expect } from 'vitest';
import { Quiz, QuizResult } from '../src/domain/quiz';
it('grades weighted choices separately from manual essays', () => {
  const quiz = new Quiz('Exam', [
    {
      id: 'a',
      type: 'MULTIPLE_CHOICE',
      options: ['x', 'y'],
      correctAnswer: '1',
      points: 3,
      question: 'a',
      explanation: '',
    },
    {
      id: 'b',
      type: 'MULTIPLE_CHOICE',
      options: ['x', 'y'],
      correctAnswer: 0,
      points: 1,
      question: 'b',
      explanation: '',
    },
    { id: 'c', type: 'ESSAY', points: 5, question: 'c', explanation: '' },
  ]);
  const result = new QuizResult(quiz);
  result.submit({ a: 1 }, { c: 'answer' });
  expect(result.automaticScore()).toEqual({ possible: 4, percent: 75 });
  expect(result.status).toBe('PENDING_GRADING');
  expect(() => result.finalizeGrading()).toThrow();
  result.answers[2].assignScore(4, 'good');
  result.finalizeGrading();
  expect(result.calculateTotalScore()).toBe(7);
  expect(result.status).toBe('GRADED');
  expect(() => result.submit({}, {})).toThrow();
});

it('links attempts and answers without changing the automatic score', () => {
  const quiz = new Quiz(
    'Test',
    [
      {
        id: 'q',
        type: 'MULTIPLE_CHOICE',
        question: 'Choose',
        explanation: '',
        options: ['A', 'B'],
        correctAnswer: 0,
      },
    ],
    'lesson',
  );
  expect(quiz.validate()).toBe(true);
  const first = new QuizResult(quiz, 'student', 1);
  const next = new QuizResult(quiz, 'student', 2);
  expect(first.answers[0].id).not.toBe(next.answers[0].id);
  first.submit({ q: 0 }, {});
  expect(first.totalScore).toBe(10);
  expect(first.automaticScore().percent).toBe(100);
  expect(first.quiz.id).toBe('lesson');
  expect(first.studentId).toBe('student');
});
it('leaves manual answers pending until graded', () => {
  const quiz = new Quiz('Test', [
    { id: 'q', type: 'ESSAY', question: 'Write', explanation: '' },
  ]);
  expect(quiz.questions[0].setGradingMode('AUTO')).toBe(false);
  const result = new QuizResult(quiz);
  result.submit({}, { q: 'text' });
  expect(result.automaticScore()).toEqual({ possible: 0, percent: 0 });
  result.answers[0].assignScore(7, 'ok');
  result.finalizeGrading('instructor');
  expect(result.instructorId).toBe('instructor');
  expect(result.totalScore).toBe(7);
});
