export const pages = {
  '/about': {
    title: 'footer_about',
    vi: [
      [
        'Học theo mục tiêu của bạn',
        'Purrfect kết nối người học với giảng viên qua các khóa học trực tuyến. Bạn có thể chọn kỹ năng muốn phát triển, xem đề cương và học thử trước khi đăng ký.',
      ],
      [
        'Từ bài giảng đến thực hành',
        'Trong phòng học, bạn có thể ghi chú theo thời điểm của video, làm bài kiểm tra và đặt câu hỏi ngay dưới bài giảng.',
      ],
      [
        'Dành cho giảng viên',
        'Giảng viên xây dựng chương trình học, chia sẻ tài liệu và theo dõi phản hồi của học viên trong trang quản lý cá nhân.',
      ],
    ],
    en: [
      [
        'Learn toward your goals',
        'Purrfect connects learners and instructors through online courses. Choose a skill, explore the curriculum and preview available lessons before enrolling.',
      ],
      [
        'Put lessons into practice',
        'Take timestamped video notes, test your knowledge with quizzes and ask questions directly below each lesson.',
      ],
      [
        'For instructors',
        'Instructors build courses, share materials and follow student feedback in their personal dashboard.',
      ],
    ],
  },
  '/services': {
    title: 'footer_services',
    vi: [
      [
        'Tìm khóa học',
        'Tìm theo từ khóa, lọc theo lĩnh vực, trình độ và học phí. Hoàn thành khảo sát định hướng để nhận gợi ý theo mục tiêu học tập.',
      ],
      [
        'Tự xây dựng lộ trình',
        'Lưu các khóa học vào danh sách phát và sắp xếp theo thứ tự bạn muốn học.',
      ],
      [
        'Ôn tập và trao đổi',
        'Bấm vào mốc thời gian trong ghi chú để xem lại đoạn video. Dùng tab Thảo luận để hỏi giảng viên hoặc trao đổi với bạn học.',
      ],
    ],
    en: [
      [
        'Find a course',
        'Search by keyword and filter by subject, level and price. Complete the onboarding survey for recommendations based on your learning goals.',
      ],
      [
        'Build a learning path',
        'Save courses to a playlist and arrange them in the order you want to study.',
      ],
      [
        'Review and discuss',
        'Select a timestamp in your notes to revisit a video. Use the Discussion tab to ask your instructor or exchange ideas with classmates.',
      ],
    ],
  },
  '/support': {
    title: 'footer_support',
    vi: [
      [
        'Đã thanh toán nhưng chưa thấy khóa học?',
        'Kiểm tra tài khoản đang đăng nhập và trạng thái đơn trong Lịch sử mua hàng. Nếu đã trừ tiền, hãy gửi mã đơn cho bộ phận hỗ trợ trước khi thanh toán lại.',
      ],
      [
        'Video không phát?',
        'Tải lại trang và thử một trình duyệt khác. Nếu vẫn gặp lỗi, hãy gửi tên khóa học, tên bài giảng và ảnh chụp lỗi.',
      ],
      [
        'Cần hỏi về nội dung bài học?',
        'Mở bài giảng và chọn Thảo luận để đặt câu hỏi. Với vấn đề riêng tư, hãy dùng nút Hỏi giảng viên.',
      ],
    ],
    en: [
      [
        'Paid but cannot find your course?',
        'Check your signed-in account and order status in Purchase History. If you were charged, send support your order ID before paying again.',
      ],
      [
        'Video not playing?',
        'Reload the page and try another browser. If the issue persists, send the course title, lesson title and a screenshot of the error.',
      ],
      [
        'Have a lesson question?',
        'Open the lesson and select Discussion to ask a question. For private matters, use Ask instructor.',
      ],
    ],
  },
  '/privacy': {
    title: 'footer_privacy',
    vi: [
      [
        'Tài khoản và giao dịch',
        'Purrfect sử dụng thông tin hồ sơ, email và lịch sử đơn hàng để xác thực tài khoản, quản lý quyền truy cập khóa học và xử lý yêu cầu hỗ trợ.',
      ],
      [
        'Dữ liệu học tập',
        'Tiến độ và kết quả bài kiểm tra giúp bạn theo dõi việc học. Câu trả lời khảo sát, lượt tìm kiếm và tương tác với khóa học có thể được dùng để cá nhân hóa gợi ý.',
      ],
      [
        'Nội dung bạn chia sẻ',
        'Ghi chú bài giảng là riêng tư. Giảng viên và người học khác có thể xem nội dung thảo luận trong lớp. Không đăng mật khẩu, mã OTP hoặc thông tin thanh toán tại đây.',
      ],
      [
        'Quản lý thông tin',
        'Bạn có thể cập nhật hồ sơ trong tài khoản. Để yêu cầu kiểm tra, chỉnh sửa hoặc xóa dữ liệu cá nhân, hãy liên hệ bộ phận hỗ trợ.',
      ],
    ],
    en: [
      [
        'Account and transactions',
        'Purrfect uses profile details, email and order history to authenticate accounts, manage course access and handle support requests.',
      ],
      [
        'Learning data',
        'Progress and quiz results help you track your learning. Survey responses, searches and course interactions may be used to personalize recommendations.',
      ],
      [
        'Content you share',
        'Lecture notes are private. Instructors and classmates can see course discussions. Keep passwords, verification codes and payment details out of these posts.',
      ],
      [
        'Managing your information',
        'You can update your profile in your account. Contact support to request access to, correction of or deletion of personal data.',
      ],
    ],
  },
} as const;

export type InfoPath = keyof typeof pages;

export function isInfoPath(path: string): path is InfoPath {
  return Object.prototype.hasOwnProperty.call(pages, path);
}
