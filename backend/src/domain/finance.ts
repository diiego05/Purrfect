type RequestData = {
  _id?: unknown;
  userId?: unknown;
  instructorId?: unknown;
  processedBy?: unknown;
  reason?: string;
  progressAtRequest?: number;
  hasCertificate?: boolean;
  status: string;
  rejectionReason?: string;
  createdAt?: Date;
  processedAt?: Date;
};
class Decision {
  constructor(readonly data: RequestData) {}
  get id() {
    return this.data._id?.toString();
  }
  get status() {
    return this.data.status;
  }
  get processedAt() {
    return this.data.processedAt;
  }
  get adminId() {
    return this.data.processedBy?.toString();
  }
  submit() {
    if (this.data.status !== 'DRAFT' && this.data.status !== 'PENDING')
      throw new Error('Request already processed');
    this.data.status = 'PENDING';
  }
  get requestedAt() {
    return this.data.createdAt;
  }
  get rejectReason() {
    return this.data.rejectionReason;
  }
  isPending() {
    return this.data.status === 'PENDING';
  }
  protected decide(status: string) {
    if (!this.isPending()) throw new Error('Request already processed');
    this.data.status = status;
    this.data.processedAt = new Date();
  }
  approve() {
    this.decide('APPROVED');
  }
  reject(reason: string) {
    if (!reason.trim()) throw new Error('Missing reason');
    this.decide('REJECTED');
    this.data.rejectionReason = reason.trim();
  }
  cancel() {
    this.decide('CANCELLED');
  }
}
export class RefundRequest extends Decision {
  constructor(
    data: RequestData,
    readonly orderItemId: string,
    private readonly evaluation?: {
      isEligible: boolean;
      hasCertificate: boolean;
    },
  ) {
    super(data);
  }
  get studentId() {
    return this.data.userId?.toString();
  }
  get reason() {
    return this.data.reason;
  }
  get progressAtRequest() {
    return this.data.progressAtRequest;
  }
  get hasCertificate() {
    return this.evaluation?.hasCertificate ?? this.data.hasCertificate;
  }
  // Eligibility comes from the existing policy with access counts and refund limits.
  checkEligibility() {
    return this.evaluation?.isEligible === true;
  }
  submit() {
    if (!this.checkEligibility()) throw new Error('Refund not eligible');
    super.submit();
  }
}
export class InstructorWithdrawal extends Decision {
  get amount() {
    return this.request.amount;
  }
  get proofImageUrl() {
    return this.request.proofImageUrl;
  }
  get instructorId() {
    return this.request.instructorId?.toString();
  }
  constructor(
    readonly request: RequestData & {
      amount: number;
      bankName?: string;
      bankAccount?: string;
      accountHolder?: string;
      proofImageUrl?: string;
    },
  ) {
    super(request);
  }
  get bankAccountInfo() {
    return [
      this.request.bankName,
      this.request.bankAccount,
      this.request.accountHolder,
    ]
      .filter(Boolean)
      .join(' - ');
  }
  approve(proofImageUrl?: string) {
    super.approve();
    if (proofImageUrl) this.request.proofImageUrl = proofImageUrl;
  }
}
export class InstructorWallet {
  frozenBalance = 0;
  totalWithdrawn = 0;
  constructor(
    readonly totalEarned: number,
    readonly clearedRevenue: number,
    withdrawals: Array<{ amount: number; status: string }>,
    readonly instructorId?: string,
    readonly updatedAt?: Date,
  ) {
    for (const w of withdrawals) {
      if (w.status === 'PENDING') this.frozenBalance += w.amount || 0;
      if (w.status === 'APPROVED') this.totalWithdrawn += w.amount || 0;
    }
  }
  get id() {
    return this.instructorId;
  }
  get availableBalance() {
    return Math.max(
      0,
      this.clearedRevenue - this.totalWithdrawn - this.frozenBalance,
    );
  }
  getAvailableBalance() {
    return this.availableBalance;
  }
  canWithdraw(amount: number) {
    return (
      Number.isFinite(amount) && amount > 0 && amount <= this.availableBalance
    );
  }
  lockBalance(amount: number) {
    if (!this.canWithdraw(amount)) return false;
    this.frozenBalance += amount;
    return true;
  }
  releaseFrozenBalance(amount: number) {
    if (!(amount > 0 && amount <= this.frozenBalance))
      throw new RangeError('Invalid reserved amount');
    this.frozenBalance -= amount;
  }
  completeWithdrawal(amount: number) {
    this.releaseFrozenBalance(amount);
    this.totalWithdrawn += amount;
  }
}
