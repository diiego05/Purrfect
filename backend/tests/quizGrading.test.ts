import { expect, it } from 'vitest';
import mongoose from 'mongoose';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { Course } from '../src/models/Course';
import { User } from '../src/models/User';
import { UserInteraction } from '../src/models/UserInteraction';
import { QuizResult } from '../src/models/QuizResult';
import { Certificate } from '../src/models/Certificate';
import {
  startQuiz,
  submitQuiz,
  history,
  gradingQueue,
  gradeQuiz,
} from '../src/services/quizResultService';
import { recordCourseInteraction } from '../src/services/courseService';
import { computeCourseProgress } from '../src/utils/courseProgress';

it.skipIf(!process.env.TEST_MONGOD)(
  'grades mixed, essay-only and automatic quizzes, enforcing ownership and completion',
  async () => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const dir = await mkdtemp(join(tmpdir(), 'purr-quiz-'));
    const proc = spawn(
      process.env.TEST_MONGOD!,
      [
        '--dbpath',
        dir,
        '--bind_ip',
        '127.0.0.1',
        '--port',
        String(port),
        '--logpath',
        join(dir, 'mongo.log'),
      ],
      { windowsHide: true, stdio: 'ignore' },
    );
    const closed = once(proc, 'exit');
    try {
      await mongoose.connect(
        'mongodb://127.0.0.1:' + port + '/quiz_test?directConnection=true',
      );
      await QuizResult.init();
      const id = () => new mongoose.Types.ObjectId();
      const [teacher, other, student] = [
        'INSTRUCTOR',
        'INSTRUCTOR',
        'STUDENT',
      ].map(
        (role, i) =>
          new User({
            role,
            email: 'test' + i + '@example.com',
            fullName: 'User ' + i,
          }),
      );
      await User.collection.insertMany(
        [teacher, other, student].map((u) => u.toObject()),
      );
      const c = id(),
        courseId = String(c),
        studentId = String(student._id);
      const choice = {
        id: 'choice',
        type: 'MULTIPLE_CHOICE',
        question: 'Choose',
        options: ['A', 'B'],
        correctAnswer: 1,
        points: 4,
      };
      const essay = {
        id: 'text',
        type: 'ESSAY',
        question: 'Explain',
        points: 6,
      };
      const lectures = [[choice, essay], [essay], [choice]].map(
        (questions, i) => ({
          _id: id(),
          type: 'QUIZ',
          title: 'Quiz ' + i,
          quizData: { questions, passingScore: 80, maxRetakes: 1 },
        }),
      );
      const [mixed, written, auto] = lectures.map((l) => String(l._id));
      await Course.collection.insertOne({
        _id: c,
        status: 'PUBLISHED',
        title: 'Demo',
        slug: 'demo',
        isDeleted: false,
        instructorId: teacher._id,
        sections: [{ _id: id(), title: 'Chapter', lectures }],
      });
      await expect(startQuiz(student, courseId, mixed)).rejects.toMatchObject({
        status: 403,
      });
      await UserInteraction.create({
        userId: student._id,
        actionType: 'ENROLL',
        courseId: c,
      });
      const attempt = await startQuiz(student, courseId, mixed);
      expect((await startQuiz(student, courseId, mixed)).id).toBe(attempt.id);
      const response = [
        { questionId: 'text', answerText: 'Because', score: 6 },
        { questionId: 'choice', selectedOptionId: 1 },
      ];
      await expect(
        submitQuiz(other, attempt.id, response),
      ).rejects.toMatchObject({ status: 404 });
      const saved = await submitQuiz(student, attempt.id, response);
      expect(saved.status).toBe('PENDING_GRADING');
      expect(saved.totalScore).toBe(4);
      expect((await submitQuiz(student, attempt.id, [])).id).toBe(saved.id);
      expect((await gradingQueue(other, 'PENDING_GRADING', 1)).count).toBe(0);
      expect((await gradingQueue(teacher, 'PENDING_GRADING', 1)).count).toBe(1);
      expect(
        (await gradingQueue(teacher, 'PENDING_GRADING', 1, courseId)).count,
      ).toBe(1);
      expect(
        (await gradingQueue(teacher, 'PENDING_GRADING', 1, String(id()))).count,
      ).toBe(0);
      expect(
        (await gradingQueue(other, 'PENDING_GRADING', 1, courseId)).count,
      ).toBe(0);
      await expect(
        recordCourseInteraction(student, {
          courseId,
          actionType: 'PROGRESS',
          metadata: { action: 'COMPLETED_LECTURE', lectureId: mixed },
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        (await computeCourseProgress(studentId, courseId)).completedCount,
      ).toBe(0);
      const mark = { questionId: 'text', score: 4, feedback: 'Clear' };
      await expect(gradeQuiz(other, saved.id, [mark])).rejects.toMatchObject({
        status: 403,
      });
      for (const input of [
        [],
        [{ ...mark, score: 7 }],
        [{ ...mark, feedback: ' ' }],
        [{ ...mark, score: -1 }],
      ]) {
        await expect(gradeQuiz(teacher, saved.id, input)).rejects.toMatchObject(
          { status: 400 },
        );
      }
      const decisions = await Promise.allSettled([
        gradeQuiz(teacher, saved.id, [mark]),
        gradeQuiz(teacher, saved.id, [mark]),
      ]);
      expect(decisions.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
      const [graded] = await history(student, courseId, mixed);
      expect(graded).toMatchObject({
        passed: true,
        status: 'GRADED',
        totalScore: 8,
        percent: 80,
      });
      expect(String(graded.gradedBy)).toBe(String(teacher._id));
      expect(graded.answers[1].feedback).toBe('Clear');
      expect(
        (await computeCourseProgress(studentId, courseId)).completedCount,
      ).toBe(1);
      await expect(startQuiz(student, courseId, mixed)).rejects.toMatchObject({
        status: 409,
      });
      teacher.role = 'ADMIN';
      other.role = 'ADMIN';
      const write = await startQuiz(student, courseId, written);
      await submitQuiz(student, write.id, [response[0]]);
      await expect(startQuiz(student, courseId, written)).rejects.toMatchObject(
        { status: 409 },
      );
      expect(
        (await gradingQueue(teacher, 'PENDING_GRADING', 1, courseId)).count,
      ).toBe(1);
      expect(
        (await gradingQueue(other, 'PENDING_GRADING', 1, courseId)).count,
      ).toBe(0);
      await expect(gradeQuiz(other, write.id, [mark])).rejects.toMatchObject({
        status: 403,
      });
      expect(
        (await gradeQuiz(teacher, write.id, [{ ...mark, score: 6 }])).passed,
      ).toBe(true);
      expect((await gradingQueue(teacher, 'GRADED', 1, courseId)).count).toBe(
        2,
      );
      await expect(startQuiz(student, courseId, written)).rejects.toMatchObject(
        { status: 409 },
      );
      const check = await startQuiz(student, courseId, auto);
      expect((await submitQuiz(student, check.id, [response[1]])).passed).toBe(
        true,
      );
      await expect(startQuiz(student, courseId, auto)).rejects.toMatchObject({
        status: 409,
      });
      expect(
        (await computeCourseProgress(studentId, courseId)).isCompleted100,
      ).toBe(true);
      expect(
        await Certificate.countDocuments({ userId: studentId, courseId }),
      ).toBe(1);
    } finally {
      await mongoose.disconnect();
      proc.kill();
      await closed;
      await rm(dir, { recursive: true, force: true });
    }
  },
  60000,
);
