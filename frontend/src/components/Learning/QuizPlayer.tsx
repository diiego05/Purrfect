import { quizResults, type Attempt } from '../../services/quizResults';
import { QuizHistory } from './QuizHistory';
import { Quiz, QuizResult } from '../../domain/quiz';
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import type {
  QuizDataItem,
  QuizQuestionItem,
} from '../../types/instructorCourse';
import {
  IconlyTick,
  IconlyClose,
  IconlySparkles,
  IconlyDocument,
  IconlyTimeCircle,
} from '../Onboarding/IconlyIcons';
import { toast } from '../../context/ToastContext';
import './QuizPlayer.css';

interface QuizPlayerProps {
  quizData?: QuizDataItem;
  lectureTitle: string;
  quizKey?: string;
  studentId?: string;
  serverPath?: string;
  onCompleteQuiz?: (score: number, passed: boolean) => void;
  onNextLecture?: () => void;
}

function formatViDateTime(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return String(isoOrDate);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  return `${hours}:${minutes} ngày ${day} tháng ${month} năm ${year}`;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const pad = (n: number) => n.toString().padStart(2, '0');
  if (days > 0) {
    return `${days} ngày ${pad(hours)} giờ ${pad(minutes)} phút ${pad(seconds)}s`;
  }
  if (hours > 0) {
    return `${pad(hours)} giờ ${pad(minutes)} phút ${pad(seconds)}s`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

type AttemptQuestion = QuizQuestionItem & { originalIndexes?: number[] };
function shuffleForAttempt(questions: QuizQuestionItem[]): AttemptQuestion[] {
  const shuffled = questions.map((question) => {
    if (question.type !== 'MULTIPLE_CHOICE' || !question.options?.length) {
      return { ...question };
    }
    const choices = question.options.map((text, index) => ({ text, index }));
    for (let index = choices.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(Math.random() * (index + 1));
      [choices[index], choices[swapIndex]] = [
        choices[swapIndex],
        choices[index],
      ];
    }
    return {
      ...question,
      originalIndexes: choices.map((c) => c.index),
      options: choices.map((choice) => choice.text),
      correctAnswer: choices.findIndex(
        (choice) => choice.index === Number(question.correctAnswer),
      ),
    };
  });
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }
  return shuffled;
}

export const QuizPlayer: React.FC<QuizPlayerProps> = ({
  quizData,
  lectureTitle,
  quizKey,
  studentId,
  serverPath,
  onCompleteQuiz,
  onNextLecture,
}) => {
  // Dữ liệu câu hỏi dự phòng nếu bài học chưa có quizData
  const defaultQuestions = useMemo<QuizQuestionItem[]>(
    () => [
      {
        id: 'q1',
        type: 'MULTIPLE_CHOICE',
        question: `Mục tiêu cốt lõi của bài học "${lectureTitle}" là gì?`,
        options: [
          'Nắm vững kiến thức nền tảng và phương pháp áp dụng thực tiễn.',
          'Học thuộc lòng lý thuyết mà không cần thực hành.',
          'Bỏ qua các bước kiểm thử và kiểm soát chất lượng.',
          'Chỉ tập trung vào giao diện bề ngoài.',
        ],
        correctAnswer: 0,
        explanation:
          'Bài học hướng tới việc giúp học viên làm chủ kiến thức và áp dụng vào dự án thực tế.',
        points: 10,
      },
      {
        id: 'q2',
        type: 'MULTIPLE_CHOICE',
        question:
          'Khi triển khai giải pháp thực tế, yếu tố nào quan trọng nhất?',
        options: [
          'Tuân thủ quy trình chuẩn, xử lý ngoại lệ và đảm bảo độ tin cậy.',
          'Viết mã nguồn ngắn nhất bất chấp lỗi tiềm ẩn.',
          'Không cần viết tài liệu hướng dẫn.',
          'Không cần kiểm tra dữ liệu đầu vào từ người dùng.',
        ],
        correctAnswer: 0,
        explanation:
          'Quy trình chuẩn hóa và xử lý ngoại lệ là tiêu chí sống còn của phần mềm chất lượng.',
        points: 10,
      },
      {
        id: 'q3',
        type: 'ESSAY',
        question:
          'Hãy tóm tắt 2 điểm mấu chốt bạn đã tiếp thu được từ bài học này và cách bạn sẽ áp dụng vào thực tế.',
        sampleAnswer:
          'Học viên cần nêu được 2 điểm cốt lõi của bài học và một ví dụ hoặc tình huống cụ thể sẽ áp dụng.',
        explanation:
          'Barem chấm: Nêu đúng 2 điểm (6đ), Đưa ra tình huống áp dụng hợp lý (4đ).',
        points: 20,
      },
    ],
    [lectureTitle],
  );

  const sourceQuestions = useMemo(
    () =>
      quizData?.questions && quizData.questions.length > 0
        ? quizData.questions
        : defaultQuestions,
    [quizData, defaultQuestions],
  );
  const [attemptQuestions, setAttemptQuestions] = useState<
    QuizQuestionItem[] | null
  >(null);
  const questions: AttemptQuestion[] = attemptQuestions || sourceQuestions;
  const [session, setSession] = useState<{ id: string; attempt: number }>();
  const [latest, setLatest] = useState<Attempt | null>(null);
  const [starting, setStarting] = useState(false);
  const [sendError, setSendError] = useState('');
  const deadline = useRef(0);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const callback = useRef(onCompleteQuiz);
  useEffect(() => {
    callback.current = onCompleteQuiz;
  }, [onCompleteQuiz]);
  const passedFromHistory = useCallback(
    (percent: number) => callback.current?.(percent, true),
    [],
  );
  const pending = latest?.status === 'PENDING_GRADING';
  const [historyCount, setHistoryCount] = useState<number | null>(null);
  const history = serverPath ? (
    <QuizHistory
      path={serverPath}
      latest={latest}
      showAnswers={quizData?.showAnswersAfterSubmit ?? true}
      onPassed={passedFromHistory}
      onGraded={setLatest}
      onLoaded={setHistoryCount}
    />
  ) : null;

  const passingScorePercent = quizData?.passingScore ?? 80;
  const timeLimitMinutes = quizData?.timeLimitMinutes ?? 15;
  const maxAttempts = Math.max(0, quizData?.maxRetakes ?? 1);
  const showAnswersAfterSubmit = quizData?.showAnswersAfterSubmit ?? true;
  const allowQuestionNavigation = quizData?.allowQuestionNavigation ?? true;
  const attemptStorageKey = `purrfect.quiz-attempts.${quizKey || lectureTitle}`;

  // Lịch ngày giờ mở / đóng
  const availableFrom = quizData?.availableFrom
    ? new Date(quizData.availableFrom)
    : null;
  const availableUntil = quizData?.availableUntil
    ? new Date(quizData.availableUntil)
    : null;

  // Đồng hồ thời gian thực
  const [now, setNow] = useState<Date>(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const isNotYetOpen = availableFrom ? now < availableFrom : false;
  const isExpired = availableUntil ? now > availableUntil : false;

  // Trạng thái làm bài
  const [hasStarted, setHasStarted] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(
    timeLimitMinutes * 60,
  );

  // States câu trả lời
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, number>
  >({});
  const [essayAnswers, setEssayAnswers] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [calculatedScorePercent, setCalculatedScorePercent] =
    useState<number>(0);
  const [isPassed, setIsPassed] = useState<boolean>(false);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [attemptsUsed, setAttemptsUsed] = useState(0);

  useEffect(() => {
    if (serverPath) return;
    const savedAttempts = Number(localStorage.getItem(attemptStorageKey));
    setAttemptsUsed(Number.isFinite(savedAttempts) ? savedAttempts : 0);
    setActiveQuestionIndex(0);
  }, [attemptStorageKey, serverPath]);

  // Chọn đáp án trắc nghiệm
  const handleSelectOption = (questionId: string, optionIdx: number) => {
    if (isSubmitted) return;
    setSelectedAnswers((prev) => ({
      ...prev,
      [questionId]: optionIdx,
    }));
    if (!allowQuestionNavigation) {
      const currentIndex = questions.findIndex((q) => q.id === questionId);
      if (currentIndex >= 0 && currentIndex < questions.length - 1) {
        setActiveQuestionIndex(currentIndex + 1);
      }
    }
  };

  // Nhập câu trả lời tự luận
  const handleEssayChange = (questionId: string, text: string) => {
    if (isSubmitted) return;
    setEssayAnswers((prev) => ({
      ...prev,
      [questionId]: text,
    }));
  };

  // Nộp bài và chấm điểm
  const handleSubmitQuiz = useCallback(
    async (isAutoSubmit = false) => {
      if (isSubmitting || isSubmitted) return;

      if (!isAutoSubmit) {
        const unansweredMC = questions.filter(
          (q) =>
            q.type === 'MULTIPLE_CHOICE' && selectedAnswers[q.id] === undefined,
        );
        if (unansweredMC.length > 0) {
          const confirmSubmit = await toast.confirm({
            title: 'Xác nhận nộp bài kiểm tra',
            message: `Bạn vẫn còn ${unansweredMC.length} câu trắc nghiệm chưa chọn đáp án.`,
            subMessage:
              'Bạn có chắc chắn muốn nộp bài và chấm điểm ngay bây giờ không?',
            confirmText: 'Nộp bài ngay',
            cancelText: 'Làm tiếp',
            confirmVariant: 'warning',
            type: 'warning',
          });
          if (!confirmSubmit) return;
        }
      } else {
        toast.warning('Đã hết thời gian! Hệ thống đang tự động nộp bài.');
      }

      if (locked.current || !mounted.current) return;
      locked.current = true;
      setSendError('');
      setIsSubmitting(true);

      try {
        const result = new QuizResult(
          new Quiz(quizData?.title ?? '', questions, quizKey || lectureTitle),
          studentId,
          attemptsUsed + 1,
        );
        result.submit(selectedAnswers, essayAnswers);
        if (serverPath && !session)
          throw new Error('Vui lòng mở lại bài kiểm tra.');
        if (serverPath && session) {
          const saved = await quizResults.submit(
            session.id,
            result.answers.map((answer, i) => {
              const q = questions[i];
              const choice = selectedAnswers[q.id];
              return q.type === 'ESSAY'
                ? {
                    questionId: String(q.id),
                    answerText: answer.answerText,
                  }
                : {
                    questionId: String(q.id),
                    selectedOptionId: q.originalIndexes?.[choice] ?? choice,
                  };
            }),
          );
          if (!mounted.current) return;
          setLatest(saved);
          setIsSubmitted(true);
          setAttemptsUsed(saved.attempt);
          if (saved.status === 'GRADED') {
            setCalculatedScorePercent(saved.percent ?? 0);
            setIsPassed(!!saved.passed);
            onCompleteQuiz?.(saved.percent ?? 0, !!saved.passed);
          }
          return;
        }
        const { possible: totalMaxPoints, percent: scorePercent } =
          result.automaticScore();
        const passed =
          totalMaxPoints > 0 && scorePercent >= passingScorePercent;

        setCalculatedScorePercent(scorePercent);
        setIsPassed(passed);
        setIsSubmitted(true);
        const nextAttemptsUsed = attemptsUsed + 1;
        setAttemptsUsed(nextAttemptsUsed);
        localStorage.setItem(attemptStorageKey, String(nextAttemptsUsed));

        if (onCompleteQuiz) {
          onCompleteQuiz(scorePercent, passed);
        }
      } catch (err) {
        locked.current = false;
        const message =
          (err as Error).message || 'Chưa gửi được bài. Vui lòng thử lại.';
        setSendError(message);
        toast.error(message);
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      serverPath,
      session,
      isSubmitting,
      isSubmitted,
      questions,
      essayAnswers,
      quizData,
      quizKey,
      lectureTitle,
      studentId,
      selectedAnswers,
      passingScorePercent,
      onCompleteQuiz,
      attemptsUsed,
      attemptStorageKey,
    ],
  );

  // Bộ đếm ngược thời gian làm bài (khi học viên đã bấm Bắt đầu thi)
  const submitRef = useRef(handleSubmitQuiz);
  useEffect(() => {
    submitRef.current = handleSubmitQuiz;
  }, [handleSubmitQuiz]);

  useEffect(() => {
    if (!hasStarted || isSubmitted || isSubmitting) return;
    if (secondsRemaining <= 0) {
      if (!sendError) void submitRef.current(true);
      return;
    }
    const timer = setInterval(
      () =>
        setSecondsRemaining(
          Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)),
        ),
      1000,
    );
    return () => clearInterval(timer);
  }, [hasStarted, isSubmitted, isSubmitting, secondsRemaining, sendError]);

  if (
    serverPath &&
    !hasStarted &&
    historyCount !== null &&
    maxAttempts > 0 &&
    historyCount >= maxAttempts
  ) {
    return (
      <div className="quiz-player-container">
        {history}
        {historyCount !== null && (
          <p>
            Bạn đã sử dụng đủ {maxAttempts} lần làm bài. Mở lịch sử để xem câu
            trả lời, điểm và nhận xét.
          </p>
        )}
      </div>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 1: CHƯA ĐẾN GIỜ MỞ ĐỀ (NOT YET OPEN)
  // =========================================================================
  if (isNotYetOpen && !isSubmitted && availableFrom) {
    const diffMs = availableFrom.getTime() - now.getTime();
    return (
      <div className="quiz-player-container">
        {history}
        <div className="quiz-scheduled-gate-box not-open">
          <div className="scheduled-icon-wrap">
            <IconlyTimeCircle size={44} color="#7c3aed" />
          </div>
          <span className="scheduled-badge not-open-badge">
            Chưa đến giờ mở đề
          </span>
          <h2 className="scheduled-title">
            {quizData?.title || `Bài kiểm tra: ${lectureTitle}`}
          </h2>
          <p className="scheduled-desc">
            Bài kiểm tra này đã được Giảng viên lên lịch hẹn giờ. Vui lòng quay
            lại đúng thời điểm để tham gia làm bài thi!
          </p>

          <div className="countdown-display-card">
            <span className="countdown-kicker">
              Thời gian đếm ngược đến lúc mở đề:
            </span>
            <div className="countdown-time-digits">
              {formatCountdown(diffMs)}
            </div>
          </div>

          <div className="scheduled-meta-table">
            <div className="meta-row">
              <span className="meta-label">Thời điểm mở đề:</span>
              <strong className="meta-val">
                {formatViDateTime(availableFrom)}
              </strong>
            </div>
            {availableUntil && (
              <div className="meta-row">
                <span className="meta-label">Đóng cổng vào thi:</span>
                <strong className="meta-val">
                  {formatViDateTime(availableUntil)}
                </strong>
              </div>
            )}
            <div className="meta-row">
              <span className="meta-label">Thời lượng làm bài:</span>
              <strong className="meta-val">{timeLimitMinutes} phút</strong>
            </div>
            <div className="meta-row">
              <span className="meta-label">Số lượng câu hỏi:</span>
              <strong className="meta-val">{questions.length} câu</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 2: ĐÃ HẾT HẠN VÀO THI (EXPIRED - CHƯA BẮT ĐẦU VÀ ĐÃ QUÁ HẠN MỞ CỔNG)
  // =========================================================================
  if (isExpired && !hasStarted && !isSubmitted && availableUntil) {
    return (
      <div className="quiz-player-container">
        {history}
        <div className="quiz-scheduled-gate-box expired">
          <div className="scheduled-icon-wrap expired-icon">
            <IconlyClose size={44} color="#ef4444" />
          </div>
          <span className="scheduled-badge expired-badge">
            Đã đóng cổng vào làm bài
          </span>
          <h2 className="scheduled-title">
            {quizData?.title || `Bài kiểm tra: ${lectureTitle}`}
          </h2>
          <p className="scheduled-desc">
            Thời hạn mở cổng vào làm bài kiểm tra này đã khép lại vào lúc:
            <br />
            <strong>{formatViDateTime(availableUntil)}</strong>
          </p>
          <p className="scheduled-sub-note">
            Học viên đã vào thi trước thời điểm trên vẫn được hoàn thành trọn
            vẹn toàn bộ thời lượng bài làm. Nếu bạn chưa kịp tham gia, vui lòng
            liên hệ Giảng viên để được gia hạn quyền vào thi.
          </p>
          {onNextLecture && (
            <button
              type="button"
              className="btn-next-lecture"
              onClick={onNextLecture}
              style={{ marginTop: '16px' }}
            >
              Chuyển sang bài học tiếp theo ›
            </button>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 3: MÀN HÌNH CHUẨN BỊ (START EXAM SCREEN)
  // =========================================================================
  if (!hasStarted && !isSubmitted) {
    return (
      <div className="quiz-player-container">
        {history}
        <div className="quiz-start-screen">
          <h1 className="quiz-start-title">
            {quizData?.title || `Bài kiểm tra: ${lectureTitle}`}
          </h1>

          {quizData?.description && (
            <p className="quiz-start-desc">{quizData.description}</p>
          )}

          {serverPath && questions.some((q) => q.type === 'ESSAY') && (
            <p>
              Trắc nghiệm được chấm ngay. Giảng viên sẽ chấm tự luận và nhận xét
              từng câu. Điểm cả bài quyết định kết quả hoàn thành.
            </p>
          )}
          {serverPath && (
            <p>
              Số lần làm bài:{' '}
              {quizData?.maxRetakes && quizData.maxRetakes > 0
                ? quizData.maxRetakes
                : 'không giới hạn'}
            </p>
          )}
          <div className="quiz-exam-guidelines">
            <h3 className="guidelines-heading">Quy chế & Thông số bài thi:</h3>
            <div className="guidelines-grid">
              <div className="guideline-item">
                <span className="item-label">Số lượng câu hỏi</span>
                <strong className="item-value">{questions.length} câu</strong>
              </div>
              <div className="guideline-item">
                <span className="item-label">Điểm tối thiểu đạt</span>
                <strong className="item-value">{passingScorePercent}%</strong>
              </div>
              <div className="guideline-item">
                <span className="item-label">Thời gian làm bài</span>
                <strong className="item-value highlight">
                  {timeLimitMinutes} phút
                </strong>
              </div>
              {availableUntil && (
                <div className="guideline-item guideline-item-due-date">
                  <span className="item-label">Hạn nộp bài</span>
                  <strong className="item-value">
                    {formatViDateTime(availableUntil)}
                  </strong>
                </div>
              )}
            </div>

            {(availableFrom || availableUntil) && (
              <div className="guideline-schedule-note">
                <strong>Lịch mở cổng:</strong> Mở từ{' '}
                {availableFrom ? formatViDateTime(availableFrom) : 'Bây giờ'}{' '}
                đến{' '}
                {availableUntil
                  ? formatViDateTime(availableUntil)
                  : 'Không giới hạn'}
                .
                <div
                  style={{
                    marginTop: '4px',
                    fontSize: '12px',
                    color: '#0369a1',
                  }}
                >
                  ℹ️ Bạn chỉ cần bấm "Bắt đầu làm bài" trước thời điểm đóng
                  cổng, hệ thống đảm bảo bạn được làm đủ {timeLimitMinutes}{' '}
                  phút.
                </div>
              </div>
            )}
          </div>

          <div className="quiz-start-actions">
            <button
              type="button"
              className="btn-start-exam-now"
              disabled={starting}
              onClick={async () => {
                let remaining = timeLimitMinutes * 60;
                if (serverPath) {
                  setStarting(true);
                  try {
                    const started = await quizResults.start(serverPath);
                    remaining = started.remaining ?? remaining;
                    setSession(started);
                    setAttemptsUsed(started.attempt - 1);
                  } catch (err) {
                    toast.error((err as Error).message);
                    return;
                  } finally {
                    setStarting(false);
                  }
                }
                setAttemptQuestions(
                  quizData?.shuffleQuestions === false
                    ? sourceQuestions
                    : shuffleForAttempt(sourceQuestions),
                );
                setHasStarted(true);
                deadline.current = Date.now() + remaining * 1000;
                setSecondsRemaining(remaining);
              }}
            >
              {starting ? (
                'Đang mở đề…'
              ) : (
                <span>Bắt đầu làm bài thi ({timeLimitMinutes} phút)</span>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 4: ĐANG LÀM BÀI HOẶC ĐÃ NỘP BÀI (ACTIVE EXAM)
  // =========================================================================
  const timerMinutes = Math.floor(secondsRemaining / 60);
  const timerSecs = secondsRemaining % 60;
  const isUrgent = secondsRemaining < 180 && !isSubmitted; // Dưới 3 phút
  const finalPass = latest?.passed ?? isPassed;

  return (
    <div className="quiz-player-container">
      {isSubmitted && history}
      {sendError && (
        <div role="alert">
          {sendError}{' '}
          <button onClick={() => void handleSubmitQuiz(false)}>
            Gửi lại bài
          </button>
        </div>
      )}
      {/* Quiz Header & Live Timer Bar */}
      <div className="quiz-player-header">
        <div className="quiz-header-top-row">
          <div className="quiz-badge-wrap">
            <span className="quiz-badge-meta">{questions.length} câu hỏi</span>
          </div>

          {/* ĐỒNG HỒ ĐẾM NGƯỢC THỜI GIAN LÀM BÀI */}
          {!isSubmitted && (
            <div className={`quiz-live-timer ${isUrgent ? 'urgent' : ''}`}>
              <IconlyTimeCircle size={18} color="currentColor" />
              <span>
                Còn lại:{' '}
                <strong>
                  {timerMinutes.toString().padStart(2, '0')}:
                  {timerSecs.toString().padStart(2, '0')}
                </strong>
              </span>
            </div>
          )}
        </div>

        <h2 className="quiz-player-title">
          {quizData?.title || `Bài kiểm tra: ${lectureTitle}`}
        </h2>
        {quizData?.description && (
          <p className="quiz-player-desc">{quizData.description}</p>
        )}
      </div>

      {/* Result Banner khi đã nộp bài */}
      {isSubmitted && (
        <div
          className={`quiz-result-banner ${pending ? 'qr-pending' : finalPass ? 'result-passed' : 'result-failed'}`}
        >
          <div className="result-info-box">
            <p className="result-score-text">
              {pending ? (
                <>
                  <strong>Chờ giảng viên chấm tự luận</strong>
                  <br />
                  Đã lưu bài.{' '}
                  {latest?.answers.some(
                    (a) => a.type === 'MULTIPLE_CHOICE',
                  ) && <>Điểm trắc nghiệm: {latest.totalScore} điểm. </>}
                  Kết quả cuối cùng sẽ có trong lịch sử.
                </>
              ) : (
                <>
                  {finalPass ? 'Đạt' : 'Chưa đạt'} · Điểm của bạn:{' '}
                  <strong>{latest?.percent ?? calculatedScorePercent}%</strong>
                </>
              )}
            </p>
            {latest &&
              latest.answers.some((a) => a.type === 'MULTIPLE_CHOICE') && (
                <p>
                  Trắc nghiệm đúng{' '}
                  {
                    latest.answers.filter(
                      (a) => a.type === 'MULTIPLE_CHOICE' && (a.score ?? 0) > 0,
                    ).length
                  }
                  /
                  {
                    latest.answers.filter((a) => a.type === 'MULTIPLE_CHOICE')
                      .length
                  }{' '}
                  câu
                </p>
              )}
            <div className="result-action-buttons">
              {finalPass && onNextLecture && (
                <button
                  type="button"
                  className="btn-next-lecture"
                  onClick={onNextLecture}
                >
                  Sang bài học tiếp theo ›
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Danh sách câu hỏi */}
      <div className="quiz-attempt-layout">
        <aside className="quiz-question-nav" aria-label="Danh sách câu hỏi">
          <span className="quiz-question-nav-title">Câu hỏi</span>
          <div className="quiz-question-nav-list">
            {questions.map((question, index) => {
              const answered =
                selectedAnswers[question.id] !== undefined ||
                Boolean(essayAnswers[question.id]?.trim());
              const disabled =
                !isSubmitted &&
                !allowQuestionNavigation &&
                index !== activeQuestionIndex;
              return (
                <button
                  key={question.id || index}
                  type="button"
                  className={`quiz-question-nav-button ${
                    index === activeQuestionIndex ? 'active' : ''
                  } ${answered ? 'answered' : ''}`}
                  disabled={disabled}
                  onClick={() => setActiveQuestionIndex(index)}
                  aria-label={`Câu ${index + 1}${answered ? ' đã trả lời' : ''}`}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
        </aside>

        <div className="quiz-questions-list">
          {questions.map((q, idx) => {
            if (idx !== activeQuestionIndex) return null;
            const isMC = q.type === 'MULTIPLE_CHOICE';
            const selectedOption = selectedAnswers[q.id];
            const correctOption = Number(q.correctAnswer);
            const isCorrect = isMC && selectedOption === correctOption;

            return (
              <div
                key={q.id || idx}
                className={`quiz-question-card ${
                  isSubmitted && showAnswersAfterSubmit
                    ? isMC
                      ? isCorrect
                        ? 'card-correct'
                        : 'card-wrong'
                      : 'card-essay-reviewed'
                    : ''
                }`}
              >
                {/* Question Meta */}
                <div className="question-header-row">
                  <span className="q-index">Câu {idx + 1}</span>
                </div>

                {/* Question Text */}
                <p className="question-title-text">{q.question}</p>

                {/* Form trắc nghiệm */}
                {isMC && q.options && (
                  <div className="mc-options-grid">
                    {q.options.map((optText, optIdx) => {
                      const isSelected = selectedOption === optIdx;
                      const isTheCorrectOne = correctOption === optIdx;

                      let optionStateClass = '';
                      if (isSubmitted) {
                        if (showAnswersAfterSubmit && isTheCorrectOne) {
                          optionStateClass = 'opt-is-correct';
                        } else if (isSelected && !isTheCorrectOne) {
                          optionStateClass = 'opt-is-wrong';
                        }
                      } else if (isSelected) {
                        optionStateClass = 'opt-selected';
                      }

                      const optLetter = String.fromCharCode(65 + optIdx); // A, B, C, D

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          className={`mc-option-btn ${optionStateClass}`}
                          onClick={() => handleSelectOption(q.id, optIdx)}
                          disabled={
                            isSubmitted ||
                            isSubmitting ||
                            secondsRemaining === 0
                          }
                        >
                          <span className="opt-letter">{optLetter}</span>
                          <span className="opt-text">{optText}</span>
                          {isSubmitted &&
                            showAnswersAfterSubmit &&
                            isTheCorrectOne && (
                              <span className="opt-status-icon icon-success">
                                <IconlyTick size={16} color="#16a34a" />
                              </span>
                            )}
                          {isSubmitted && isSelected && !isTheCorrectOne && (
                            <span className="opt-status-icon icon-error">
                              <IconlyClose size={16} color="#dc2626" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Form tự luận */}
                {!isMC && (
                  <div className="essay-answer-box">
                    <textarea
                      className="essay-input-area"
                      placeholder="Nhập câu trả lời của bạn…"
                      rows={4}
                      value={essayAnswers[q.id] || ''}
                      onChange={(e) => handleEssayChange(q.id, e.target.value)}
                      disabled={
                        isSubmitted || isSubmitting || secondsRemaining === 0
                      }
                    />

                    {!allowQuestionNavigation &&
                      !isSubmitted &&
                      idx < questions.length - 1 && (
                        <button
                          type="button"
                          className="btn-next-lecture"
                          onClick={() => setActiveQuestionIndex(idx + 1)}
                        >
                          Câu tiếp theo
                        </button>
                      )}
                    {isSubmitted && (
                      <div className="essay-self-review-panel">
                        {serverPath ? (
                          <strong>
                            {pending
                              ? 'Đã gửi giảng viên chấm'
                              : 'Xem điểm và nhận xét trong lịch sử bài làm'}
                          </strong>
                        ) : (
                          <>
                            <strong>Tự luận – tự đối chiếu</strong>
                            <p>
                              Phần này không được chấm tự động và không tính vào
                              điểm trắc nghiệm.
                            </p>
                          </>
                        )}
                        {showAnswersAfterSubmit && q.sampleAnswer && (
                          <div className="essay-sample-box">
                            <strong>Đáp án mẫu / tiêu chí tham khảo:</strong>{' '}
                            {q.sampleAnswer}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Giải thích của AI khi nộp bài */}
                {isSubmitted &&
                  showAnswersAfterSubmit &&
                  isMC &&
                  q.explanation && (
                    <div className="ai-explanation-box">
                      <div className="ai-exp-header">
                        <IconlyDocument size={15} color="#111111" />
                        <span>Giải thích</span>
                      </div>
                      <p className="ai-exp-content">{q.explanation}</p>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Submit Action */}
      {!isSubmitted && (
        <div className="quiz-player-footer">
          <div className="footer-status-text">
            Đã trả lời:{' '}
            <strong>
              {Object.keys(selectedAnswers).length +
                Object.keys(essayAnswers).filter(
                  (k) => (essayAnswers[k] || '').trim().length > 0,
                ).length}
            </strong>{' '}
            / {questions.length} câu
          </div>
          <button
            type="button"
            className="btn-submit-quiz"
            onClick={() => handleSubmitQuiz(false)}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <IconlySparkles size={16} color="#ffffff" />
                <span>Đang chấm điểm</span>
              </>
            ) : (
              <>
                <IconlyTick size={16} color="#ffffff" />
                <span>Nộp bài & Chấm điểm</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
