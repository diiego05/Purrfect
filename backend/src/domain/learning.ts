import type { IQuizData } from '../models/Course';
import type { Certificate } from './accounts';
type SectionData = {
  _id?: unknown;
  title?: string;
  order?: number;
  lectures?: Array<{
    _id?: unknown;
    title?: string;
    type?: string;
    quizData?: IQuizData;
    durationMinutes?: number;
    contentUrl?: string;
    isPreview?: boolean;
    transcript?: string;
  }>;
};
export class Lecture {
  constructor(
    readonly id: string,
    readonly moduleId: string,
    public title: string,
    public duration = 0,
    public videoUrl = '',
    public isFreePreview = false,
    public transcriptText = '',
    readonly type = 'VIDEO',
    readonly quiz?: IQuizData,
  ) {}
  hasTranscript() {
    return !!this.transcriptText.trim();
  }
  saveTranscript(text: string) {
    this.transcriptText = text;
  }
  setFreePreview(value: boolean) {
    this.isFreePreview = value;
  }
  updateContent(title: string, url: string, duration: number) {
    this.title = title;
    this.videoUrl = url;
    this.duration = duration;
  }
}
export class Module {
  constructor(
    readonly id: string,
    public title: string,
    public orderIndex: number,
    readonly lectures: Lecture[],
  ) {}
  rename(name: string) {
    this.title = name;
  }
  changeOrder(index: number) {
    this.orderIndex = index;
  }
}
export class Course {
  constructor(
    readonly data: {
      _id?: unknown;
      instructorId?: unknown;
      categoryId?: unknown;
      title?: string;
      slug?: string;
      createdAt?: Date;
      deletedAt?: Date | null;
      isDeleted?: boolean;
      totalStudents?: number;
      averageRating?: number;
      sections?: SectionData[];
      price: number;
      discountPrice?: number | null;
      status?: string;
      publishedAt?: Date;
      rejectionReason?: string;
    },
  ) {}

  get id() {
    return this.data._id?.toString();
  }
  get instructorId() {
    return this.data.instructorId?.toString();
  }
  get categoryId() {
    return this.data.categoryId?.toString();
  }
  get modules() {
    return Course.modules(this.data.sections ?? []);
  }
  get price() {
    return this.data.price;
  }
  get discountPrice() {
    return this.data.discountPrice;
  }
  get title() {
    return this.data.title;
  }
  get slug() {
    return this.data.slug;
  }
  get status() {
    return this.data.status;
  }
  get createdAt() {
    return this.data.createdAt;
  }
  get deletedAt() {
    return this.data.deletedAt;
  }
  get isDeleted() {
    return this.data.isDeleted;
  }
  get totalStudents() {
    return this.data.totalStudents;
  }
  get averageRating() {
    return this.data.averageRating;
  }

  updateInformation(
    title: string | undefined,
    slug: string | undefined,
    price: number,
    discountPrice?: number,
  ) {
    if (title !== undefined) this.data.title = title;
    if (slug !== undefined) this.data.slug = slug;
    this.data.price = price;
    this.data.discountPrice = discountPrice;
  }
  approve() {
    this.data.status = 'PUBLISHED';
    this.data.publishedAt = new Date();
    this.data.rejectionReason = undefined;
  }
  reject(reason: string) {
    this.data.status = 'REJECTED';
    this.data.rejectionReason = reason;
  }
  submitForApproval() {
    this.data.status = 'PENDING_APPROVAL';
    this.data.rejectionReason = '';
  }
  suspend(reason?: string) {
    if (reason !== undefined) this.data.rejectionReason = reason;
    this.data.status = 'DISABLED';
  }
  getCurrentPrice() {
    const { price, discountPrice: d } = this.data;
    return d && d > 0 && d < price ? d : price;
  }
  static modules(sections: SectionData[]) {
    return sections.map((s, i) => {
      const id = String(s._id ?? i);
      return new Module(
        id,
        s.title ?? '',
        s.order ?? i,
        (Array.isArray(s.lectures) ? s.lectures : []).map(
          (l) =>
            new Lecture(
              String(l._id ?? ''),
              id,
              l.title ?? '',
              l.durationMinutes,
              l.contentUrl,
              l.isPreview,
              l.transcript,
              l.type,
              l.quizData,
            ),
        ),
      );
    });
  }
}
export class LectureProgress {
  isCompleted = false;
  lastWatchedSecond = 0;
  constructor(
    readonly id: string,
    readonly lectureId: string = id,
  ) {}
  markCompleted() {
    this.isCompleted = true;
  }
  markWatched(second: number) {
    if (Number.isFinite(second) && second >= 0) this.lastWatchedSecond = second;
  }
}
export class Enrollment {
  get id() {
    return this.studentId + ':' + this.courseId;
  }
  get progressPercent() {
    return this.getProgressPercent(this.totalLectures);
  }
  readonly progress = new Map<string, LectureProgress>();
  constructor(
    readonly studentId: string,
    readonly courseId: string,
    readonly enrolledAt?: Date,
    readonly totalLectures = 0,
    readonly certificate?: Certificate,
  ) {}
  static isAccessible(paid: boolean, blocked: boolean, enrolled: boolean) {
    return paid || (!blocked && enrolled);
  }
  updateProgress(
    key: string,
    completed: boolean,
    lectureId?: string,
    second?: number,
  ) {
    if (!completed) {
      this.progress.delete(key);
      return;
    }
    const entry = this.progress.get(key) ?? new LectureProgress(key, lectureId);
    if (second !== undefined) entry.markWatched(second);
    entry.markCompleted();
    this.progress.set(key, entry);
  }
  getProgressPercent(total: number) {
    return total > 0
      ? Math.min(100, Math.round((this.progress.size * 100) / total))
      : 0;
  }
  isCompleted(total = this.totalLectures) {
    return total > 0 && this.progress.size >= total;
  }
}
