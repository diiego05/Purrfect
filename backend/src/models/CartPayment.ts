import { Schema, model } from 'mongoose';

const line = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, required: true },
    originalAmount: { type: Number, required: true },
    discountAmount: { type: Number, required: true },
    amount: { type: Number, required: true },
    refundPoints: { type: Number, required: true },
  },
  { _id: false },
);

const sellerOrder = new Schema({
  instructorId: Schema.Types.ObjectId,
  amount: { type: Number, required: true },
  lines: [line],
});

export default model(
  'CartPayment',
  new Schema(
    {
      orderCode: { type: String, required: true, unique: true },
      userId: { type: Schema.Types.ObjectId, required: true },
      amount: { type: Number, required: true },
      paymentMethod: { type: String, required: true },
      transactionCode: String,
      paidAt: Date,
      couponCode: String,
      couponReserved: Boolean,
      status: { type: String, required: true },
      sellerOrders: [sellerOrder],
    },
    { timestamps: true },
  ),
);
