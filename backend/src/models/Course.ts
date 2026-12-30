import mongoose, { Document, Schema } from 'mongoose';

export type CourseStatus =
  'DRAFT' | 'PENDING_APPROVAL' | 'PUBLISHED' | 'REJECTED' | 'DISABLED';

export type CourseLevel = 'Beginner' | 'Intermediate' | 'Advanced';

export interface IQuizQuestion {
  id: string;
  type: 'MULTIPLE_CHOICE' | 'ESSAY';
  question: string;
  options?: string[]; // 4 lựa chọn cho trắc nghiệm
  correctAnswer?: number | string; // index (0..3) hoặc từ khóa gợi ý
  explanation: string; // Giải thích chi tiết từ AI
  sampleAnswer?: string; // Đáp án mẫu cho tự luận
  points?: number; // Điểm số
}

export interface IQuizData {
  title?: string;
  description?: string;
  passingScore?: number; // % điểm đạt (mặc định 80)
  questions: IQuizQuestion[];
  availableFrom?: string; // Thời điểm bắt đầu mở bài thi (ISO string e.g. 2026-11-20T08:00)
  availableUntil?: string; // Thời điểm kết thúc hạn nộp (ISO string e.g. 2026-11-20T22:00)
  timeLimitMinutes?: number; // Thời gian làm bài (phút, ví dụ 15, 30, 45, 60)
  shuffleQuestions?: boolean;
  showAnswersAfterSubmit?: boolean; // Hiển thị đáp án đúng khi xem lại sau khi nộp
  maxRetakes?: number; // 0 = không giới hạn số lần làm lại
  allowQuestionNavigation?: boolean; // Cho phép chuyển tự do giữa các câu
}

export interface ILecture {
  _id?: mongoose.Types.ObjectId;
  title: string;
  type: 'VIDEO' | 'DOCUMENT' | 'QUIZ';
  contentUrl?: string;
  fileName?: string;
  fileSize?: number; // bytes (<= 2GB)
  durationMinutes: number;
  isPreview: boolean;
  isHidden?: boolean;
  order: number;
  compressionStatus?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  transcript?: string; // trích xuất phụ đề cho RAG Chatbot
  transcriptStatus?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  quizData?: IQuizData; // Dữ liệu bài kiểm tra trắc nghiệm & tự luận nếu type === 'QUIZ'
}

export interface ISection {
  _id?: mongoose.Types.ObjectId;
  title: string;
  order: number;
  isHidden?: boolean;
  lectures: ILecture[];
}

export interface ICourseModel extends mongoose.Model<ICourse> {
  verifyOwnership(
    courseId: string | mongoose.Types.ObjectId,
    instructorId: string | mongoose.Types.ObjectId,
  ): Promise<boolean>;
}

export interface ICourse extends Document {
  _id: mongoose.Types.ObjectId;
  instructorId?: mongoose.Types.ObjectId | null;
  categoryId?: mongoose.Types.ObjectId | null;
  skillIds: mongoose.Types.ObjectId[];
  level: CourseLevel;
  title: string;
  titleEn?: string;
  slug: string;
  shortDescription: string;
  shortDescriptionEn?: string;
  description?: string;
  descriptionEn?: string;
  learningOutcomes?: string[];
  skillNames?: string[];
  thumbnailUrl: string;
  badge?: string; // 'NEW', 'HOT', 'BESTSELLER', etc.
  price: number;
  discountPrice?: number;
  durationHours: number; // e.g. 20 -> displays as '20h'
  durationText?: string; // e.g. '20h'
  status: CourseStatus;
  draftData?: Record<string, unknown>;
  averageRating: number;
  totalStudents: number;
  isForYou: boolean;
  prerequisiteCourseIds?: mongoose.Types.ObjectId[];
  sections: ISection[];
  rejectionReason?: string;
  publishedAt?: Date;
  isDeleted: boolean;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const lectureSchema = new Schema<ILecture>(
  {
    title: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ['VIDEO', 'DOCUMENT', 'QUIZ'],
      default: 'VIDEO',
    },
    contentUrl: { type: String, default: '' },
    fileName: { type: String, default: '' },
    fileSize: { type: Number, default: 0 },
    durationMinutes: { type: Number, default: 10 },
    isPreview: { type: Boolean, default: false },
    isHidden: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
    compressionStatus: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'COMPLETED',
    },
    transcript: { type: String, default: '' },
    transcriptStatus: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'COMPLETED',
    },
    quizData: { type: Schema.Types.Mixed, default: null },
  },
  { _id: true },
);

const sectionSchema = new Schema<ISection>(
  {
    title: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    isHidden: { type: Boolean, default: false },
    lectures: [lectureSchema],
  },
  { _id: true },
);

const courseSchema = new Schema<ICourse>(
  {
    instructorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    skillIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Skill',
      },
    ],
    level: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: 'Beginner',
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    titleEn: {
      type: String,
      default: '',
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    shortDescription: {
      type: String,
      default: '',
      trim: true,
    },
    shortDescriptionEn: {
      type: String,
      default: '',
      trim: true,
    },
    description: {
      type: String,
      default: '',
    },
    descriptionEn: {
      type: String,
      default: '',
    },
    learningOutcomes: {
      type: [String],
      default: [],
    },
    skillNames: {
      type: [String],
      default: [],
    },
    thumbnailUrl: {
      type: String,
      required: true,
    },
    badge: {
      type: String,
      default: '',
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      default: 0,
    },
    discountPrice: {
      type: Number,
      default: 0,
    },
    durationHours: {
      type: Number,
      default: 0,
    },
    durationText: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PENDING_APPROVAL', 'PUBLISHED', 'REJECTED', 'DISABLED'],
      default: 'PUBLISHED',
      index: true,
    },
    // Bản chỉnh sửa của khóa đã phát hành; không thay đổi nội dung công khai
    // cho đến khi quy trình phê duyệt hoàn tất.
    draftData: { type: Schema.Types.Mixed, default: null },
    averageRating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    totalStudents: {
      type: Number,
      default: 0,
    },
    isForYou: {
      type: Boolean,
      default: false,
    },
    prerequisiteCourseIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Course',
      },
    ],
    sections: {
      type: [sectionSchema],
      default: [],
    },
    rejectionReason: {
      type: String,
      default: '',
    },
    publishedAt: {
      type: Date,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'courses',
  },
);

// Indexes phục vụ Content-Based search và lọc
courseSchema.index({ categoryId: 1, level: 1, status: 1 });
courseSchema.index({ skillIds: 1 });

// Khớp Sequence Diagram 3.2.23: verifyOwnership(courseId, instructorId) -> isOwner()
courseSchema.statics.verifyOwnership = async function (
  courseId: string | mongoose.Types.ObjectId,
  instructorId: string | mongoose.Types.ObjectId,
): Promise<boolean> {
  if (
    !mongoose.Types.ObjectId.isValid(courseId) ||
    !mongoose.Types.ObjectId.isValid(instructorId)
  ) {
    return false;
  }
  const course = await this.findOne({
    _id: courseId,
    instructorId,
    isDeleted: false,
  });
  return Boolean(course);
};

export const Course = mongoose.model<ICourse, ICourseModel>(
  'Course',
  courseSchema,
);
