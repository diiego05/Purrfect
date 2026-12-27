import {
  directCheckout,
  pointWallet,
  createPaymentUrl,
  vnpayReturn,
  vnpayIpn,
} from '../src/services/paymentService';
import { createWithdrawalRequest } from '../src/services/withdrawalService';
import { allocate, checkoutCart } from '../src/services/cartCheckoutService';
import { expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { cartCheckout, cartCallback } from '../src/controllers/cartCheckout';
import { processAdminRefund } from '../src/controllers/refundController';
import CartPayment from '../src/models/CartPayment';
import Order from '../src/models/Order';
import { CartItem } from '../src/models/Cart';
import { Course } from '../src/models/Course';
import { User } from '../src/models/User';
import { UserInteraction } from '../src/models/UserInteraction';
import RefundRequest from '../src/models/RefundRequest';
import Coupon from '../src/models/Coupon';
import { createHmac } from 'node:crypto';
import { sortObject, buildQueryString } from '../src/utils/vnpay';

it('preserves whole points and discounts including zero-price lines', () => {
  expect(allocate(5, [0, 1500, 3000])).toEqual([0, 2, 3]);
  expect(allocate(1, [1, 1])).toEqual([1, 0]);
  expect(allocate(0, [0, 0])).toEqual([0, 0]);
});

function response() {
  return {
    body: {} as any,
    status() {
      return this;
    },
    json(body: any) {
      this.body = body;
    },
  };
}

it.skipIf(!process.env.TEST_MONGOD).each(['standalone', 'replica'])(
  'settles Sandbox orders once on %s and checks cart refunds on replica sets',
  async (mode) => {
    const probe = createServer();
    probe.listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const dir = await mkdtemp(join(tmpdir(), 'purr-cart-'));
    const proc = spawn(
      process.env.TEST_MONGOD!,
      [
        '--dbpath',
        dir,
        '--bind_ip',
        '127.0.0.1',
        '--port',
        String(port),
        ...(mode === 'replica' ? ['--replSet', 'cartTest'] : []),
        '--logpath',
        join(dir, 'mongo.log'),
      ],
      { windowsHide: true, stdio: 'ignore' },
    );
    const closed = once(proc, 'exit');
    const host = '127.0.0.1:' + port;
    const oldSecret = process.env.VNPAY_HASH_SECRET;
    try {
      await mongoose.connect(
        'mongodb://' + host + '/cart_test?directConnection=true',
      );
      if (mode === 'replica') {
        await mongoose.connection.db!.admin().command({
          replSetInitiate: { _id: 'cartTest', members: [{ _id: 0, host }] },
        });
        await mongoose.disconnect();
        await mongoose.connect(
          'mongodb://' + host + '/cart_test?replicaSet=cartTest',
        );
      }
      await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
      const id = () => new mongoose.Types.ObjectId();
      const instructors = [id(), id()];
      const courses = [10500, 2500, 4000].map((price, i) => ({
        _id: id(),
        price,
        slug: 'course-' + i,
        status: 'PUBLISHED',
        instructorId: instructors[i === 2 ? 1 : 0],
      }));
      await Course.collection.insertMany(courses);
      await Coupon.collection.insertOne({
        code: 'FIRST',
        courseId: courses[0]._id,
        isActive: true,
        validFrom: new Date(0),
        validTo: new Date(Date.now() + 86400000),
        usedCount: 0,
        totalUsageLimit: 5,
        minOrderAmount: 0,
        discountType: 'FIXED_AMOUNT',
        discountValue: 500,
      });
      if (mode === 'standalone') {
        process.env.VNPAY_HASH_SECRET = 'local-test';
        const userId = String(id());
        const courseId = String(courses[0]._id);
        const purchase = () =>
          createPaymentUrl(
            userId,
            { courseId, couponCode: 'FIRST' },
            '127.0.0.1',
          );
        const callback = (
          ref: string,
          response: string,
          amount = '1000000',
        ) => {
          const fields = {
            vnp_TxnRef: ref,
            vnp_Amount: amount,
            vnp_ResponseCode: response,
          };
          return {
            ...fields,
            vnp_SecureHash: createHmac('sha512', 'local-test')
              .update(buildQueryString(sortObject(fields)))
              .digest('hex'),
          };
        };
        await Course.updateOne(
          { _id: courses[0]._id },
          { $set: { price: 10499 } },
        );
        await expect(purchase()).rejects.toMatchObject({
          status: 400,
          details: { message: expect.stringContaining('10.000') },
        });
        expect(await Order.countDocuments()).toBe(0);
        expect((await Coupon.findOne().orFail()).usedCount).toBe(0);
        await Course.updateOne(
          { _id: courses[0]._id },
          { $set: { price: 10500 } },
        );
        const first = await purchase();
        expect(first.paymentUrl).toMatch(/^https:\/\/sandbox\.vnpayment\.vn\//);
        const failed = callback(first.orderCode!, '24');
        await Promise.all([vnpayReturn(failed), vnpayIpn(failed)]);
        expect((await Coupon.findOne().orFail()).usedCount).toBe(0);
        const second = await purchase();
        expect(
          (await vnpayIpn(callback(second.orderCode!, '00', '1'))).RspCode,
        ).toBe('04');
        expect(await UserInteraction.countDocuments()).toBe(0);
        const paid = callback(second.orderCode!, '00');
        await Promise.all([vnpayReturn(paid), vnpayIpn(paid)]);
        expect(await Order.countDocuments({ status: 'PAID' })).toBe(1);
        expect(
          await UserInteraction.countDocuments({ actionType: 'ENROLL' }),
        ).toBe(1);
        expect((await Coupon.findOne().orFail()).usedCount).toBe(1);
        const buyer = id();
        await User.collection.insertOne({
          _id: buyer,
          email: 'points@test.invalid',
          purrPoints: 0,
        });
        const pay = () =>
          directCheckout(String(buyer), {
            courseId,
            paymentMethod: 'PURR_POINTS',
            couponCode: 'FIRST',
          });
        await expect(pay()).rejects.toMatchObject({ status: 400 });
        expect((await Coupon.findOne().orFail()).usedCount).toBe(1);
        await User.updateOne({ _id: buyer }, { $set: { purrPoints: 16 } });
        await Promise.allSettled([pay(), pay()]);
        expect(await Order.countDocuments({ userId: buyer })).toBe(1);
        expect((await User.findById(buyer).orFail()).purrPoints).toBe(6);
        const courseIds = courses.slice(1).map((c) => String(c._id));
        await CartItem.insertMany(
          courseIds.map((courseId) => ({ courseId, userId: buyer })),
        );
        const payCart = () =>
          checkoutCart(
            String(buyer),
            { courseIds, paymentMethod: 'PURR_POINTS', expectedAmount: 6500 },
            false,
            '127.0.0.1',
          );
        await expect(
          checkoutCart(
            String(buyer),
            { courseIds, paymentMethod: 'VNPAY', expectedAmount: 6500 },
            false,
            '127.0.0.1',
          ),
        ).rejects.toThrow('10.000');
        await expect(payCart()).rejects.toThrow('Không đủ PurrPoint');
        expect(
          await CartItem.countDocuments({
            userId: buyer,
            reservationCode: null,
          }),
        ).toBe(2);
        await User.updateOne({ _id: buyer }, { $inc: { purrPoints: 1 } });
        const save = vi
          .spyOn(CartPayment.prototype, 'save')
          .mockRejectedValueOnce(new Error('simulated write failure'));
        try {
          await expect(payCart()).rejects.toThrow('simulated write failure');
        } finally {
          save.mockRestore();
        }
        expect(await pointWallet(String(buyer))).toEqual({
          balance: 7,
          rate: 1000,
        });
        expect(await CartItem.countDocuments({ userId: buyer })).toBe(2);
        expect(await Order.countDocuments({ userId: buyer })).toBe(1);
        expect(await UserInteraction.countDocuments({ userId: buyer })).toBe(1);
        await expect(payCart()).resolves.toMatchObject({
          success: true,
          balance: 0,
        });
        expect(await Order.countDocuments({ userId: buyer })).toBe(3);
        return;
      }
      for (const method of ['PURR_POINTS', 'VNPAY']) {
        const userId = id();
        await User.collection.insertOne({
          _id: userId,
          email: method + '@test.invalid',
          purrPoints: 19,
        });
        await CartItem.insertMany(
          courses.map((c) => ({ userId, courseId: c._id })),
        );
        const res = response();
        await cartCheckout(
          {
            user: { id: userId.toString() },
            path: '/cart/checkout',
            socket: {},
            body: {
              courseIds: courses.map((c) => c._id.toString()),
              expectedAmount: 16500,
              paymentMethod: method,
              couponCode: 'FIRST',
            },
          } as any,
          res as any,
        );
        expect(res.body.success).toBe(true);
        const payment = await CartPayment.findOne({ userId }).orFail();
        expect(payment.sellerOrders.map((s) => s.amount)).toEqual([
          12500, 4000,
        ]);
        if (method === 'VNPAY') {
          expect(await Order.countDocuments({ userId })).toBe(0);
          expect(
            new URL(res.body.paymentUrl).searchParams.get('vnp_Amount'),
          ).toBe('1650000');
          process.env.VNPAY_HASH_SECRET = 'local-test';
          const params = {
            vnp_TxnRef: payment.orderCode,
            vnp_ResponseCode: '00',
            vnp_Amount: '1650000',
          };
          const signature = createHmac('sha512', 'local-test')
            .update(buildQueryString(sortObject(params)))
            .digest('hex');
          for (const ipn of [true, false])
            await cartCallback(
              { ...params, vnp_SecureHash: signature },
              res as any,
              ipn,
            );
          expect(res.body.success).toBe(true);
        }
        const orders = await Order.find({ userId }).sort({ courseId: 1 });
        expect(orders.map((o) => o.amount)).toEqual([10000, 2500, 4000]);
        expect(
          await UserInteraction.countDocuments({
            userId,
            actionType: 'ENROLL',
          }),
        ).toBe(3);
        expect(await CartItem.countDocuments({ userId })).toBe(0);
        if (method === 'PURR_POINTS')
          expect(orders.map((o) => o.refundPoints)).toEqual([10, 3, 4]);
        const line = orders[1];
        line.status = 'REFUND_PENDING';
        await line.save();
        const refund = await RefundRequest.create({
          orderId: line._id,
          userId,
          courseId: line.courseId,
          amount: line.amount,
          reason: 'test refund',
          status: 'PENDING',
        });
        const req = {
          user: { _id: id() },
          params: { id: refund.id },
          body: { action: 'APPROVE' },
        };
        await Promise.all([
          processAdminRefund(req as any, response() as any),
          processAdminRefund(req as any, response() as any),
        ]);
        expect((await User.findById(userId))?.purrPoints).toBe(
          method === 'PURR_POINTS' ? 5 : 21,
        );
        expect(await Order.countDocuments({ userId, status: 'PAID' })).toBe(2);
        expect(
          await UserInteraction.countDocuments({
            userId,
            actionType: 'ENROLL',
          }),
        ).toBe(2);
      }
      const buyer = id();
      await User.collection.insertOne({
        _id: buyer,
        email: 'buyer@example.test',
        purrPoints: 4,
      });
      const purchases = await Promise.allSettled(
        courses.slice(0, 2).map((c) =>
          directCheckout(String(buyer), {
            courseId: String(c._id),
            paymentMethod: 'PURR_POINTS',
          }),
        ),
      );
      expect(purchases.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const paid = await Order.findOne({ userId: buyer }).orFail();
      expect((await User.findById(buyer))?.purrPoints).toBe(
        4 - paid.refundPoints!,
      );
      await Coupon.updateOne(
        { code: 'FIRST' },
        { $set: { totalUsageLimit: 3 } },
      );
      const attempts = await Promise.allSettled(
        [id(), id()].map((uid) =>
          createPaymentUrl(
            String(uid),
            { courseId: String(courses[0]._id), couponCode: 'FIRST' },
            '127.0.0.1',
          ),
        ),
      );
      expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const pending = await Order.findOne({ status: 'PENDING' }).orFail();
      const fields = {
        vnp_TxnRef: pending.orderCode,
        vnp_Amount: String(pending.amount * 100),
        vnp_ResponseCode: '00',
      };
      const signed = {
        ...fields,
        vnp_SecureHash: createHmac('sha512', 'local-test')
          .update(buildQueryString(sortObject(fields)))
          .digest('hex'),
      };
      await Promise.all([vnpayReturn(signed), vnpayIpn(signed)]);
      expect(
        await UserInteraction.countDocuments({
          userId: pending.userId,
          actionType: 'ENROLL',
        }),
      ).toBe(1);
      expect((await Coupon.findOne({ code: 'FIRST' }))?.usedCount).toBe(3);
      await User.collection.insertOne({
        _id: instructors[0],
        email: 'teacher@example.test',
      });
      await Order.collection.insertOne({
        userId: id(),
        courseId: courses[0]._id,
        amount: 400000,
        status: 'PAID',
        orderCode: 'PAST',
        createdAt: new Date(0),
      });
      const withdrawals = await Promise.allSettled(
        [1, 2].map(() =>
          createWithdrawalRequest(instructors[0], {
            amount: 250000,
            bankName: 'test',
            bankAccount: '123',
            accountHolder: 'QA',
          }),
        ),
      );
      expect(withdrawals.filter((r) => r.status === 'fulfilled')).toHaveLength(
        1,
      );
    } finally {
      if (oldSecret === undefined) delete process.env.VNPAY_HASH_SECRET;
      else process.env.VNPAY_HASH_SECRET = oldSecret;
      await mongoose.disconnect();
      proc.kill();
      await closed;
      await rm(dir, { recursive: true, force: true });
    }
  },
  90000,
);
