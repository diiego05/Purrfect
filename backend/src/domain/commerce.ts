import { calculateDiscount } from '../utils/discount';
import type { ICoupon } from '../models/Coupon';
type CouponData = Parameters<typeof calculateDiscount>[1] &
  Partial<
    Pick<
      ICoupon,
      | 'code'
      | 'isActive'
      | 'minOrderAmount'
      | 'totalUsageLimit'
      | 'usedCount'
      | 'validFrom'
      | 'validTo'
    >
  > & { _id?: unknown };
export class Coupon {
  constructor(readonly data: CouponData) {}
  get id() {
    return this.data._id?.toString();
  }
  get code() {
    return this.data.code;
  }
  get discountType() {
    return this.data.discountType;
  }
  get discountValue() {
    return this.data.discountValue;
  }
  get isActive() {
    return this.data.isActive;
  }
  get maxDiscountAmount() {
    return this.data.maxDiscountAmount;
  }
  get minOrderAmount() {
    return this.data.minOrderAmount;
  }
  get totalUsageLimit() {
    return this.data.totalUsageLimit;
  }
  get usedCount() {
    return this.data.usedCount;
  }
  get validFrom() {
    return this.data.validFrom;
  }
  get validTo() {
    return this.data.validTo;
  }

  calculateDiscount(amount: number) {
    return calculateDiscount(amount, this.data);
  }
  isApplicable(
    amount: number,
    now: Date,
    hasCapacity = (this.usedCount ?? 0) < (this.totalUsageLimit ?? Infinity),
  ) {
    return (
      !!this.isActive &&
      hasCapacity &&
      !!this.validFrom &&
      !!this.validTo &&
      now >= this.validFrom &&
      now <= this.validTo &&
      amount >= (this.minOrderAmount ?? 0) &&
      this.calculateDiscount(amount) !== null
    );
  }
  deactivate() {
    this.data.isActive = false;
  }
  // Database reservations use the conditional $inc, never a read-modify-save.
  static usageIncrement() {
    return { $inc: { usedCount: 1 } };
  }
  markUsed() {
    if ((this.usedCount ?? 0) >= (this.totalUsageLimit ?? Infinity))
      throw new RangeError('Coupon exhausted');
    this.data.usedCount = (this.usedCount ?? 0) + 1;
  }
}
export class Payment {
  constructor(
    readonly id: string,
    readonly provider: string,
    readonly amount: number,
    public ipnStatus: string,
    public transactionCode?: string,
    public paidAt?: Date,
  ) {}
  isSuccessful() {
    return this.ipnStatus === 'PAID';
  }
  markPaid(code: string, paidAt: Date) {
    this.transactionCode = code;
    this.paidAt = paidAt;
    this.ipnStatus = 'PAID';
  }
  markFailed() {
    this.ipnStatus = 'FAILED';
  }
}
export class OrderItem {
  constructor(
    readonly id: string,
    readonly courseId: string,
    readonly priceAtPurchase: number,
    readonly purchasedAt: Date,
    public revenueStatus = 'PENDING',
    public revenueRecognizedAt?: Date,
    readonly platformFeeRate = 0,
  ) {}
  get platformFee() {
    return Math.round((this.priceAtPurchase * this.platformFeeRate) / 100);
  }
  calculateInstructorEarnings() {
    return Math.max(0, this.priceAtPurchase - this.platformFee);
  }
  get instructorEarnings() {
    return this.calculateInstructorEarnings();
  }
  markRefunded() {
    this.revenueStatus = 'REFUNDED';
  }
  recognizeRevenue() {
    if (this.revenueStatus === 'PENDING') {
      this.revenueStatus = 'RECOGNIZED';
      this.revenueRecognizedAt = new Date();
    }
  }
}
// One checkout spans multiple course-level records, which remain independently refundable.
export class Order {
  readonly items: OrderItem[] = [];
  readonly payments: Payment[] = [];
  constructor(
    readonly id: string,
    readonly createdAt: Date,
    public paymentStatus: string,
    public couponCode?: string,
    readonly studentId?: string,
  ) {}
  coupon?: Coupon;
  private discountAmount = 0;
  get appliedDiscount() {
    return this.discountAmount;
  }
  // Only apply to original prices. Settled orders already contain net prices.
  applyCoupon(
    coupon: Coupon,
    now = new Date(),
    eligibleAmount = this.subtotal(),
    hasCapacity?: boolean,
  ) {
    if (
      this.paymentStatus !== 'PENDING' ||
      this.couponCode ||
      !coupon.code ||
      eligibleAmount <= 0 ||
      eligibleAmount > this.subtotal() ||
      !coupon.isApplicable(eligibleAmount, now, hasCapacity)
    )
      return false;
    const amount = coupon.calculateDiscount(eligibleAmount);
    if (amount === null) return false;
    this.coupon = coupon;
    this.couponCode = coupon.code;
    this.discountAmount = amount;
    return true;
  }
  addItem(courseId: string, priceAtPurchase: number) {
    if (!Number.isSafeInteger(priceAtPurchase) || priceAtPurchase < 0)
      throw new RangeError('Invalid line amount');
    const item = new OrderItem(
      this.id + '-' + courseId,
      courseId,
      priceAtPurchase,
      this.createdAt,
    );
    this.items.push(item);
    return item;
  }
  private subtotal() {
    return this.items.reduce((sum, line) => sum + line.priceAtPurchase, 0);
  }
  calculateTotal() {
    return this.subtotal() - this.discountAmount;
  }
  get totalAmount() {
    return this.calculateTotal();
  }
  markPaid(payment: Payment) {
    if (
      this.paymentStatus !== 'PENDING' ||
      !this.items.length ||
      !payment.isSuccessful() ||
      payment.amount !== this.totalAmount
    )
      throw new Error('Invalid payment for order');
    this.payments.push(payment);
    this.paymentStatus = 'PAID';
  }
  markFailed(payment?: Payment) {
    if (this.paymentStatus !== 'PENDING')
      throw new Error('Order already processed');
    if (payment) {
      payment.markFailed();
      this.payments.push(payment);
    }
    this.paymentStatus = 'FAILED';
    return this;
  }
  cancel() {
    this.paymentStatus = 'CANCELLED';
  }
}
