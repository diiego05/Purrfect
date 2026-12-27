import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import * as instructorNotificationService from '../services/instructorNotificationService';
import { ServiceError } from '../utils/ServiceError';
export const sendCourseAnnouncement = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorNotificationService.sendCourseAnnouncement(
      req.user,
      req.body,
    );
    res.status(result.recipientCount ? 201 : 200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorNotificationController] send announcement error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Không thể gửi thông báo lúc này. Vui lòng thử lại.',
    });
  }
};
