import mongoose from 'mongoose';
import { User } from '../models/User';
import { ServiceError } from '../utils/ServiceError';

type Compensation = () => PromiseLike<unknown>;
export type Undo = (compensate: Compensation) => void;

// Only local development uses compensating writes. Never retry a failed transaction.
export async function runPayment<T>(
  eligible: boolean,
  run: (session: mongoose.ClientSession, undo: Undo) => Promise<T>,
  pointsUser?: string,
) {
  const db = mongoose.connection;
  if (
    eligible &&
    process.env.NODE_ENV !== 'production' &&
    ['127.0.0.1', 'localhost', '::1'].includes(db.host) &&
    // Local MongoDB is commonly run as a standalone server and cannot start
    // multi-document transactions. The compensating-write path is safe for
    // local development regardless of whether VNPAY points at sandbox or a
    // custom gateway URL. Production always uses real transactions.
    true
  ) {
    const hello = await db.db!.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid' && !hello.isreplicaset) {
      const session = await db.startSession();
      const steps: Compensation[] = [];
      const lockUntil = new Date(Date.now() + 120000);
      let locked = false;
      try {
        if (pointsUser) {
          const result = await User.updateOne(
            {
              _id: pointsUser,
              $or: [
                { pointsLockedUntil: null },
                { pointsLockedUntil: { $lte: new Date() } },
              ],
            },
            { $set: { pointsLockedUntil: lockUntil } },
          );
          locked = result.modifiedCount === 1;
          if (!locked)
            throw new ServiceError(409, {
              success: false,
              message: 'Giao dịch PurrPoint đang xử lý. Vui lòng thử lại sau.',
            });
        }
        return await run(session, (step) => steps.push(step));
      } catch (error) {
        for (const step of steps.reverse()) {
          try {
            await step();
          } catch (failure) {
            console.error('Checkout rollback failed', failure);
          }
        }
        throw error;
      } finally {
        await session.endSession();
        if (locked)
          await User.updateOne(
            { _id: pointsUser, pointsLockedUntil: lockUntil },
            { $unset: { pointsLockedUntil: 1 } },
          ).catch((error) => console.error('Checkout unlock failed', error));
      }
    }
  }
  return db.transaction((session) => run(session, () => {}));
}
