import { useEffect, useState } from 'react';
import { quizResults, type Attempt } from '../../services/quizResults';
import './QuizReview.css';

export function AttemptReview({
  result,
  showAnswers = true,
}: {
  result: Attempt;
  showAnswers?: boolean;
}) {
  return (
    <div className="qr-answers">
      {result.answers.map((a, i) => (
        <section key={a.questionId}>
          <strong>
            Câu {i + 1} · {a.score ?? '—'}/{a.maxScore} điểm
          </strong>
          <p>{a.questionText}</p>
          {a.type === 'ESSAY' ? (
            <>
              <blockquote>{a.answerText || 'Không trả lời'}</blockquote>
              {a.feedback && (
                <p className="qr-feedback">
                  <b>Nhận xét của giảng viên</b>
                  <br />
                  {a.feedback}
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                Đã chọn:{' '}
                {a.selectedOptionId == null
                  ? 'Không trả lời'
                  : a.options[a.selectedOptionId]}
              </p>
              {showAnswers && (
                <p>Đáp án đúng: {a.options[a.correctAnswer ?? -1]}</p>
              )}
              {a.explanation && <p>{a.explanation}</p>}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
export function QuizHistory({
  path,
  latest,
  onPassed,
  onGraded,
  onLoaded,
  showAnswers = true,
}: {
  path: string;
  latest: Attempt | null;
  onPassed?: (percent: number) => void;
  onGraded: (row: Attempt) => void;
  onLoaded: (count: number) => void;
  showAnswers?: boolean;
}) {
  const [rows, setRows] = useState<Attempt[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    quizResults
      .history(path)
      .then((data) => {
        if (!live) return;
        setRows(data);
        onLoaded(data.length);
        setError('');
        const passed = data.find((r) => r.passed);
        if (passed) onPassed?.(passed.percent ?? 0);
        const updated = data.find((r) => r._id === latest?._id);
        if (
          latest?.status === 'PENDING_GRADING' &&
          updated?.status === 'GRADED'
        )
          onGraded(updated);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [path, latest, onPassed, onGraded, onLoaded]);
  return (
    <aside className="qr-panel qr-history">
      <header>
        <strong>Lịch sử bài làm ({rows.length})</strong>
      </header>
      {error && <p role="alert">{error}</p>}
      {rows.map((r) => (
        <details key={r._id}>
          <summary>
            Lần {r.attempt} · {new Date(r.submittedAt).toLocaleString('vi-VN')}{' '}
            <b className={r.passed ? 'qr-pass' : ''}>
              {r.status === 'PENDING_GRADING'
                ? 'Chờ giảng viên chấm'
                : (r.passed ? 'Đạt' : 'Chưa đạt') +
                  ' · ' +
                  r.totalScore +
                  '/' +
                  r.maxScore +
                  ' điểm'}
            </b>
          </summary>
          <p>
            Ngưỡng đạt {r.passingScore}%{' '}
            {r.gradedAt &&
              ' · Đã chấm ' + new Date(r.gradedAt).toLocaleString('vi-VN')}
          </p>
          <AttemptReview result={r} showAnswers={showAnswers} />
        </details>
      ))}
    </aside>
  );
}
