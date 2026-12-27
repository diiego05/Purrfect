import { lazy, Suspense } from 'react';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartWishlistProvider } from './context/CartWishlistContext';
import { ChatbotProvider, useChatbot } from './context/ChatbotContext';
import { ChatProvider } from './context/ChatContext';
import { ToastProvider } from './context/ToastContext';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { HomeCourses } from './components/Courses/HomeCourses';
const CourseDetail = lazy(() =>
  import('./components/Courses/CourseDetail').then((module) => ({
    default: module.CourseDetail,
  })),
);
import { Footer } from './components/Footer';
const InfoPage = lazy(() =>
  import('./components/InfoPage').then((module) => ({
    default: module.InfoPage,
  })),
);
import { isInfoPath } from './components/infoContent';
const AuthCard = lazy(() =>
  import('./components/Auth/AuthCard').then((module) => ({
    default: module.AuthCard,
  })),
);
const OnboardingFlow = lazy(() =>
  import('./components/Onboarding/OnboardingFlow').then((module) => ({
    default: module.OnboardingFlow,
  })),
);
const CourseDetailPage = lazy(() =>
  import('./components/CourseDetail/CourseDetailPage').then((module) => ({
    default: module.CourseDetailPage,
  })),
);
const CourseLearningPage = lazy(() =>
  import('./components/Learning/CourseLearningPage').then((module) => ({
    default: module.CourseLearningPage,
  })),
);
const CategoryPage = lazy(() =>
  import('./components/Category/CategoryPage').then((module) => ({
    default: module.CategoryPage,
  })),
);
const SearchPage = lazy(() =>
  import('./components/Search/SearchPage').then((module) => ({
    default: module.SearchPage,
  })),
);
const CartPage = lazy(() =>
  import('./components/Cart/CartPage').then((module) => ({
    default: module.CartPage,
  })),
);
const WishlistPage = lazy(() =>
  import('./components/Wishlist/WishlistPage').then((module) => ({
    default: module.WishlistPage,
  })),
);
const CheckoutPage = lazy(() =>
  import('./components/Payment/CheckoutPage').then((module) => ({
    default: module.CheckoutPage,
  })),
);
const VNPayReturnPage = lazy(() =>
  import('./components/Payment/VNPayReturnPage').then((module) => ({
    default: module.VNPayReturnPage,
  })),
);
const PurchaseHistoryPage = lazy(() =>
  import('./components/Payment/PurchaseHistoryPage').then((module) => ({
    default: module.PurchaseHistoryPage,
  })),
);
const MyCoursesPage = lazy(() =>
  import('./components/Courses/MyCoursesPage').then((module) => ({
    default: module.MyCoursesPage,
  })),
);
const NotFound = lazy(() =>
  import('./components/NotFound/NotFound').then((module) => ({
    default: module.NotFound,
  })),
);
const AdminLayout = lazy(() =>
  import('./components/Admin/AdminLayout').then((module) => ({
    default: module.AdminLayout,
  })),
);
const CategoryManagement = lazy(() =>
  import('./components/Admin/CategoryManagement/CategoryManagement').then(
    (module) => ({ default: module.CategoryManagement }),
  ),
);
const SystemConfigManagement = lazy(
  () => import('./components/Admin/SystemConfig/SystemConfigManagement'),
);
const CouponManagement = lazy(
  () => import('./components/Admin/CouponManagement/CouponManagement'),
);
const UserManagement = lazy(() =>
  import('./components/Admin/UserManagement/UserManagement').then((module) => ({
    default: module.UserManagement,
  })),
);
const CourseApprovalManagement = lazy(() =>
  import('./components/Admin/CourseApproval/CourseApprovalManagement').then(
    (module) => ({ default: module.CourseApprovalManagement }),
  ),
);
const AdminStatisticsPage = lazy(() =>
  import('./components/Admin/Statistics/AdminStatisticsPage').then(
    (module) => ({ default: module.AdminStatisticsPage }),
  ),
);

const AdminRefundManagement = lazy(() =>
  import('./components/Admin/RefundManagement/AdminRefundManagement').then(
    (module) => ({ default: module.AdminRefundManagement }),
  ),
);

const AdminModerationPage = lazy(() =>
  import('./components/Admin/Moderation/AdminModerationPage').then(
    (module) => ({ default: module.AdminModerationPage }),
  ),
);
const InstructorApplicationManagement = lazy(() =>
  import('./components/Admin/InstructorApplications/InstructorApplicationManagement').then(
    (module) => ({ default: module.InstructorApplicationManagement }),
  ),
);
const InstructorApplyPage = lazy(() =>
  import('./components/Instructor/InstructorApplyPage').then((module) => ({
    default: module.InstructorApplyPage,
  })),
);
const PublicInstructorCoursesPage = lazy(() =>
  import('./components/Instructor/PublicInstructorCoursesPage').then(
    (module) => ({ default: module.PublicInstructorCoursesPage }),
  ),
);

const ProfilePage = lazy(() =>
  import('./components/Profile/ProfilePage').then((module) => ({
    default: module.ProfilePage,
  })),
);
const MyCertificatesPage = lazy(() =>
  import('./components/Certificates/MyCertificatesPage').then((module) => ({
    default: module.MyCertificatesPage,
  })),
);
const CertificateVerifyPage = lazy(() =>
  import('./components/Certificates/CertificateVerifyPage').then((module) => ({
    default: module.CertificateVerifyPage,
  })),
);
const PlaylistsPage = lazy(() =>
  import('./components/Playlist/PlaylistsPage').then((module) => ({
    default: module.PlaylistsPage,
  })),
);
const PlaylistDetailPage = lazy(() =>
  import('./components/Playlist/PlaylistDetailPage').then((module) => ({
    default: module.PlaylistDetailPage,
  })),
);
const InstructorLayout = lazy(() =>
  import('./components/Instructor/InstructorLayout').then((module) => ({
    default: module.InstructorLayout,
  })),
);
const InstructorCoursesPage = lazy(() =>
  import('./components/Instructor/InstructorCoursesPage').then((module) => ({
    default: module.InstructorCoursesPage,
  })),
);
const InstructorCourseCouponsPage = lazy(() =>
  import('./components/Instructor/InstructorCourseCouponsPage').then(
    (module) => ({ default: module.InstructorCourseCouponsPage }),
  ),
);

const EssayGrading = lazy(() => import('./components/Instructor/EssayGrading'));
const InstructorReviewsPage = lazy(() =>
  import('./components/Instructor/InstructorReviewsPage').then((module) => ({
    default: module.InstructorReviewsPage,
  })),
);

const InstructorStudentsPage = lazy(() =>
  import('./components/Instructor/InstructorStudentsPage').then((module) => ({
    default: module.InstructorStudentsPage,
  })),
);
const InstructorStatisticsPage = lazy(() =>
  import('./components/Instructor/InstructorStatisticsPage').then((module) => ({
    default: module.InstructorStatisticsPage,
  })),
);
const InstructorWithdrawalPage = lazy(() =>
  import('./components/Instructor/InstructorWithdrawalPage').then((module) => ({
    default: module.InstructorWithdrawalPage,
  })),
);
const InstructorRefundLogsPage = lazy(() =>
  import('./components/Instructor/InstructorRefundLogsPage').then((module) => ({
    default: module.InstructorRefundLogsPage,
  })),
);
const InstructorAnnouncementsPage = lazy(() =>
  import('./components/Instructor/InstructorAnnouncementsPage').then(
    (module) => ({ default: module.InstructorAnnouncementsPage }),
  ),
);

import { BannerCarousel } from './components/Banner/BannerCarousel';
import { ChatbotWidget } from './components/Chatbot/ChatbotWidget';
const ChatWorkspace = lazy(() =>
  import('./components/Chat/ChatWorkspace').then((module) => ({
    default: module.ChatWorkspace,
  })),
);
import './App.css';
import './ShapeTheme.css';

function MainRouter() {
  const { currentPath } = useAuth();

  // Normalize path by stripping query string and removing trailing slash (e.g., '/search?q=abc' -> '/search')
  const pathWithoutQuery = currentPath.split('?')[0];
  const normalizedPath = pathWithoutQuery.replace(/\/+$/, '') || '/';

  if (isInfoPath(normalizedPath)) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <InfoPage path={normalizedPath} />
        </main>
        <Footer />
      </div>
    );
  }

  // 1. Khảo sát định hướng Onboarding
  if (normalizedPath === '/onboarding') {
    return <OnboardingFlow />;
  }

  // Kết quả thanh toán VNPAY
  if (normalizedPath === '/payment/vnpay-return') {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <VNPayReturnPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Tin nhắn & Hỗ trợ trực tiếp (Student / Chung)
  if (
    normalizedPath === '/messages' ||
    normalizedPath === '/tin-nhan' ||
    normalizedPath === '/chat'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <ChatWorkspace mode="PAGE" />
        </main>
      </div>
    );
  }

  // Trang Giỏ hàng (/cart & /gio-hang)
  if (normalizedPath === '/cart' || normalizedPath === '/gio-hang') {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <CartPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Khóa học yêu thích (/wishlist & /yeu-thich)
  if (normalizedPath === '/wishlist' || normalizedPath === '/yeu-thich') {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <WishlistPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Chi tiết Playlist khóa học (/playlists/:id, /playlist/:id, /danh-sach-phat/:id) -
  const playlistDetailMatch = normalizedPath.match(
    /^\/(?:playlists|playlist|danh-sach-phat)\/([^/]+)$/,
  );
  if (playlistDetailMatch) {
    const playlistId = decodeURIComponent(playlistDetailMatch[1]);
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <PlaylistDetailPage key={playlistId} playlistId={playlistId} />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Quản lý Playlist khóa học (/playlists, /playlist, /danh-sach-phat) -
  if (
    normalizedPath === '/playlists' ||
    normalizedPath === '/playlist' ||
    normalizedPath === '/danh-sach-phat'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <PlaylistsPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Thanh toán (/checkout & /checkout/:param & /thanh-toan)
  const checkoutMatch = normalizedPath.match(
    /^\/(?:checkout|thanh-toan)(?:\/([^/]+))?$/,
  );
  if (checkoutMatch) {
    const courseParam = checkoutMatch[1]
      ? decodeURIComponent(checkoutMatch[1])
      : undefined;
    return (
      <div className="app-layout checkout-layout">
        <Header />
        <main className="main-content">
          <CheckoutPage key={courseParam || 'cart'} courseParam={courseParam} />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Tìm kiếm khóa học (/search, /courses, /tim-kiem)
  if (
    normalizedPath === '/search' ||
    normalizedPath === '/courses' ||
    normalizedPath === '/tim-kiem'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <SearchPage />
        </main>
        <Footer />
      </div>
    );
  }

  // 4. Phòng học trực tuyến / Trình phát bài giảng chuyên biệt (Course Learning Room)
  const learningMatch = normalizedPath.match(
    /^\/(?:learning|learn|hoc-tap)\/([^/]+)$/,
  );
  if (learningMatch) {
    const slug = decodeURIComponent(learningMatch[1]);
    return <CourseLearningPage key={slug} slug={slug} />;
  }

  const courseLearnMatch = normalizedPath.match(
    /^\/courses\/([^/]+)\/(?:learn|learning)$/,
  );
  if (courseLearnMatch) {
    const slug = decodeURIComponent(courseLearnMatch[1]);
    return <CourseLearningPage key={slug} slug={slug} />;
  }

  // Handle course detail page: /courses/:slug or /course/:slug
  const courseMatch = normalizedPath.match(/^\/(?:courses|course)\/([^/]+)$/);
  if (courseMatch) {
    const slug = decodeURIComponent(courseMatch[1]);
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <CourseDetailPage key={slug} slug={slug} />
        </main>
        <Footer />
      </div>
    );
  }

  // Handle category page: /category/:slug or /categories/:slug
  const categoryMatch = normalizedPath.match(
    /^\/(?:category|categories)\/([^/]+)$/,
  );
  if (categoryMatch) {
    const slug = decodeURIComponent(categoryMatch[1]);
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <CategoryPage key={slug} slug={slug} />
        </main>
        <Footer />
      </div>
    );
  }

  // Handle public instructor courses page: /instructors/:id, /giang-vien/:id, /instructor-courses/:id
  const instructorCoursesMatch = normalizedPath.match(
    /^\/(?:instructors|instructor-courses|giang-vien|instructor-profile)\/([^/]+)$/,
  );
  if (instructorCoursesMatch) {
    const instructorId = decodeURIComponent(instructorCoursesMatch[1]);
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <PublicInstructorCoursesPage
            key={instructorId}
            instructorId={instructorId}
          />
        </main>
        <Footer />
      </div>
    );
  }

  if (normalizedPath === '/login' || normalizedPath === '/register') {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <div className="auth-page-container">
            <AuthCard
              key={normalizedPath}
              initialStep={
                normalizedPath === '/register' ? 'REGISTER_EMAIL' : 'LOGIN'
              }
            />
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Hồ sơ cá nhân (/profile, /ho-so-ca-nhan, /tai-khoan) -
  if (
    normalizedPath === '/profile' ||
    normalizedPath === '/ho-so-ca-nhan' ||
    normalizedPath === '/tai-khoan'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <ProfilePage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Lịch sử mua hàng & Yêu cầu hoàn tiền (/purchase-history, /orders, /lich-su-mua-hang) -
  if (
    normalizedPath === '/purchase-history' ||
    normalizedPath === '/orders' ||
    normalizedPath === '/lich-su-mua-hang' ||
    normalizedPath === '/don-hang'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <PurchaseHistoryPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Khóa học của tôi (/my-courses, /khoa-hoc-cua-toi, /my-learning)
  if (
    normalizedPath === '/my-courses' ||
    normalizedPath === '/khoa-hoc-cua-toi' ||
    normalizedPath === '/my-learning'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <MyCoursesPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Xác thực Chứng chỉ Công khai (/certificates/verify/:code, /xac-thuc-chung-chi/:code)
  const certVerifyMatch = normalizedPath.match(
    /^\/(?:certificates\/verify|xac-thuc-chung-chi)\/([^/]+)$/,
  );
  if (certVerifyMatch) {
    const code = decodeURIComponent(certVerifyMatch[1]);
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <CertificateVerifyPage key={code} code={code} />
        </main>
        <Footer />
      </div>
    );
  }

  // Trang Chứng chỉ của tôi (/certificates, /my-certificates, /chung-chi, /chung-chi-cua-toi)
  if (
    normalizedPath === '/certificates' ||
    normalizedPath === '/my-certificates' ||
    normalizedPath === '/chung-chi' ||
    normalizedPath === '/chung-chi-cua-toi'
  ) {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <MyCertificatesPage />
        </main>
        <Footer />
      </div>
    );
  }

  // Phân hệ Giảng viên (Instructor Dashboard) - Bảng điều khiển giống Admin
  if (
    normalizedPath === '/instructor/statistics' ||
    normalizedPath === '/instructor/analytics' ||
    normalizedPath === '/instructor/thong-ke'
  ) {
    return (
      <InstructorLayout activeTab="analytics" pageTitle="Thống kê">
        <InstructorStatisticsPage />
      </InstructorLayout>
    );
  }

  if (
    normalizedPath === '/instructor/students' ||
    normalizedPath === '/instructor/hoc-vien'
  ) {
    return (
      <InstructorLayout
        activeTab="students"
        pageTitle="Quản lý học viên ghi danh"
      >
        <InstructorStudentsPage />
      </InstructorLayout>
    );
  }

  if (
    normalizedPath === '/instructor/courses' ||
    normalizedPath === '/instructor' ||
    normalizedPath === '/giang-vien/khoa-hoc' ||
    normalizedPath === '/instructor/courses/new'
  ) {
    return (
      <InstructorLayout activeTab="courses" pageTitle="Quản lý khóa học">
        <InstructorCoursesPage
          isCreatingNew={normalizedPath === '/instructor/courses/new'}
        />
      </InstructorLayout>
    );
  }

  // Quản lý Mã giảm giá khóa học của Giảng viên (Trang đầy đủ - không dùng popup)
  const instructorCouponsMatch = normalizedPath.match(
    /^\/instructor\/(?:courses\/([^/]+)\/coupons|coupons\/([^/]+)|coupons)$/,
  );
  if (instructorCouponsMatch) {
    const courseId =
      instructorCouponsMatch[1] ||
      instructorCouponsMatch[2] ||
      new URLSearchParams(window.location.search).get('courseId') ||
      '';
    return (
      <InstructorLayout activeTab="courses" pageTitle="Mã giảm giá khóa học">
        <InstructorCourseCouponsPage courseId={courseId} />
      </InstructorLayout>
    );
  }

  if (normalizedPath === '/instructor/grading') {
    return (
      <InstructorLayout activeTab="grading" pageTitle="Chấm bài tự luận">
        <EssayGrading />
      </InstructorLayout>
    );
  }

  // Quản lý Đánh giá & Phản hồi của Giảng viên
  if (
    normalizedPath === '/instructor/reviews' ||
    normalizedPath === '/giang-vien/danh-gia' ||
    normalizedPath === '/instructor/danh-gia'
  ) {
    return (
      <InstructorLayout
        activeTab="reviews"
        pageTitle="Đánh giá & Phản hồi học viên"
      >
        <InstructorReviewsPage />
      </InstructorLayout>
    );
  }

  if (normalizedPath === '/instructor/notifications') {
    return (
      <InstructorLayout
        activeTab="notifications"
        pageTitle="Thông báo khóa học"
      >
        <InstructorAnnouncementsPage />
      </InstructorLayout>
    );
  }

  // Quản lý Doanh thu & Rút tiền Giảng viên
  if (
    normalizedPath === '/instructor/withdrawals' ||
    normalizedPath === '/instructor/rut-tien' ||
    normalizedPath === '/giang-vien/rut-tien'
  ) {
    return (
      <InstructorLayout
        activeTab="withdrawals"
        pageTitle="Quản lý Doanh thu & Rút tiền"
      >
        <InstructorWithdrawalPage />
      </InstructorLayout>
    );
  }

  // Nhật ký Hoàn trả khóa học & Biến động Doanh thu
  if (
    normalizedPath === '/instructor/refunds' ||
    normalizedPath === '/instructor/hoan-tien' ||
    normalizedPath === '/giang-vien/hoan-tien'
  ) {
    return (
      <InstructorLayout
        activeTab="refunds"
        pageTitle="Nhật ký Hoàn trả khóa học"
      >
        <InstructorRefundLogsPage />
      </InstructorLayout>
    );
  }

  // 3. Phân hệ Quản trị viên (Admin Dashboard)
  if (
    normalizedPath === '/admin/statistics' ||
    normalizedPath === '/admin/thong-ke'
  ) {
    return (
      <AdminLayout activeTab="statistics" pageTitle="Thống kê hệ thống">
        <AdminStatisticsPage />
      </AdminLayout>
    );
  }
  if (
    normalizedPath === '/admin/courses' ||
    normalizedPath === '/admin/course-approvals' ||
    normalizedPath === '/admin/phe-duyet-khoa-hoc'
  ) {
    return (
      <AdminLayout activeTab="course-approvals" pageTitle="Phê duyệt khóa học">
        <CourseApprovalManagement />
      </AdminLayout>
    );
  }

  if (normalizedPath === '/admin' || normalizedPath === '/admin/categories') {
    return (
      <AdminLayout
        activeTab="categories"
        pageTitle="Quản lý danh mục ngành học"
      >
        <CategoryManagement />
      </AdminLayout>
    );
  }

  if (normalizedPath === '/admin/coupons') {
    return (
      <AdminLayout activeTab="coupons" pageTitle="Quản lý mã giảm giá">
        <CouponManagement />
      </AdminLayout>
    );
  }

  if (normalizedPath === '/admin/system-configs') {
    return (
      <AdminLayout activeTab="system-configs" pageTitle="Cấu hình hệ thống">
        <SystemConfigManagement />
      </AdminLayout>
    );
  }

  if (normalizedPath === '/admin/users') {
    return (
      <AdminLayout activeTab="users" pageTitle="Quản lý người dùng & Tài khoản">
        <UserManagement />
      </AdminLayout>
    );
  }

  // Tin nhắn Giảng viên
  if (
    normalizedPath === '/instructor/messages' ||
    normalizedPath === '/instructor/tin-nhan'
  ) {
    return (
      <InstructorLayout activeTab="messages" pageTitle="Tin nhắn trực tiếp">
        <ChatWorkspace mode="EMBEDDED" />
      </InstructorLayout>
    );
  }

  // Quản lý Hoàn tiền & Rút tiền
  if (
    normalizedPath === '/admin/refunds' ||
    normalizedPath === '/admin/withdrawals' ||
    normalizedPath === '/admin/hoan-tien' ||
    normalizedPath === '/admin/rut-tien'
  ) {
    return (
      <AdminLayout activeTab="refunds" pageTitle="Quản lý Hoàn tiền & Rút tiền">
        <AdminRefundManagement />
      </AdminLayout>
    );
  }

  // Quản lý Kiểm duyệt nội dung
  if (
    normalizedPath === '/admin/moderation' ||
    normalizedPath === '/admin/kiem-duyet' ||
    normalizedPath === '/admin/reports'
  ) {
    return (
      <AdminLayout activeTab="moderation" pageTitle="Kiểm duyệt nội dung">
        <AdminModerationPage />
      </AdminLayout>
    );
  }

  // Quản lý Phê duyệt Đơn đăng ký Giảng viên
  if (
    normalizedPath === '/admin/instructor-applications' ||
    normalizedPath === '/admin/duyet-giang-vien' ||
    normalizedPath === '/admin/don-giang-vien'
  ) {
    return (
      <AdminLayout
        activeTab="instructor-applications"
        pageTitle="Duyệt đơn đăng ký Giảng viên"
      >
        <InstructorApplicationManagement />
      </AdminLayout>
    );
  }

  // Đăng ký làm Giảng viên (Instructor Application)
  if (
    normalizedPath === '/instructor/apply' ||
    normalizedPath === '/dang-ky-giang-vien' ||
    normalizedPath === '/become-instructor'
  ) {
    return <InstructorApplyPage />;
  }

  // Tin nhắn Hỗ trợ Admin
  if (
    normalizedPath === '/admin/messages' ||
    normalizedPath === '/admin/tin-nhan'
  ) {
    return (
      <AdminLayout activeTab="messages" pageTitle="Tin nhắn hỗ trợ">
        <ChatWorkspace mode="EMBEDDED" />
      </AdminLayout>
    );
  }

  // 4. Chi tiết khóa học (Course Detail)
  if (normalizedPath.startsWith('/courses/')) {
    const slug = normalizedPath.replace(/^\/courses\//, '');
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <CourseDetail slug={slug} />
        </main>
        <Footer />
      </div>
    );
  }

  // 5. Trang chủ chính (Homepage)
  if (normalizedPath === '/') {
    return (
      <div className="app-layout">
        <Header />
        <main className="main-content">
          <Hero />
          <BannerCarousel />
          <HomeCourses />
        </main>
        <Footer />
      </div>
    );
  }

  // Handle all nonexistent / undefined routes
  return <NotFound />;
}

function SiteContent() {
  const { isOpen } = useChatbot();
  return (
    <>
      {!isOpen && <MainRouter />}
      <div className={isOpen ? 'app-layout' : undefined} hidden={!isOpen}>
        <div className={isOpen ? 'chatbot-layout' : undefined}>
          {isOpen && <Header />}
          <ChatbotWidget />
        </div>
        {isOpen && <Footer />}
      </div>
    </>
  );
}

function App() {
  return (
    <LanguageProvider>
      <ToastProvider>
        <AuthProvider>
          <CartWishlistProvider>
            <ChatbotProvider>
              <ChatProvider>
                <Suspense fallback={<main role="status">Đang tải trang…</main>}>
                  <SiteContent />
                </Suspense>
              </ChatProvider>
            </ChatbotProvider>
          </CartWishlistProvider>
        </AuthProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}

export default App;
