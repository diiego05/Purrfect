import { expect, test } from '@playwright/test';

test('submit a mixed quiz, grade the essay and read feedback', async ({
  page,
  baseURL,
}) => {
  const id = '123456789012345678901234';
  let role = 'STUDENT';
  const questions = [
    {
      id: 'mc',
      question: 'Chọn đáp án đúng',
      options: ['Sai', 'Đúng'],
      type: 'MULTIPLE_CHOICE',
      correctAnswer: 1,
      points: 4,
    },
    { id: 'e', question: 'Giải thích lý do', type: 'ESSAY', points: 6 },
  ];
  const result = {
    _id: id,
    title: 'Bài tập thử',
    courseTitle: 'Khóa QA',
    attempt: 1,
    studentName: 'Học viên QA',
    status: 'PENDING_GRADING',
    maxScore: 10,
    totalScore: 4,
    passingScore: 80,
    submittedAt: new Date().toISOString(),
    answers: [
      {
        questionId: 'e',
        type: 'ESSAY',
        questionText: 'Giải thích lý do',
        answerText: 'Vì điều kiện đã đủ',
        maxScore: 6,
      },
    ],
  };
  let submitted = false,
    graded = false;
  await page.routeWebSocket('**/*', (s) => s.close());
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL) return route.abort();
    const p = url.pathname;
    if (!p.startsWith('/api/')) return route.continue();
    const reply = (data: unknown) =>
      route.fulfill({ json: { success: true, data } });
    if (p === '/api/auth/me')
      return route.fulfill({
        json: {
          success: true,
          user: {
            id,
            _id: id,
            role,
            fullName: 'Demo',
            email: 'qa@example.test',
            onboardingCompleted: true,
          },
          accessToken: 'demo.payload.signature',
        },
      });
    if (p.includes('enrollment'))
      return route.fulfill({ json: { success: true, isEnrolled: true } });
    if (p.includes('/progress/')) return reply({ completedKeys: [] });
    if (p === '/api/instructor/courses')
      return reply({
        courses: [
          {
            _id: id,
            title: 'Khóa QA',
            slug: 'qa',
            status: 'PUBLISHED',
            sections: [
              {
                title: 'Chương 1',
                order: 1,
                lectures: [
                  {
                    _id: id,
                    title: 'Bài tập thử',
                    type: 'QUIZ',
                    quizData: { title: 'Bài tập thử', questions },
                    order: 1,
                  },
                ],
              },
            ],
            price: 0,
            createdAt: new Date().toISOString(),
          },
        ],
        stats: { total: 1, published: 1, pendingApproval: 0, draft: 0 },
      });
    if (p === '/api/courses/qa')
      return reply({
        _id: id,
        title: 'Khóa QA',
        slug: 'qa',
        price: 0,
        sections: [
          {
            title: 'QA',
            lectures: [
              {
                _id: id,
                title: 'Bài tập thử',
                type: 'QUIZ',
                quizData: { questions },
                isPreview: true,
              },
            ],
          },
        ],
      });
    if (p.startsWith('/api/quiz-results/')) {
      if (p.endsWith('/start')) return reply({ id, attempt: 1 });
      if (p.endsWith('/submit')) {
        const body = route.request().postDataJSON();
        expect(body.answers).toEqual(
          expect.arrayContaining([
            { questionId: 'mc', selectedOptionId: 1 },
            { questionId: 'e', answerText: 'Vì điều kiện đã đủ' },
          ]),
        );
        submitted = true;
        return reply(result);
      }
      if (p.endsWith('/grading')) {
        expect(url.searchParams.get('courseId')).toBe(id);
        return reply({ count: graded ? 0 : 1, items: graded ? [] : [result] });
      }
      if (p.endsWith('/grade')) {
        expect(route.request().postDataJSON().grades).toEqual([
          { questionId: 'e', score: 5, feedback: 'Lý luận rõ ràng' },
        ]);
        graded = true;
        return reply(result);
      }
      return reply(
        !submitted
          ? []
          : graded
            ? [
                {
                  ...result,
                  status: 'GRADED',
                  percent: 90,
                  totalScore: 9,
                  passed: true,
                  answers: [
                    {
                      ...result.answers[0],
                      feedback: 'Lý luận rõ ràng',
                      score: 5,
                    },
                  ],
                },
              ]
            : [result],
      );
    }
    return route.fulfill({
      json: {
        success: true,
        data: [],
        notifications: [],
        unreadCount: 0,
        conversations: [],
      },
    });
  });
  await page.goto('/learning/qa');
  const expectFullWidth = async () => {
    const quiz = page.locator('.quiz-player-container');
    await expect(quiz).toBeVisible();
    expect(
      await quiz.evaluate(
        (el) => el.clientWidth === el.parentElement?.clientWidth,
      ),
    ).toBe(true);
  };
  await expectFullWidth();
  await page.locator('.btn-start-exam-now').click();
  await expectFullWidth();
  for (let i = 0; i < 2; i++) {
    await page.locator('.quiz-question-nav button').nth(i).click();
    await expect(page.locator('.question-title-text')).toBeVisible();
    if (await page.locator('.essay-input-area').count())
      await page.locator('.essay-input-area').fill('Vì điều kiện đã đủ');
    else
      await page.locator('.mc-option-btn').filter({ hasText: 'Đúng' }).click();
  }
  await page.getByRole('button', { name: 'Nộp bài & Chấm điểm' }).click();
  await expect(page.locator('.qr-pending')).toBeVisible();
  await expectFullWidth();
  await expect(page.getByText('Làm lại bài kiểm tra')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.qr-history summary')).toContainText(
    'Chờ giảng viên chấm',
  );
  await expect(page.locator('.btn-start-exam-now')).toHaveCount(0);
  role = 'INSTRUCTOR';
  await page.goto('/instructor/courses');
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  await page.locator('.btn-action-edit').first().click();
  await page.getByRole('button', { name: /Đề cương bài giảng/ }).click();
  await page.getByRole('button', { name: 'Xem / Sửa', exact: true }).click();
  await expect(page.getByText(/Danh sách câu hỏi đề thi/)).toBeVisible();
  await expect(page.getByText('Đóng Đề thi')).toBeVisible();
  expect(errors).toEqual([]);
  await page.getByText('Đóng Đề thi').click();
  await page.getByRole('button', { name: 'Chấm bài tự luận' }).click();
  const panel = page.locator('.editor-body .qr-instructor');
  await expect(panel).toBeVisible();
  expect(
    await panel.evaluate(
      (el) => el.clientWidth === el.parentElement?.clientWidth,
    ),
  ).toBe(true);
  await page.locator('.qr-instructor summary').first().click();
  await expect(page.locator('.qr-instructor blockquote')).toContainText(
    'Vì điều kiện đã đủ',
  );
  await page.locator('.qr-instructor input').fill('5');
  await page.locator('.qr-instructor textarea').fill('Lý luận rõ ràng');
  await page.getByRole('button', { name: 'Thông tin chung' }).click();
  await expect(page.locator('.qr-instructor')).toBeHidden();
  await page.getByRole('button', { name: 'Chấm bài tự luận' }).click();
  await expect(page.locator('.qr-instructor input')).toHaveValue('5');
  await expect(page.locator('.qr-instructor textarea')).toHaveValue(
    'Lý luận rõ ràng',
  );
  await page.getByRole('button', { name: 'Lưu và trả điểm' }).click();
  await expect(page.getByText('Không có bài đang chờ chấm.')).toBeVisible();
  role = 'STUDENT';
  await page.goto('/learning/qa');
  await page.locator('.qr-history summary').click();
  await expect(page.locator('.qr-feedback')).toContainText('Lý luận rõ ràng');
  await expect(page.locator('.qr-pass')).toContainText('Đạt · 9/10 điểm');
  await expect(page.locator('.btn-start-exam-now')).toHaveCount(0);
});
