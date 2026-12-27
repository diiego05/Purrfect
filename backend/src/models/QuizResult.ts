import { Schema, model } from 'mongoose';

// Existing lectures embed one quiz. Its persistent lecture id identifies the quiz.
// Question ids in the editor are strings, and options are stored by original index.
const answer = new Schema({
  questionId: { type: String, required: true },
  questionText: { type: String, required: true },
  type: { type: String, required: true, enum: ['MULTIPLE_CHOICE', 'ESSAY'] },
  maxScore: { type: Number, required: true, min: 0 },
  options: [String],
  correctAnswer: Number,
  explanation: String,
  sampleAnswer: String,
  selectedOptionId: Number,
  answerText: String,
  score: { type: Number, min: 0 },
  feedback: String,
});
const schema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    quizId: { type: Schema.Types.ObjectId, required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    studentName: { type: String, required: true },
    courseTitle: { type: String, required: true },
    title: { type: String, required: true },
    attempt: { type: Number, required: true },
    status: {
      type: String,
      enum: ['STARTED', 'PENDING_GRADING', 'GRADED'],
      required: true,
    },
    startedAt: { type: Date, default: Date.now },
    expiresAt: Date,
    submittedAt: Date,
    gradedAt: Date,
    gradedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    answers: [answer],
    totalScore: { type: Number, default: 0 },
    maxScore: { type: Number, required: true },
    passingScore: { type: Number, required: true },
    percent: Number,
    passed: Boolean,
  },
  { collection: 'quiz_results' },
);
schema.index(
  { studentId: 1, courseId: 1, quizId: 1, attempt: 1 },
  { unique: true },
);
schema.index({ courseId: 1, status: 1, submittedAt: -1 });
// Only abandoned attempts have an expiration timestamp.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const QuizResult = model('QuizResult', schema);
export type Attempt = InstanceType<typeof QuizResult>;
