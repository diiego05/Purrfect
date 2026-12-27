import { Request, Response } from 'express';

import { Readable } from 'stream';

import cloudinary from '../config/cloudinary';

import { AuthRequest } from '../middlewares/auth';

import * as courseService from '../services/courseService';
import { ServiceError } from '../utils/ServiceError';
export {
  initialCategories,
  initialCourses,
  seedCoursesIfEmpty,
} from '../services/courseService';

export { invalidateHomeCourseListsCache } from '../services/courseService';

export const getHomeCourses = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getHomeCourses(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CourseController] getHomeCourses error:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải danh sách khóa học trang chủ',
    });
  }
};

export const recordCourseInteraction = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.recordCourseInteraction(
      req.user,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CourseController] recordCourseInteraction error:', error);
    res.status(500).json({ success: false, message: 'Lỗi ghi nhận tương tác' });
  }
};

/**
 * Lấy tất cả khóa học có hỗ trợ phân trang & lọc
 */
export const getCourses = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getCourses(req.query);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CourseController] Lỗi khi lấy danh sách khóa học:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể lấy danh sách khóa học',
    });
  }
};

/**
 * Lấy chi tiết khóa học theo slug
 */
export const getCourseBySlug = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getCourseBySlug(
      req.user,
      req.params,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CourseController] getCourseBySlug error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ',
    });
  }
};

/**
 * GET /api/courses/instructor/:instructorId
 * Lấy thông tin công khai và toàn bộ danh sách khóa học của giảng viên
 */
export const getPublicInstructorCourses = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getPublicInstructorCourses(req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi khi lấy thông tin giảng viên và khóa học:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi server khi lấy thông tin giảng viên.',
    });
  }
};

/**
 * Lấy danh sách tất cả danh mục (categories) kèm số lượng khóa học
 */
export const getCategories = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getCategories();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CourseController] Lỗi khi lấy danh mục:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh mục',
    });
  }
};

/**
 * Endpoint chủ động buộc khởi tạo lại dữ liệu mẫu
 */
export const resetAndSeedCourses = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.resetAndSeedCourses();
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    res.status(500).json({
      success: false,
      message: 'Lỗi khi reset seed courses',
      error: error instanceof Error ? error.message : error,
    });
  }
};

/**
 * Stream tài liệu bài giảng (PDF / Word / Doc) trực tiếp từ server
 * Giúp vượt qua hạn chế chặn phân phối PDF (ACL Deny) của Cloudinary
 */
export const streamLectureDocument = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    const download = String(req.query.download || '') === 'true';
    const customFileName = String(req.query.filename || 'tai-lieu.pdf').trim();

    if (!rawUrl) {
      res
        .status(400)
        .json({ success: false, message: 'Thiếu tham số url tài liệu' });
      return;
    }

    const disposition = download ? 'attachment' : 'inline';

    // 1. Nếu là Cloudinary URL
    if (rawUrl.includes('cloudinary.com')) {
      // Tìm public_id: từ sau /upload/(v.../)? đến trước .pdf hoặc đuôi mở rộng
      const match = rawUrl.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[^/.]+)?$/);
      const publicIdWithFormat = match ? match[1] : '';
      const cleanPublicId = publicIdWithFormat.replace(/\.[^/.]+$/, '');

      if (cleanPublicId) {
        // Tạo private download URL từ Cloudinary SDK với chữ ký API (vượt qua ACL restriction)
        const privateDownloadUrl = cloudinary.utils.private_download_url(
          cleanPublicId,
          'pdf',
          {
            resource_type: 'image',
            type: 'upload',
          },
        );

        try {
          const cloudRes = await fetch(privateDownloadUrl);
          if (cloudRes.ok && cloudRes.body) {
            const contentType =
              cloudRes.headers.get('content-type') || 'application/pdf';
            const contentLength = cloudRes.headers.get('content-length');

            res.setHeader('Content-Type', contentType);
            res.setHeader(
              'Content-Disposition',
              `${disposition}; filename="${encodeURIComponent(customFileName)}"`,
            );
            if (contentLength) {
              res.setHeader('Content-Length', contentLength);
            }
            res.setHeader('Cache-Control', 'public, max-age=86400');

            // @ts-expect-error Readable.fromWeb supports web stream
            const readable = Readable.fromWeb(cloudRes.body);
            readable.pipe(res);
            return;
          }
        } catch (fetchErr) {
          console.warn(
            '[CourseController] Cloudinary private fetch warning:',
            fetchErr,
          );
        }
      }
    }

    // 2. Nếu là URL HTTP thông thường
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      try {
        const extRes = await fetch(rawUrl);
        if (extRes.ok && extRes.body) {
          const contentType =
            extRes.headers.get('content-type') || 'application/pdf';
          const contentLength = extRes.headers.get('content-length');

          res.setHeader('Content-Type', contentType);
          res.setHeader(
            'Content-Disposition',
            `${disposition}; filename="${encodeURIComponent(customFileName)}"`,
          );
          if (contentLength) {
            res.setHeader('Content-Length', contentLength);
          }
          // @ts-expect-error Readable.fromWeb supports web stream
          const readable = Readable.fromWeb(extRes.body);
          readable.pipe(res);
          return;
        }
      } catch (extErr) {
        console.warn('[CourseController] External fetch warning:', extErr);
      }
    }

    // Fallback: chuyển hướng
    res.redirect(rawUrl);
  } catch (error) {
    console.error('[CourseController] streamLectureDocument error:', error);
    res.status(500).json({
      success: false,
      message: 'Không thể tải tài liệu bài giảng',
      error: error instanceof Error ? error.message : error,
    });
  }
};

/**
 * GET /api/courses/my-courses
 * Lấy danh sách khóa học mà người dùng đã mua hoặc đăng ký học
 */
export const getMyEnrolledCourses = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await courseService.getMyEnrolledCourses(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi lấy danh sách khóa học của tôi:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi server khi tải khóa học.' });
  }
};
