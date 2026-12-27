import { isObjectIdOrHexString } from 'mongoose';
import { Course, type IQuizQuestion } from '../models/Course';
import { QuizResult, type Attempt } from '../models/QuizResult';
import { User, type IUser } from '../models/User';
import { hasValidCourseEnrollment } from '../utils/courseProgress';
import { ServiceError } from '../utils/ServiceError';
import { recordCourseInteraction } from './courseService';

function requireThat(
  condition: unknown,
  message: string,
  status = 400,
): asserts condition {
  if (!condition) throw new ServiceError(status, { message });
}
function validateIds(...ids: string[]) {
  requireThat(
    ids.every((id) => typeof id === 'string' && isObjectIdOrHexString(id)),
    'Mã bài làm không hợp lệ.',
  );
}
async function enrolled(actor: IUser, courseId: string, quizId: string) {
  validateIds(courseId, quizId);
  requireThat(
    await hasValidCourseEnrollment(String(actor._id), courseId),
    'Bạn cần ghi danh khóa học để làm bài.',
    403,
  );
  return { studentId: actor._id, courseId, quizId };
}
function snapshot(q: IQuizQuestion) {
  const maxScore = Number(q.points) || 10;
  requireThat(
    q.id &&
      q.question &&
      ['MULTIPLE_CHOICE', 'ESSAY'].includes(q.type) &&
      Number.isFinite(maxScore) &&
      maxScore > 0,
    'Câu hỏi chưa được cấu hình đúng.',
  );
  const correctAnswer =
    q.type === 'MULTIPLE_CHOICE' ? Number(q.correctAnswer) : undefined;
  if (correctAnswer !== undefined)
    requireThat(
      Number.isInteger(correctAnswer) &&
        correctAnswer >= 0 &&
        correctAnswer < (q.options?.length ?? 0),
      'Câu hỏi chưa có đáp án hợp lệ.',
    );
  return {
    questionId: String(q.id),
    questionText: q.question,
    type: q.type,
    maxScore,
    options: q.options,
    correctAnswer,
    explanation: q.explanation,
    sampleAnswer: q.sampleAnswer,
  };
}
export async function startQuiz(
  actor: IUser,
  courseId: string,
  quizId: string,
) {
  const filter = await enrolled(actor, courseId, quizId);
  const course = await Course.findOne({
    _id: courseId,
    isDeleted: { $ne: true },
    status: 'PUBLISHED',
  })
    .select('title sections instructorId')
    .lean();
  const lecture = course?.sections
    .filter((s) => !s.isHidden)
    .flatMap((s) => s.lectures)
    .find((l) => String(l._id) === quizId && !l.isHidden);
  const quiz = lecture?.quizData;
  requireThat(
    course && lecture?.type === 'QUIZ' && quiz?.questions?.length,
    'Không tìm thấy đề bài.',
    404,
  );
  if (quiz.questions.some((q) => q.type === 'ESSAY'))
    requireThat(
      course.instructorId && String(course.instructorId) !== String(actor._id),
      'Bài tự luận cần có giảng viên phụ trách khác người làm bài.',
      403,
    );
  const now = new Date();
  requireThat(
    !(quiz.availableFrom && now < new Date(quiz.availableFrom)) &&
      !(quiz.availableUntil && now > new Date(quiz.availableUntil)),
    'Bài kiểm tra chưa mở hoặc đã đóng.',
    409,
  );
  const previous = await QuizResult.findOne(filter).sort({ attempt: -1 });
  if (previous?.status === 'STARTED' && previous.attempt > 1)
    throw new ServiceError(409, { message: 'Bạn đã nộp bài kiểm tra này.' });
  // Opening a second tab must not invalidate the first tab's answers or reset its timer.
  if (
    previous?.status === 'STARTED' &&
    previous.expiresAt &&
    previous.expiresAt > now
  ) {
    const remaining = Math.ceil(
      (previous.expiresAt.getTime() - now.getTime() - 60000) / 1000,
    );
    requireThat(
      remaining > 0,
      'Lượt trước đang hết hạn. Vui lòng thử lại sau một phút.',
      409,
    );
    return { id: previous.id, attempt: previous.attempt, remaining };
  }
  requireThat(
    !previous || previous.status === 'STARTED',
    'Bạn đã nộp bài kiểm tra này. Mỗi học viên chỉ được nộp một lần.',
    409,
  );
  const attempt = 1;
  const answers = quiz.questions.map(snapshot);
  requireThat(
    new Set(answers.map((a) => a.questionId)).size === answers.length,
    'Mã câu hỏi bị trùng.',
  );
  const draft = {
    ...filter,
    studentName: actor.fullName || actor.email,
    courseTitle: course.title,
    title: quiz.title || lecture.title,
    attempt,
    status: 'STARTED' as const,
    startedAt: now,
    expiresAt: new Date(
      now.getTime() + (quiz.timeLimitMinutes || 15) * 60000 + 60000,
    ),
    answers,
    maxScore: answers.reduce((n, a) => n + a.maxScore, 0),
    passingScore: quiz.passingScore || 80,
  };
  // A TTL sweep can lag behind the expiration time.
  if (previous?.status === 'STARTED')
    await QuizResult.deleteOne({ _id: previous._id, status: 'STARTED' });
  const result = await QuizResult.create(draft);
  return {
    id: result.id,
    attempt,
    remaining: (quiz.timeLimitMinutes || 15) * 60,
  };
}
function totals(
  answers: Attempt['answers'],
  maxScore: number,
  passingScore: number,
) {
  const totalScore = answers.reduce((n, a) => n + (a.score ?? 0), 0);
  if (answers.some((a) => a.score == null))
    return { totalScore, status: 'PENDING_GRADING' as const };
  const percent = Math.round((totalScore / maxScore) * 100);
  return {
    totalScore,
    status: 'GRADED' as const,
    percent,
    passed: percent >= passingScore,
    gradedAt: new Date(),
  };
}
async function complete(result: Attempt) {
  if (!result.passed) return result;
  const student = await User.findById(result.studentId);
  const courseId = String(result.courseId);
  if (
    student &&
    (await hasValidCourseEnrollment(String(student._id), courseId))
  ) {
    await recordCourseInteraction(
      student,
      {
        courseId,
        actionType: 'PROGRESS',
        metadata: {
          action: 'COMPLETED_LECTURE',
          isCompleted: true,
          lectureId: String(result.quizId),
          quizResultId: String(result._id),
        },
      },
      true,
    );
  }
  return result;
}
export async function submitQuiz(actor: IUser, id: string, input: unknown) {
  validateIds(id);
  const result = await QuizResult.findOne({ _id: id, studentId: actor._id });
  requireThat(result, 'Không tìm thấy lượt làm bài.', 404);
  await enrolled(actor, String(result.courseId), String(result.quizId));
  if (result.status !== 'STARTED') return result;
  requireThat(result.attempt === 1, 'Bạn đã nộp bài kiểm tra này.', 409);
  requireThat(
    result.expiresAt && result.expiresAt >= new Date(),
    'Lượt làm bài đã hết hạn.',
    409,
  );
  requireThat(
    Array.isArray(input) && input.length === result.answers.length,
    'Số câu trả lời không hợp lệ.',
  );
  const byId = new Map(input.map((item) => [item?.questionId, item]));
  for (const a of result.answers) {
    const item = byId.get(a.questionId);
    requireThat(item, 'Đề bài đã thay đổi. Vui lòng tải lại.');
    if (a.type === 'ESSAY') {
      requireThat(
        typeof item.answerText === 'string',
        'Câu trả lời tự luận không hợp lệ.',
      );
      a.answerText = item.answerText;
    } else {
      const idx = item.selectedOptionId;
      requireThat(
        idx == null ||
          (Number.isInteger(idx) && idx >= 0 && idx < a.options.length),
        'Đáp án không hợp lệ.',
      );
      if (idx != null) a.selectedOptionId = idx;
      a.score = idx === a.correctAnswer ? a.maxScore : 0;
    }
  }
  const saved = await QuizResult.findOneAndUpdate(
    { _id: id, studentId: actor._id, status: 'STARTED' },
    {
      $set: {
        answers: result.answers,
        submittedAt: new Date(),
        ...totals(result.answers, result.maxScore, result.passingScore),
      },
      $unset: { expiresAt: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!saved)
    return QuizResult.findOne({ _id: id, studentId: actor._id }).orFail();
  return complete(saved);
}
export async function history(actor: IUser, courseId: string, quizId: string) {
  const filter = await enrolled(actor, courseId, quizId);
  return QuizResult.find({ ...filter, status: { $ne: 'STARTED' } })
    .sort({ attempt: -1 })
    .select('-answers.sampleAnswer')
    .lean();
}
function instructor(actor: IUser) {
  requireThat(
    actor.role === 'INSTRUCTOR' || actor.role === 'ADMIN',
    'Chỉ giảng viên phụ trách được chấm bài.',
    403,
  );
  return { instructorId: actor._id, isDeleted: { $ne: true } };
}
export async function gradingQueue(
  actor: IUser,
  status: string,
  page: number,
  courseId?: string,
  studentId?: string,
) {
  const owner = instructor(actor);
  if (courseId !== undefined) validateIds(courseId);
  if (studentId !== undefined) validateIds(studentId);
  const ids = await Course.distinct(
    '_id',
    courseId ? { ...owner, _id: courseId } : owner,
  );
  requireThat(
    ['PENDING_GRADING', 'GRADED'].includes(status) &&
      Number.isSafeInteger(page) &&
      page > 0 &&
      page < 100000,
    'Bộ lọc không hợp lệ.',
  );
  const filter = {
    courseId: { $in: ids },
    status: status as 'PENDING_GRADING' | 'GRADED',
    'answers.type': 'ESSAY',
    studentId: { $ne: actor._id },
  } as const;
  if (studentId) (filter as { studentId: unknown }).studentId = studentId;
  const [items, count] = await Promise.all([
    QuizResult.find(filter)
      .sort({ submittedAt: -1, _id: -1 })
      .skip((page - 1) * 10)
      .limit(10)
      .lean(),
    QuizResult.countDocuments(filter),
  ]);
  return { items, count };
}
export async function gradeQuiz(actor: IUser, id: string, input: unknown) {
  validateIds(id);
  const owner = instructor(actor);
  const result = await QuizResult.findById(id);
  requireThat(
    result &&
      String(result.studentId) !== String(actor._id) &&
      (await Course.exists({ ...owner, _id: result.courseId })),
    'Bạn không phụ trách bài này.',
    403,
  );
  requireThat(
    result.status === 'PENDING_GRADING',
    'Bài này không còn chờ chấm.',
    409,
  );
  const essays = result.answers.filter((a) => a.type === 'ESSAY');
  requireThat(
    Array.isArray(input) && input.length === essays.length,
    'Cần chấm đủ các câu tự luận.',
  );
  for (const a of essays) {
    const grade = input.find((g) => g?.questionId === a.questionId);
    requireThat(
      grade &&
        Number.isFinite(grade.score) &&
        grade.score >= 0 &&
        grade.score <= a.maxScore,
      'Điểm phải nằm trong thang điểm của từng câu.',
    );
    requireThat(
      typeof grade.feedback === 'string' && grade.feedback.trim(),
      'Vui lòng nhận xét từng câu tự luận.',
    );
    a.score = grade.score;
    a.feedback = grade.feedback.trim();
  }
  const saved = await QuizResult.findOneAndUpdate(
    { _id: id, status: 'PENDING_GRADING' },
    {
      $set: {
        answers: result.answers,
        gradedBy: actor._id,
        ...totals(result.answers, result.maxScore, result.passingScore),
      },
    },
    { returnDocument: 'after' },
  );
  requireThat(saved, 'Bài đã được chấm ở phiên khác.', 409);
  return complete(saved);
}
