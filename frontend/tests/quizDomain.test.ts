import { it, expect } from 'vitest';
import {
  Quiz,
  QuizAnswer,
  QuizOption,
  QuizQuestion,
  QuizResult,
} from '../src/domain/quiz';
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

it('covers option marking, question management, and validation/error guards', () => {
  const opt = new QuizOption('q1', 0, 'A', false);
  opt.markCorrect();
  expect(opt.isCorrect).toBe(true);
  opt.unmarkCorrect();
  expect(opt.isCorrect).toBe(false);

  const q1 = new QuizQuestion({
    id: 'q1',
    type: 'MULTIPLE_CHOICE',
    question: 'Pick one',
    explanation: 'exp',
    options: ['A', 'B'],
    correctAnswer: 0,
    points: 5,
  });
  expect(q1.setGradingMode('INVALID')).toBe(false);
  expect(q1.setGradingMode('MANUAL')).toBe(true);
  expect(q1.setGradingMode('AUTO')).toBe(true);

  const quiz = new Quiz('Extra', []);
  quiz.addQuestion(q1);
  const q2 = new QuizQuestion({
    id: 'q2',
    type: 'ESSAY',
    question: 'Explain',
    explanation: '',
    points: 10,
  });
  quiz.addQuestion(q2);
  expect(quiz.getTotalScore()).toBe(15);
  expect(q2.orderIndex).toBe(1);

  quiz.removeQuestion(q1);
  expect(quiz.questions).toHaveLength(1);
  expect(q2.orderIndex).toBe(0);

  const foreignOption = new QuizOption('other', 0, 'Z', true);
  const ans = new QuizAnswer(q1);
  expect(() => ans.selectOption(foreignOption)).toThrow('Invalid option');
  expect(() => ans.assignScore(-1, '')).toThrow(RangeError);
  expect(() => ans.assignScore(100, '')).toThrow(RangeError);
  expect(() => ans.assignScore(Number.NaN, '')).toThrow(RangeError);

  const essayAns = new QuizAnswer(q2);
  expect(essayAns.autoGrade()).toBe(false);

  const unanswered = new QuizResult(quiz);
  expect(unanswered.calculateTotalScore()).toBe(0);
  unanswered.submit({}, {});
  expect(unanswered.answers[0].answerText).toBe('');
});
