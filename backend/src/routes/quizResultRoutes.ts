import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthRequest } from '../middlewares/auth';
import {
  gradeQuiz,
  gradingQueue,
  history,
  startQuiz,
  submitQuiz,
} from '../services/quizResultService';
import { ServiceError } from '../utils/ServiceError';
import type { IUser } from '../models/User';

const router = Router();
router.use(authenticateToken);
function action(
  run: (actor: IUser, req: AuthRequest) => Promise<unknown>,
): RequestHandler {
  return async (req: AuthRequest, res) => {
    try {
      const data = await run(req.user!, req);
      res.set('Cache-Control', 'private, no-store').json({ data });
    } catch (error) {
      if (error instanceof ServiceError) {
        res.status(error.status).json(error.details);
        return;
      }
      if ((error as { code?: number }).code === 11000) {
        res
          .status(409)
          .json({ message: 'Lượt làm bài đã thay đổi. Vui lòng tải lại.' });
        return;
      }
      console.error('[Quiz]', error);
      res
        .status(500)
        .json({ message: 'Không thể xử lý bài làm. Vui lòng thử lại.' });
    }
  };
}
router.get(
  '/grading',
  action((actor, r) =>
    gradingQueue(
      actor,
      String(r.query.status),
      Number(r.query.page || 1),
      r.query.courseId === undefined ? undefined : String(r.query.courseId),
      r.query.studentId === undefined ? undefined : String(r.query.studentId),
    ),
  ),
);
router.post(
  '/:id/grade',
  action((actor, r) => gradeQuiz(actor, String(r.params.id), r.body?.grades)),
);
router.post(
  '/:id/submit',
  action((actor, r) => submitQuiz(actor, String(r.params.id), r.body?.answers)),
);
router.post(
  '/:course/:quiz/start',
  action((actor, r) =>
    startQuiz(actor, String(r.params.course), String(r.params.quiz)),
  ),
);
router.get(
  '/:course/:quiz',
  action((actor, r) =>
    history(actor, String(r.params.course), String(r.params.quiz)),
  ),
);
export default router;
