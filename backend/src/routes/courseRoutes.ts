import { Router } from 'express';
import {
  getHomeCourses,
  getCourses,
  getCategories,
  getCourseBySlug,
  resetAndSeedCourses,
  recordCourseInteraction,
  streamLectureDocument,
  getMyEnrolledCourses,
  getPublicInstructorCourses,
} from '../controllers/courseController';
import { getOnboardingData } from '../controllers/onboardingController';
import {
  authenticateToken,
  optionalAuthenticateToken,
  requireAdmin,
} from '../middlewares/auth';

const router = Router();

// Lấy danh sách dữ liệu Onboarding (Categories & Skills)
router.get('/onboarding-data', getOnboardingData);

// Lấy danh sách categories của nền tảng
router.get('/categories', getCategories);

// Lấy các danh mục khóa học cho trang chủ (Dành riêng cho bạn có AI gợi ý, Bán chạy nhất, Mới ra mắt)
router.get('/home', optionalAuthenticateToken, getHomeCourses);

// Ghi nhận tương tác học viên (tìm kiếm, xem khóa học, thêm giỏ hàng) phục vụ AI
router.post(
  '/interactions',
  optionalAuthenticateToken,
  recordCourseInteraction,
);

// Lấy danh sách khóa học có bộ lọc
router.get('/', getCourses);

// Seed lại dữ liệu nếu cần (Yêu cầu quyền Admin)
router.post('/seed', authenticateToken, requireAdmin, resetAndSeedCourses);

// Stream tài liệu bài giảng (vượt qua giới hạn ACL Deny PDF của Cloudinary)
router.get('/lectures/document-stream', streamLectureDocument);

// Lấy danh sách khóa học của học viên hiện tại (Khóa học của tôi)
router.get('/my-courses', authenticateToken, getMyEnrolledCourses);

// Lấy thông tin công khai & tất cả khóa học của giảng viên
router.get('/instructor/:instructorId', getPublicInstructorCourses);

// Lấy chi tiết khóa học theo slug
router.get('/:slug', optionalAuthenticateToken, getCourseBySlug);

export default router;
