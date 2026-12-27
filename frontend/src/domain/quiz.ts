import type { QuizQuestionItem } from '../types/instructorCourse';

export class QuizOption {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
  constructor(
    questionId: string,
    index: number,
    text: string,
    correct: boolean,
  ) {
    this.id = questionId + '-' + index;
    this.label = String.fromCharCode(65 + index);
    this.text = text;
    this.isCorrect = correct;
  }
  markCorrect() {
    this.isCorrect = true;
  }
  unmarkCorrect() {
    this.isCorrect = false;
  }
}
export class QuizQuestion {
  id: string;
  questionText: string;
  type: QuizQuestionItem['type'];
  maxScore: number;
  options: QuizOption[];
  explanation: string;
  orderIndex: number;
  gradingMode: 'AUTO' | 'MANUAL';
  constructor(q: QuizQuestionItem, orderIndex = 0) {
    this.orderIndex = orderIndex;
    this.gradingMode = q.type === 'ESSAY' ? 'MANUAL' : 'AUTO';
    this.id = q.id;
    this.questionText = q.question;
    this.type = q.type;
    this.explanation = q.explanation;
    this.maxScore = q.points || 10;
    this.options = (q.options ?? []).map(
      (text, i) => new QuizOption(q.id, i, text, i === Number(q.correctAnswer)),
    );
  }
  isChoiceQuestion() {
    return this.type === 'MULTIPLE_CHOICE';
  }
  isEssayQuestion() {
    return this.type === 'ESSAY';
  }
  setGradingMode(mode: string) {
    if (mode !== 'MANUAL' && mode !== 'AUTO') return false;
    if (mode === 'AUTO' && this.isEssayQuestion()) return false;
    this.gradingMode = mode;
    return true;
  }
  canAutoGrade() {
    return this.isChoiceQuestion() && this.gradingMode === 'AUTO';
  }
  requiresManualGrading() {
    return this.gradingMode === 'MANUAL';
  }
}
export class Quiz {
  questions: QuizQuestion[];
  title: string;
  id: string;
  constructor(title: string, data: QuizQuestionItem[], id = title) {
    this.id = id;
    this.title = title;
    this.questions = data.map((q, i) => new QuizQuestion(q, i));
  }
  addQuestion(q: QuizQuestion) {
    q.orderIndex = this.questions.length;
    this.questions.push(q);
  }
  removeQuestion(q: QuizQuestion) {
    this.questions = this.questions.filter((x) => x !== q);
    this.questions.forEach((question, index) => {
      question.orderIndex = index;
    });
  }
  validate() {
    const ids = new Set(this.questions.map((q) => q.id));
    return (
      this.questions.length > 0 &&
      ids.size === this.questions.length &&
      this.questions.every(
        (q) =>
          !!q.id &&
          !!q.questionText.trim() &&
          Number.isFinite(q.maxScore) &&
          q.maxScore > 0 &&
          (q.isEssayQuestion() ||
            (q.options.length >= 2 &&
              (!q.canAutoGrade() ||
                q.options.filter((o) => o.isCorrect).length === 1))),
      )
    );
  }
  getTotalScore() {
    return this.questions.reduce((sum, q) => sum + q.maxScore, 0);
  }
}
export class QuizAnswer {
  question: QuizQuestion;
  option?: QuizOption;
  answerText = '';
  feedback = '';
  score?: number;
  id: string;
  constructor(question: QuizQuestion, id = question.id) {
    this.id = id;
    this.question = question;
  }
  selectOption(option: QuizOption) {
    if (!this.question.options.includes(option))
      throw new Error('Invalid option');
    this.option = option;
  }
  enterEssayAnswer(text: string) {
    this.answerText = text;
  }
  isGraded() {
    return this.score !== undefined;
  }
  autoGrade() {
    if (!this.question.canAutoGrade()) return false;
    this.assignScore(this.option?.isCorrect ? this.question.maxScore : 0, '');
    return true;
  }
  assignScore(score: number, feedback: string) {
    if (!Number.isFinite(score) || score < 0 || score > this.question.maxScore)
      throw new RangeError('Invalid score');
    this.score = score;
    this.feedback = feedback;
  }
}
export class QuizResult {
  answers: QuizAnswer[];
  status: 'DRAFT' | 'PENDING_GRADING' | 'GRADED' = 'DRAFT';
  submittedAt?: Date;
  gradedAt?: Date;
  id: string;
  quiz: Quiz;
  studentId?: string;
  instructorId?: string;
  get totalScore() {
    return this.calculateTotalScore();
  }
  constructor(quiz: Quiz, studentId?: string, attempt = 1) {
    this.quiz = quiz;
    this.studentId = studentId;
    this.id = JSON.stringify([quiz.id, studentId, attempt]);
    this.answers = quiz.questions.map(
      (q) => new QuizAnswer(q, this.id + ':' + q.id),
    );
  }
  submit(choices: Record<string, number>, essays: Record<string, string>) {
    if (this.submittedAt) throw new Error('Already submitted');
    this.submittedAt = new Date();
    for (const a of this.answers) {
      const q = a.question;
      if (q.isEssayQuestion()) a.enterEssayAnswer(essays[q.id] ?? '');
      else {
        const option = q.options[choices[q.id]];
        if (option) a.selectOption(option);
        a.autoGrade();
      }
    }
    if (this.hasPendingManualAnswers()) this.markPendingGrading();
    else this.finalizeGrading();
  }
  hasPendingManualAnswers() {
    return this.answers.some(
      (a) => a.question.requiresManualGrading() && !a.isGraded(),
    );
  }
  markPendingGrading() {
    this.status = 'PENDING_GRADING';
  }
  finalizeGrading(instructorId?: string) {
    if (!this.submittedAt || this.answers.some((a) => !a.isGraded()))
      throw new Error('Incomplete grading');
    this.instructorId = instructorId;
    this.status = 'GRADED';
    this.gradedAt = new Date();
  }
  calculateTotalScore() {
    return this.answers.reduce((sum, a) => sum + (a.score ?? 0), 0);
  }
  // The player reports only automatically graded questions.
  automaticScore() {
    const choices = this.answers.filter((a) => a.question.canAutoGrade());
    const possible = choices.reduce((sum, a) => sum + a.question.maxScore, 0);
    const earned = choices.reduce((sum, a) => sum + (a.score ?? 0), 0);
    return {
      possible,
      percent: possible > 0 ? Math.round((earned * 100) / possible) : 0,
    };
  }
}
