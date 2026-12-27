import { authFetch } from './authApi';
export type Mark = { questionId: string; score: number; feedback: string };
export type SubmittedAnswer = {
  questionId: string;
  selectedOptionId?: number;
  answerText?: string;
};
export type Attempt = {
  _id: string;
  quizId: string;
  studentName: string;
  courseTitle: string;
  title: string;
  attempt: number;
  status: 'PENDING_GRADING' | 'GRADED';
  submittedAt: string;
  gradedAt?: string;
  totalScore: number;
  maxScore: number;
  percent?: number;
  passed?: boolean;
  passingScore: number;
  answers: Array<
    SubmittedAnswer & {
      type: 'ESSAY' | 'MULTIPLE_CHOICE';
      questionText: string;
      maxScore: number;
      score?: number;
      feedback?: string;
      sampleAnswer?: string;
      explanation?: string;
      options: string[];
      correctAnswer?: number;
    }
  >;
};
async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await authFetch('/api/quiz-results/' + path, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.message || 'Không thể tải bài làm.');
  return json.data;
}
export const quizResults = {
  start: (path: string) =>
    request<{ id: string; attempt: number; remaining?: number }>(
      path + '/start',
      {},
    ),
  submit: (id: string, answers: SubmittedAnswer[]) =>
    request<Attempt>(id + '/submit', { answers }),
  history: (path: string) => request<Attempt[]>(path),
  queue: (
    status: string,
    page: number,
    courseId?: string,
    studentId?: string,
  ) =>
    request<{ items: Attempt[]; count: number }>(
      'grading?status=' +
        status +
        '&page=' +
        page +
        (courseId ? '&courseId=' + encodeURIComponent(courseId) : '') +
        (studentId ? '&studentId=' + encodeURIComponent(studentId) : ''),
    ),
  grade: (id: string, grades: Mark[]) =>
    request<Attempt>(id + '/grade', { grades }),
};
