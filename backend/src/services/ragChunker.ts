import crypto from 'crypto';
import mongoose from 'mongoose';
import type { RagAccessLevel, RagSourceType } from '../models/RagChunk';

export interface RagChunkInput {
  chunkKey: string;
  sourceType: RagSourceType;
  sourceId: string;
  courseId?: mongoose.Types.ObjectId | null;
  courseSlug?: string;
  lectureId?: string;
  accessLevel: RagAccessLevel;
  title: string;
  content: string;
  contentHash: string;
  metadata: Record<string, unknown>;
}

export interface CourseForRag {
  _id: mongoose.Types.ObjectId | string;
  title: string;
  titleEn?: string;
  slug: string;
  shortDescription?: string;
  shortDescriptionEn?: string;
  description?: string;
  descriptionEn?: string;
  learningOutcomes?: string[];
  skillNames?: string[];
  level?: string;
  price?: number;
  discountPrice?: number;
  durationHours?: number;
  averageRating?: number;
  totalStudents?: number;
  thumbnailUrl?: string;
  categoryId?: { _id?: unknown; name?: string; slug?: string } | unknown;
  skillIds?: Array<{ name?: string; slug?: string } | unknown>;
  instructorId?: { fullName?: string; name?: string; headline?: string } | unknown;
  sections?: Array<{
    _id?: mongoose.Types.ObjectId | string;
    title: string;
    order?: number;
    isHidden?: boolean;
    lectures?: Array<{
      _id?: mongoose.Types.ObjectId | string;
      title: string;
      type?: string;
      durationMinutes?: number;
      isPreview?: boolean;
      isHidden?: boolean;
      order?: number;
      transcript?: string;
    }>;
  }>;
}

export interface CategoryForRag {
  _id: mongoose.Types.ObjectId | string;
  name: string;
  slug?: string;
  description?: string;
}

export function hashRagContent(text: string): string {
  return crypto.createHash('sha256').update(text.trim(), 'utf8').digest('hex');
}

export function formatPriceVnd(price = 0, discountPrice?: number): string {
  if (discountPrice && discountPrice > 0 && discountPrice < price) {
    return `${discountPrice.toLocaleString('vi-VN')}đ (giá gốc ${price.toLocaleString('vi-VN')}đ)`;
  }
  if (price === 0) return 'Miễn phí';
  return `${price.toLocaleString('vi-VN')}đ`;
}

/**
 * Chia văn bản dài thành các chunk có độ dài mục tiêu kèm overlap,
 * ưu tiên cắt theo đoạn văn / dấu kết thúc câu để giữ trọn ngữ nghĩa.
 */
export function chunkText(
  rawText: string,
  maxChars = 1200,
  overlapChars = 180,
): string[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + maxChars, normalized.length);

    if (end < normalized.length) {
      const windowText = normalized.slice(start, end);
      const minBreak = Math.floor(maxChars * 0.55);

      const paraIdx = windowText.lastIndexOf('\n\n');
      const lineIdx = windowText.lastIndexOf('\n');
      const sentenceMatch = Math.max(
        windowText.lastIndexOf('. '),
        windowText.lastIndexOf('! '),
        windowText.lastIndexOf('? '),
      );
      const spaceIdx = windowText.lastIndexOf(' ');

      if (paraIdx >= minBreak) {
        end = start + paraIdx;
      } else if (sentenceMatch >= minBreak) {
        end = start + sentenceMatch + 1;
      } else if (lineIdx >= minBreak) {
        end = start + lineIdx;
      } else if (spaceIdx >= minBreak) {
        end = start + spaceIdx;
      }
    }

    const piece = normalized.slice(start, end).trim();
    if (piece) {
      chunks.push(piece);
    }

    if (end >= normalized.length) break;
    const nextStart = Math.max(start + 1, end - overlapChars);
    // Đẩy nhẹ tới đầu từ gần nhất để tránh cắt giữa từ
    const spaceAfter = normalized.indexOf(' ', nextStart);
    start =
      spaceAfter !== -1 && spaceAfter < end
        ? spaceAfter + 1
        : nextStart;
  }

  return chunks;
}

export function buildCourseRagChunks(course: CourseForRag): RagChunkInput[] {
  const chunks: RagChunkInput[] = [];
  const courseIdStr = String(course._id);
  const courseObjectId = mongoose.Types.ObjectId.isValid(courseIdStr)
    ? new mongoose.Types.ObjectId(courseIdStr)
    : null;

  const categoryObj =
    course.categoryId && typeof course.categoryId === 'object'
      ? (course.categoryId as { name?: string; slug?: string })
      : null;
  const categoryName = categoryObj?.name || 'Chưa phân loại';

  const instructorObj =
    course.instructorId && typeof course.instructorId === 'object'
      ? (course.instructorId as { fullName?: string; name?: string; headline?: string })
      : null;
  const instructorName =
    instructorObj?.fullName || instructorObj?.name || 'Giảng viên Purrfect';

  const skillList: string[] = [];
  if (Array.isArray(course.skillIds)) {
    for (const s of course.skillIds) {
      if (s && typeof s === 'object' && 'name' in s && typeof (s as { name?: unknown }).name === 'string') {
        skillList.push((s as { name: string }).name);
      }
    }
  }
  if (Array.isArray(course.skillNames)) {
    for (const s of course.skillNames) {
      if (s && !skillList.includes(s)) skillList.push(s);
    }
  }

  const baseMeta = {
    courseId: courseIdStr,
    title: course.title,
    slug: course.slug,
    price: course.price ?? 0,
    discountPrice: course.discountPrice,
    thumbnailUrl: course.thumbnailUrl,
    averageRating: course.averageRating ?? 0,
    totalStudents: course.totalStudents ?? 0,
    level: course.level || 'Beginner',
    categoryName,
    instructorName,
  };

  // 1. Tổng quan khóa học (PUBLIC)
  const overviewParts = [
    `Khóa học: ${course.title}${course.titleEn && course.titleEn !== course.title ? ` (${course.titleEn})` : ''}`,
    `Đường dẫn: /courses/${course.slug}`,
    `Danh mục: ${categoryName} | Trình độ: ${course.level || 'Beginner'}`,
    `Giảng viên: ${instructorName}${instructorObj?.headline ? ` (${instructorObj.headline})` : ''}`,
    `Học phí: ${formatPriceVnd(course.price, course.discountPrice)} | Thời lượng: ${course.durationHours || 0} giờ`,
    `Đánh giá: ${course.averageRating || 0}/5 (${course.totalStudents || 0} học viên)`,
    skillList.length > 0 ? `Kỹ năng đạt được: ${skillList.join(', ')}` : '',
    course.shortDescription ? `Tóm tắt: ${course.shortDescription}` : '',
    course.learningOutcomes && course.learningOutcomes.length > 0
      ? `Mục tiêu đầu ra:\n- ${course.learningOutcomes.join('\n- ')}`
      : '',
    course.description ? `Mô tả chi tiết:\n${course.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const overviewPieces = chunkText(overviewParts, 1200, 180);
  overviewPieces.forEach((piece, idx) => {
    chunks.push({
      chunkKey: `course:${courseIdStr}:overview:${idx}`,
      sourceType: 'COURSE_OVERVIEW',
      sourceId: courseIdStr,
      courseId: courseObjectId,
      courseSlug: course.slug,
      accessLevel: 'PUBLIC',
      title: `Tổng quan khóa học: ${course.title}`,
      content: piece,
      contentHash: hashRagContent(piece),
      metadata: baseMeta,
    });
  });

  // 2. Đề cương (Syllabus - PUBLIC, chỉ liệt kê tên chương/bài học hiển thị)
  const visibleSections = (course.sections || []).filter((s) => !s.isHidden);
  if (visibleSections.length > 0) {
    const syllabusLines: string[] = [
      `Đề cương khóa học "${course.title}" (/courses/${course.slug}):`,
    ];
    visibleSections.forEach((sec, sIdx) => {
      syllabusLines.push(`Chương ${sIdx + 1}: ${sec.title}`);
      const visibleLectures = (sec.lectures || []).filter((l) => !l.isHidden);
      visibleLectures.forEach((lec, lIdx) => {
        const previewTag = lec.isPreview ? ' [Học thử miễn phí]' : '';
        const durTag = lec.durationMinutes ? ` (${lec.durationMinutes} phút)` : '';
        syllabusLines.push(
          `  - Bài ${sIdx + 1}.${lIdx + 1}: ${lec.title} (${lec.type || 'VIDEO'})${durTag}${previewTag}`,
        );
      });
    });

    const syllabusPieces = chunkText(syllabusLines.join('\n'), 1200, 150);
    syllabusPieces.forEach((piece, idx) => {
      chunks.push({
        chunkKey: `course:${courseIdStr}:syllabus:${idx}`,
        sourceType: 'COURSE_SYLLABUS',
        sourceId: courseIdStr,
        courseId: courseObjectId,
        courseSlug: course.slug,
        accessLevel: 'PUBLIC',
        title: `Đề cương khóa học: ${course.title}`,
        content: piece,
        contentHash: hashRagContent(piece),
        metadata: baseMeta,
      });
    });

    // 3. Transcript bài giảng (PUBLIC nếu isPreview=true, ENROLLED nếu bài trả phí)
    visibleSections.forEach((sec, sIdx) => {
      const visibleLectures = (sec.lectures || []).filter((l) => !l.isHidden);
      visibleLectures.forEach((lec, lIdx) => {
        const transcript = (lec.transcript || '').trim();
        if (!transcript) return;

        const lectureIdStr = lec._id
          ? String(lec._id)
          : `s${sIdx}_l${lIdx}`;
        const accessLevel: RagAccessLevel = lec.isPreview
          ? 'PUBLIC'
          : 'ENROLLED';
        const header = `Nội dung bài giảng "${lec.title}" (Chương: ${sec.title} - Khóa học: ${course.title}, /courses/${course.slug}):\n`;
        const pieces = chunkText(transcript, 1000, 160);

        pieces.forEach((piece, pIdx) => {
          const fullContent = `${header}${piece}`;
          chunks.push({
            chunkKey: `lecture:${courseIdStr}:${lectureIdStr}:${pIdx}`,
            sourceType: 'LECTURE_TRANSCRIPT',
            sourceId: courseIdStr,
            courseId: courseObjectId,
            courseSlug: course.slug,
            lectureId: lectureIdStr,
            accessLevel,
            title: `Bài giảng: ${lec.title} (${course.title})`,
            content: fullContent,
            contentHash: hashRagContent(fullContent),
            metadata: {
              ...baseMeta,
              sectionTitle: sec.title,
              lectureTitle: lec.title,
              isPreview: Boolean(lec.isPreview),
            },
          });
        });
      });
    });
  }

  return chunks;
}

export function buildCategoryRagChunks(
  categories: CategoryForRag[],
): RagChunkInput[] {
  if (categories.length === 0) return [];
  const lines = categories.map(
    (c) =>
      `- ${c.name}${c.slug ? ` (/categories/${c.slug})` : ''}${c.description ? `: ${c.description}` : ''}`,
  );
  const content = `Danh mục ngành học trên nền tảng Purrfect:\n${lines.join('\n')}`;
  return [
    {
      chunkKey: 'categories:all:0',
      sourceType: 'CATEGORY',
      sourceId: 'categories_all',
      courseId: null,
      accessLevel: 'PUBLIC',
      title: 'Danh mục ngành học Purrfect',
      content,
      contentHash: hashRagContent(content),
      metadata: { categoryCount: categories.length },
    },
  ];
}

export function buildPolicyRagChunks(
  configMap: Map<string, string>,
): RagChunkInput[] {
  const siteName =
    configMap.get('PLATFORM_NAME') || configMap.get('site_name') || 'Purrfect';
  const supportEmail =
    configMap.get('FOOTER_EMAIL') ||
    configMap.get('support_email') ||
    'support@purrfect.vn';
  const supportPhone =
    configMap.get('FOOTER_PHONE') ||
    configMap.get('support_phone') ||
    '1900-xxxx';
  const maxRefunds = configMap.get('MAX_REFUND_TIMES_PER_USER') || '3';
  const purrPointRate = configMap.get('PURR_POINT_RATE_VND') || '1000';
  const minWithdrawal = configMap.get('MIN_WITHDRAWAL_AMOUNT') || '200000';
  const commissionRate = configMap.get('COMMISSION_RATE_PERCENT') || '15';

  const policies: Array<{ key: string; title: string; content: string }> = [
    {
      key: 'policy:overview:0',
      title: `Giới thiệu nền tảng ${siteName}`,
      content: `${siteName} là nền tảng học trực tuyến (e-learning) cung cấp các khóa học đa dạng từ lập trình, thiết kế, dữ liệu/AI đến kinh doanh, ngoại ngữ, tài chính và phát triển bản thân. Khách vãng lai có thể xem danh mục, tìm kiếm khóa học, xem chi tiết khóa học và học thử các bài giảng mẫu (Preview). Học viên cần đăng ký tài khoản (Email/OTP hoặc Google OAuth) để mua khóa học, lưu tiến độ, nhận chứng chỉ và nhắn tin với giảng viên/hỗ trợ.`,
    },
    {
      key: 'policy:refund:0',
      title: 'Chính sách hoàn tiền & PurrPoint',
      content: `Chính sách hoàn tiền của ${siteName}:
- Thời hạn yêu cầu: trong vòng 14 ngày kể từ ngày thanh toán đơn hàng.
- Điều kiện học tập: học viên chưa truy cập quá 2 bài giảng có phí (nếu đã truy cập từ 3 bài trở lên sẽ không đủ điều kiện hoàn tiền) và chưa được cấp chứng chỉ hoàn thành khóa học.
- Giới hạn số lần: mỗi tài khoản được hoàn tiền thành công tối đa ${maxRefunds} lần. Các khóa học được giảng viên ghi danh thủ công không áp dụng hoàn tiền.
- Hình thức hoàn tiền: khi Admin phê duyệt, số tiền hoàn được quy đổi sang điểm PurrPoint theo tỷ lệ ${Number(purrPointRate).toLocaleString('vi-VN')} VNĐ = 1 PurrPoint và cộng trực tiếp vào tài khoản học viên để mua khóa học khác. Học viên có thể hủy yêu cầu hoàn tiền khi đơn vẫn ở trạng thái CHỜ DUYỆT (PENDING).`,
    },
    {
      key: 'policy:certificate:0',
      title: 'Quy định cấp và xác thực chứng chỉ',
      content: `Quy định cấp chứng chỉ tại ${siteName}:
- Học viên hoàn thành 100% nội dung bài học và vượt qua các bài kiểm tra bắt buộc của khóa học đã ghi danh sẽ được cấp chứng chỉ điện tử có mã xác thực duy nhất.
- Học viên có thể xem, tải chứng chỉ ở trang "Chứng chỉ của tôi" trong hồ sơ cá nhân và chia sẻ đường dẫn xác thực công khai cho nhà tuyển dụng.`,
    },
    {
      key: 'policy:coupon_payment:0',
      title: 'Chính sách thanh toán & mã giảm giá (Coupon)',
      content: `Thanh toán và mã giảm giá (Coupon) tại ${siteName}:
- Hệ thống hỗ trợ thanh toán trực tuyến qua cổng VNPAY và thanh toán bằng điểm PurrPoint.
- Người dùng có thể áp dụng mã giảm giá (Coupon) tại bước thanh toán; mỗi mã có quy định riêng về thời hạn, giá trị đơn tối thiểu, phạm vi khóa học và số lượt sử dụng tối đa.`,
    },
    {
      key: 'policy:instructor:0',
      title: 'Chính sách dành cho Giảng viên',
      content: `Chính sách Giảng viên tại ${siteName}:
- Học viên có thể nộp đơn đăng ký trở thành Giảng viên tại trang /become-instructor để Admin phê duyệt.
- Hoa hồng nền tảng hiện tại là ${commissionRate}% trên số tiền thực trả của học viên; số tiền rút tối thiểu là ${Number(minWithdrawal).toLocaleString('vi-VN')} VNĐ.
- Doanh thu mỗi đơn hàng sẽ được tạm giữ bảo lưu trong 14 ngày (hoặc mở khóa sớm hơn khi học viên học từ 3 bài trở lên hoặc đã nhận chứng chỉ) trước khi chuyển vào số dư khả dụng để rút tiền.`,
    },
    {
      key: 'policy:roadmap_support:0',
      title: 'Lộ trình học tập & Liên hệ hỗ trợ khách hàng',
      content: `Lộ trình học tập và Hỗ trợ khách hàng ${siteName}:
- Lộ trình chuẩn theo 3 cấp độ: Beginner (nền tảng) -> Intermediate (thực hành dự án) -> Advanced (chuyên sâu, tối ưu hệ thống).
- Khi cần hỗ trợ chuyên sâu về tài khoản, thanh toán hoặc khiếu nại, người dùng có thể nhắn tin trực tiếp qua kênh Hỗ trợ Admin (/messages), gửi email về ${supportEmail} hoặc gọi hotline ${supportPhone} (8:00 - 22:00 hàng ngày).`,
    },
  ];

  return policies.map((p) => ({
    chunkKey: p.key,
    sourceType: 'POLICY',
    sourceId: p.key,
    courseId: null,
    accessLevel: 'PUBLIC',
    title: p.title,
    content: p.content,
    contentHash: hashRagContent(p.content),
    metadata: { category: 'policy' },
  }));
}
