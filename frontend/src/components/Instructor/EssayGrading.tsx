import { useState, useEffect, type FormEvent } from 'react';
import { quizResults, type Attempt } from '../../services/quizResults';
import { AttemptReview } from '../Learning/QuizHistory';
import { toast } from '../../context/ToastContext';
import { fetchCourseStudentsApi } from '../../services/instructorCourseApi';
import type { EnrolledStudentItem } from '../../types/instructorCourse';

function GradeForm({ result, done }: { result: Attempt; done: () => void }) {
  const essays = result.answers.filter((a) => a.type === 'ESSAY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scores, setScores] = useState<Record<string, string>>({});
  const total = essays.reduce(
    (sum, a) => sum + Number(scores[a.questionId] || 0),
    result.totalScore,
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const grades = essays.map((a, i) => ({
      questionId: a.questionId,
      score: Number(scores[a.questionId]),
      feedback: String(form.get('feedback' + i) ?? '').trim(),
    }));
    if (grades.some((g) => !g.feedback)) {
      setError('Vui lòng nhận xét từng câu.');
      return;
    }
    setBusy(true);
    try {
      await quizResults.grade(result._id, grades);
      toast.success('Đã trả điểm và nhận xét cho học viên.');
      done();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="qr-answers">
      <p>
        Trắc nghiệm đã chấm: {result.totalScore} điểm · Ngưỡng đạt{' '}
        {result.passingScore}%
      </p>
      {essays.map((a, i) => (
        <section key={a.questionId}>
          <strong>
            Câu {result.answers.indexOf(a) + 1} · Tối đa {a.maxScore} điểm
          </strong>
          <p>{a.questionText}</p>
          <blockquote>{a.answerText || 'Học viên không trả lời.'}</blockquote>
          {(a.sampleAnswer || a.explanation) && (
            <details>
              <summary>Đáp án và hướng dẫn chấm</summary>
              <p>{a.sampleAnswer}</p>
              <p>{a.explanation}</p>
            </details>
          )}
          <label>
            Điểm{' '}
            <input
              type="number"
              required
              min="0"
              max={a.maxScore}
              step="any"
              value={scores[a.questionId] ?? ''}
              onChange={(e) =>
                setScores({ ...scores, [a.questionId]: e.target.value })
              }
            />
          </label>
          <label>
            Nhận xét cho học viên
            <textarea
              name={'feedback' + i}
              rows={3}
              required
              placeholder="Nêu điểm làm tốt và phần cần cải thiện…"
            />
          </label>
        </section>
      ))}
      {error && <p role="alert">{error}</p>}
      <footer>
        <strong>
          Tổng dự kiến {Number(total.toFixed(4))}/{result.maxScore} điểm ·{' '}
          {Math.round((total / result.maxScore) * 100)}%
        </strong>
        <button type="submit" disabled={busy} className="qr-primary">
          {busy ? 'Đang lưu…' : 'Lưu và trả điểm'}
        </button>
      </footer>
    </form>
  );
}
export default function EssayGrading({
  courseId,
  active = true,
}: {
  courseId?: string;
  active?: boolean;
}) {
  const [pending, setPending] = useState(true);
  const [page, setPage] = useState(1);
  const [version, reload] = useState(0);
  const [data, setData] = useState<{ items: Attempt[]; count: number }>();
  const [error, setError] = useState('');
  const [students, setStudents] = useState<EnrolledStudentItem[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<string>();
  useEffect(() => {
    if (!active || !courseId) return;
    fetchCourseStudentsApi(courseId, { limit: 1000 })
      .then((res) => setStudents(res.data.students))
      .catch((e: unknown) =>
        setError(
          e instanceof Error ? e.message : 'Không tải được danh sách học viên.',
        ),
      );
  }, [active, courseId, version]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setError('');
    quizResults
      .queue(
        pending ? 'PENDING_GRADING' : 'GRADED',
        page,
        courseId,
        selectedStudent,
      )
      .then((res) => {
        if (!live) return;
        if (!res.items.length && page > 1) {
          setPage(page - 1);
          return;
        }
        setData(res);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [page, pending, version, courseId, active, selectedStudent]);
  useEffect(() => {
    if (!active || !pending) return;
    const update = () => {
      if (!document.hidden) reload((v) => v + 1);
    };
    window.addEventListener('focus', update);
    const timer = window.setInterval(update, 20000);
    return () => {
      window.removeEventListener('focus', update);
      window.clearInterval(timer);
    };
  }, [active, pending]);
  return (
    <section className="qr-panel qr-instructor">
      <header>
        <div>
          <h2>Chấm bài tự luận</h2>
          <p>
            {courseId
              ? 'Bài làm của học viên trong khóa học này.'
              : 'Bài làm của học viên trong các khóa học bạn phụ trách.'}
          </p>
        </div>
        <button onClick={() => reload((v) => v + 1)}>Cập nhật</button>
      </header>
      <label className="qr-student-picker">
        Học viên
        <select
          value={selectedStudent ?? ''}
          onChange={(e) => {
            setSelectedStudent(e.target.value || undefined);
            setData(undefined);
            setPage(1);
          }}
        >
          <option value="">Tất cả học viên</option>
          {students.map((s) => (
            <option key={s.student.id} value={s.student.id}>
              {s.student.name}
            </option>
          ))}
        </select>
      </label>
      <nav>
        {[true, false].map((value) => (
          <button
            key={String(value)}
            aria-pressed={pending === value}
            onClick={() => {
              if (value !== pending) {
                setData(undefined);
                setPending(value);
                setPage(1);
              }
            }}
          >
            {value ? 'Chờ chấm' : 'Đã chấm'}
            {value === pending && data ? ' (' + data.count + ')' : ''}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {!data ? (
        <p>Đang tải bài làm…</p>
      ) : !data.count ? (
        <p>
          {pending ? 'Không có bài đang chờ chấm.' : 'Chưa có bài đã chấm.'}
        </p>
      ) : (
        data.items.map((r) => (
          <details key={r._id}>
            <summary>
              <strong>
                {r.studentName} · {r.title}
              </strong>
              <span>
                {r.courseTitle} · Lần {r.attempt} ·{' '}
                {new Date(r.submittedAt).toLocaleString('vi-VN')}
              </span>
              {!pending && (
                <b>
                  {r.percent}% · {r.passed ? 'Đạt' : 'Chưa đạt'}
                </b>
              )}
            </summary>
            {pending ? (
              <GradeForm result={r} done={() => reload((v) => v + 1)} />
            ) : (
              <AttemptReview result={r} />
            )}
          </details>
        ))
      )}
      {data && data.count > 10 && (
        <footer>
          <button
            disabled={page === 1}
            onClick={() => {
              setData(undefined);
              setPage(page - 1);
            }}
          >
            Trang trước
          </button>
          {page} / {Math.ceil(data.count / 10)}
          <button
            disabled={page * 10 >= data.count}
            onClick={() => {
              setData(undefined);
              setPage(page + 1);
            }}
          >
            Trang sau
          </button>
        </footer>
      )}
    </section>
  );
}
