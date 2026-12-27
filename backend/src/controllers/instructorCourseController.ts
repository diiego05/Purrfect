import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as instructorCourseService from '../services/instructorCourseService';
import { ServiceError } from '../utils/ServiceError';
export { computeAutomaticBadge } from '../services/instructorCourseService';

export const getInstructorCourses = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.getInstructorCourses(
      req.user,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] getInstructorCourses error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh sách khóa học giảng viên',
    });
  }
};

/**
 * 2. Lấy chi tiết 1 khóa học để chỉnh sửa
 * GET /api/instructor/courses/:id
 */
export const getInstructorCourseById = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.getInstructorCourseById(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] getInstructorCourseById error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy chi tiết khóa học',
    });
  }
};

/**
 * 3. Tạo mới khóa học (Bản nháp - DRAFT)
 * POST /api/instructor/courses
 * Basic Flow Step 1, 2, 3
 */
export const createCourseDraft = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.createCourseDraft(
      req.user,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] createCourseDraft error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi tạo khóa học mới',
    });
  }
};

/**
 * 4. Cập nhật thông tin khóa học / đề cương bài giảng / học phí
 * PUT /api/instructor/courses/:id
 * Basic Flow Step 2, 3, 4, 6 & Alt Flow 7a (Lưu nháp)
 */
export const updateCourse = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.updateCourse(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorCourseController] updateCourse error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật khóa học',
    });
  }
};

/**
 * 5. Tải lên tệp video hoặc tài liệu bài giảng (
 * POST /api/instructor/courses/:id/upload-lecture
 */
export const uploadLectureMedia = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const id = req.params?.id ? String(req.params.id) : '';

    // File có thể được gửi qua FormData (multer) hoặc JSON metadata
    let file: Express.Multer.File | undefined;
    if (req.file) {
      file = req.file;
    } else if (req.files) {
      if (Array.isArray(req.files)) {
        file = req.files[0];
      } else {
        const filesObj = req.files as {
          [fieldname: string]: Express.Multer.File[];
        };
        file =
          filesObj['file']?.[0] ||
          filesObj['video']?.[0] ||
          filesObj['media']?.[0] ||
          filesObj['document']?.[0];
      }
    }

    const result = await instructorCourseService.uploadLectureMedia(
      id,
      file,
      req.user,
      req.body,
    );
    res.json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] uploadLectureMedia error:',
      error,
    );
    res.status(500).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Lỗi máy chủ khi xử lý tệp bài giảng',
    });
  }
};

/**
 * 6. Gửi yêu cầu phê duyệt khóa học lên Admin
 * POST /api/instructor/courses/:id/submit-approval
 * Basic Flow Step 7, 8;    Exception 8a, 8a1
 */
export const submitCourseForApproval = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.submitCourseForApproval(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] submitCourseForApproval error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi gửi phê duyệt khóa học',
    });
  }
};

/**
 * 7. Xóa hoặc Ngừng kinh doanh khóa học
 * DELETE /api/instructor/courses/:id
 */
export const deleteOrDisableCourse = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.deleteOrDisableCourse(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] deleteOrDisableCourse error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xóa khóa học',
    });
  }
};

/**
 * 8. Chuyển đổi trạng thái Ngừng bán / Mở bán lại khóa học
 * PATCH /api/instructor/courses/:id/toggle-status
 */
export const toggleCourseStatus = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.toggleCourseStatus(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] toggleCourseStatus error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi thay đổi trạng thái khóa học',
    });
  }
};

/**
 * 9. Tải ảnh đại diện khóa học lên Cloudinary
 * POST /api/instructor/courses/upload-thumbnail
 * POST /api/instructor/courses/:id/upload-thumbnail
 */
export const uploadCourseThumbnail = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    let file: Express.Multer.File | undefined;
    if (req.file) {
      file = req.file;
    } else if (req.files) {
      if (Array.isArray(req.files)) {
        file = req.files[0];
      } else {
        const filesObj = req.files as {
          [fieldname: string]: Express.Multer.File[];
        };
        file =
          filesObj['image']?.[0] ||
          filesObj['thumbnail']?.[0] ||
          filesObj['file']?.[0];
      }
    }

    res.json(
      await instructorCourseService.uploadCourseThumbnail(
        file,
        req.params?.id || req.body?.courseId,
      ),
    );
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] uploadCourseThumbnail error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi tải ảnh lên Cloudinary',
    });
  }
};

/**
 * 10. Quản trị viên phê duyệt khóa học (Chuyển sang PUBLISHED)
 * POST /api/instructor/courses/:id/approve
 */
export const approveCourse = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.approveCourse(req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorCourseController] approveCourse error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi phê duyệt khóa học',
    });
  }
};

/**
 * 11. Quản trị viên từ chối phê duyệt khóa học (Chuyển sang REJECTED)
 * POST /api/instructor/courses/:id/reject
 */
export const rejectCourse = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.rejectCourse(
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[InstructorCourseController] rejectCourse error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi từ chối khóa học',
    });
  }
};

/**
 * 12. Cập nhật transcript bài giảng thủ công hoặc từ file phụ đề
 * PUT /api/instructor/courses/:id/lectures/:lectureId/transcript
 */
export const updateLectureTranscript = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.updateLectureTranscript(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] updateLectureTranscript error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi cập nhật transcript bài giảng',
    });
  }
};

/**
 * 11. Quản lý danh sách học viên ghi danh vào các khóa học của Giảng viên
 * GET /api/instructor/courses/students
 */
export const getInstructorStudents = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.getInstructorStudents(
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
    console.error(
      '[InstructorCourseController] getInstructorStudents error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh sách học viên ghi danh',
    });
  }
};

/**
 * Lấy danh sách học viên của 1 khóa học cụ thể
 * GET /api/instructor/courses/:id/students
 */
export const getCourseStudents = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    await instructorCourseService.checkCourseOwnerForStudents(
      req.user,
      String(req.params.id),
    );
    await getInstructorStudents(req, res);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] getCourseStudents error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy danh sách học viên của khóa học',
    });
  }
};

/**
 * 12. Thống kê giảng viên: Thống kê Tổng khóa học đang có và Tổng doanh thu từng tháng
 * GET /api/instructor/courses/statistics
 */
export const getInstructorStatistics = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.getInstructorStatistics(
      req.user,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] getInstructorStatistics error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy thống kê giảng viên',
    });
  }
};

/**
 * 12. Giảng viên chặn hoặc mở chặn quyền học của học viên
 * POST /api/instructor/courses/students/toggle-block
 */
export const toggleBlockStudent = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.toggleBlockStudent(
      req.user,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] toggleBlockStudent error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi thay đổi trạng thái chặn học viên',
    });
  }
};

/**
 * 13. Giảng viên xóa học viên ra khỏi khóa học (Hủy quyền truy cập)
 * POST /api/instructor/courses/students/remove
 * DELETE /api/instructor/courses/students/:enrollmentId
 */
export const removeStudentFromCourse = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.removeStudentFromCourse(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] removeStudentFromCourse error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi xóa học viên ra khỏi khóa học',
    });
  }
};

/**
 * 12. Giảng viên ghi danh thủ công học viên mới vào khóa học
 * POST /api/instructor/courses/students/enroll-manual
 */
export const enrollManualStudent = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await instructorCourseService.enrollManualStudent(
      req.user,
      req.body,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error(
      '[InstructorCourseController] enrollManualStudent error:',
      error,
    );
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi ghi danh học viên thủ công',
    });
  }
};
