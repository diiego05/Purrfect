import type { IUser } from '../models/User';
type Profile = Pick<IUser, 'fullName' | 'avatarUrl' | 'phoneNumber' | 'bio'>;
export class User {
  readonly changes: Record<string, unknown> = {};
  #data: Partial<IUser>;
  constructor(
    readonly id: string,
    data: Partial<IUser> = {},
    readonly interestedCategoryIds: readonly string[] = [],
  ) {
    this.#data = data;
  }
  get email() {
    return this.#data.email;
  }
  get fullName() {
    return this.#data.fullName;
  }
  get avatarUrl() {
    return this.#data.avatarUrl;
  }
  get bio() {
    return this.#data.bio;
  }
  get phoneNumber() {
    return this.#data.phoneNumber;
  }
  get role() {
    return this.#data.role;
  }
  get status() {
    return this.#data.status;
  }
  get createdAt() {
    return this.#data.createdAt;
  }
  get updatedAt() {
    return this.#data.updatedAt;
  }
  get passwordHash() {
    return this.#data.passwordHash;
  }

  changePassword(newPasswordHash: string) {
    this.#data.passwordHash = newPasswordHash;
  }
  updateProfile(profile: Partial<Profile>) {
    for (const key of [
      'fullName',
      'avatarUrl',
      'phoneNumber',
      'bio',
    ] as const) {
      const value = profile[key];
      if (value !== undefined) this.#data[key] = value;
    }
  }
  activate() {
    Object.assign(this.changes, {
      status: 'ACTIVE',
      isLocked: false,
      lockedUntil: null,
    });
    Object.assign(this.#data, this.changes);
  }
  unblock() {
    this.activate();
  }
  block() {
    this.changes.status = 'BLOCKED';
    this.#data.status = 'BLOCKED';
  }
}
export class Category {
  constructor(readonly data: { _id?: unknown; name: string; slug: string }) {}
  get id() {
    return this.data._id?.toString();
  }
  get slug() {
    return this.data.slug;
  }
  get categoryName() {
    return this.data.name;
  }
  changeName(name: string) {
    this.data.name = name.trim();
  }
  changeSlug(slug: string) {
    this.data.slug = slug;
  }
}
export class Certificate {
  constructor(
    readonly verificationUuid: string,
    readonly issuedAt: Date,
    readonly id?: string,
    readonly studentId?: string,
    readonly courseId?: string,
    readonly pdfUrl?: string,
  ) {}
  verify(code: string) {
    return this.verificationUuid === code.trim().toUpperCase();
  }
}
export class UserAiQuota {
  constructor(
    readonly month: string,
    public aiQuizGenUsed: number,
    readonly aiQuizGenLimit: number,
    readonly aiChatUsed?: number,
    readonly aiChatLimit?: number,
    readonly userId?: string,
    readonly id?: string,
  ) {}
  getRemainingQuizGeneration() {
    return Math.max(0, this.aiQuizGenLimit - this.aiQuizGenUsed);
  }
  canConsumeQuizGeneration(amount: number) {
    return (
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      amount <= this.getRemainingQuizGeneration()
    );
  }
  consumeQuizGeneration(amount: number) {
    if (!this.canConsumeQuizGeneration(amount))
      throw new RangeError('Quiz quota exceeded');
    this.aiQuizGenUsed += amount;
  }
}
