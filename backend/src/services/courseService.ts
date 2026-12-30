import { lectureResolver } from '../utils/refundAccess';
import { deleteRedisKey } from '../config/redis';

import { courseScorer } from '../utils/courseSearch';

import { searchCourseIds } from '../services/courseSearchIndex';

import mongoose from 'mongoose';

import { getRedisJson, setRedisJson } from '../config/redis';

import { Course, ICourse } from '../models/Course';

import { Category } from '../models/Category';

import { Skill } from '../models/Skill';

import Order from '../models/Order';

import { User } from '../models/User';

import { UserInteraction } from '../models/UserInteraction';

import { Notification } from '../models/Notification';

import {
  getPersonalizedRecommendations,
  recordInteraction,
} from '../services/recommendationService';

import { issueCertificate } from './certificateService';

import type { ParsedQs } from 'qs';
import type { IUser } from '../models/User';
import { computeCourseProgress } from '../utils/courseProgress';
import { ServiceError } from '../utils/ServiceError';

export const HOME_COURSE_LISTS_CACHE_KEY = 'home:course-lists:v1';

const HOME_COURSE_LISTS_CACHE_TTL_SECONDS = 300;

// Danh sách dữ liệu mẫu chất lượng cao khởi tạo ban đầu
export const initialCategories = [
  {
    name: 'Kỹ năng số',
    slug: 'digital-skills',
    description: 'Kỹ năng số và công nghệ hiện đại',
  },
  {
    name: 'Lập trình & Phát triển',
    slug: 'development',
    description: 'Lập trình web, app, backend',
  },
  {
    name: 'Thiết kế & Sáng tạo',
    slug: 'design',
    description: 'UI/UX Design, đồ họa và truyền thông',
  },
  {
    name: 'Kinh doanh & Quản trị',
    slug: 'business',
    description: 'Khởi nghiệp, marketing và quản trị',
  },
  {
    name: 'Trí tuệ nhân tạo & Dữ liệu',
    slug: 'ai-data',
    description: 'AI, Machine Learning và Data Science',
  },
  {
    name: 'Ngoại ngữ & Giao tiếp',
    slug: 'languages',
    description:
      'Tiếng Anh giao tiếp, IELTS, tiếng Nhật, tiếng Trung và đàm phán',
  },
  {
    name: 'Tài chính & Đầu tư',
    slug: 'finance',
    description:
      'Quản lý tài chính cá nhân, đầu tư chứng khoán và quản trị tài sản',
  },
  {
    name: 'Sức khỏe & Đời sống',
    slug: 'health-wellness',
    description:
      'Dinh dưỡng khoa học, Yoga trị liệu, rèn luyện thể lực và giảm stress',
  },
];

export const initialCourses = [
  // 1. Dành riêng cho bạn (Khóa học chuẩn chính xác như ảnh mẫu người dùng gửi)
  {
    title: 'Advanced Digital Skills 1',
    slug: 'advanced-digital-skills-1',
    shortDescription:
      'Master cutting-edge techniques in this comprehensive course.',
    thumbnailUrl: '/assets/advanced_digital_skills.jpg',
    badge: 'NEW',
    price: 2000000,
    discountPrice: 1600000,
    durationHours: 20,
    durationText: '20h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 1250,
    isForYou: true,
    categorySlug: 'digital-skills',
  },
  {
    title: 'Fullstack Web Architecture with Next.js & Node.js',
    slug: 'fullstack-web-architecture-nextjs-nodejs',
    shortDescription:
      'Xây dựng hệ thống web chuẩn enterprise với hiệu năng tối đa.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1500000,
    discountPrice: 1200000,
    durationHours: 35,
    durationText: '35h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 520,
    isForYou: true,
    categorySlug: 'development',
  },
  {
    title: 'UI/UX Design Mastery: From Figma to Production',
    slug: 'ui-ux-design-mastery-figma-production',
    shortDescription:
      'Tư duy thiết kế trải nghiệm người dùng đẳng cấp và hệ thống design token.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1581291518857-4e27b48ff24e?w=800&auto=format&fit=crop&q=80',
    badge: 'HOT',
    price: 1300000,
    discountPrice: 1000000,
    durationHours: 18,
    durationText: '18h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 890,
    isForYou: true,
    categorySlug: 'design',
  },
  {
    title: 'Generative AI & LLMs in Production',
    slug: 'generative-ai-llms-in-production',
    shortDescription:
      'Ứng dụng mô hình ngôn ngữ lớn và giải pháp AI vào quy trình doanh nghiệp.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 2500000,
    discountPrice: 2000000,
    durationHours: 24,
    durationText: '24h',
    status: 'PUBLISHED',
    averageRating: 5.0,
    totalStudents: 410,
    isForYou: true,
    categorySlug: 'ai-data',
  },

  // 2. Khóa học bán chạy nhất (Best Sellers)
  {
    title: 'React 19 & TypeScript: Complete Modern Blueprint',
    slug: 'react-19-typescript-complete-modern-blueprint',
    shortDescription:
      'Làm chủ toàn diện React hiện đại, Server Actions và TypeScript chuyên sâu.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=800&auto=format&fit=crop&q=80',
    badge: 'BESTSELLER',
    price: 1900000,
    discountPrice: 1400000,
    durationHours: 42,
    durationText: '42h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 3450,
    isForYou: false,
    categorySlug: 'development',
  },
  {
    title: 'Digital Marketing & Growth Hacking 2026',
    slug: 'digital-marketing-growth-hacking-2026',
    shortDescription:
      'Chiến lược tăng trưởng đột phá doanh thu trên đa nền tảng số.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&auto=format&fit=crop&q=80',
    badge: 'BESTSELLER',
    price: 1600000,
    discountPrice: 1100000,
    durationHours: 28,
    durationText: '28h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 2890,
    isForYou: false,
    categorySlug: 'business',
  },
  {
    title: 'Product Management from Zero to Hero',
    slug: 'product-management-zero-to-hero',
    shortDescription:
      'Xây dựng lộ trình sản phẩm, phân tích thị trường và quản trị backlog.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1552664730-d307ca884978?w=800&auto=format&fit=crop&q=80',
    badge: 'HOT',
    price: 1700000,
    discountPrice: 1300000,
    durationHours: 26,
    durationText: '26h',
    status: 'PUBLISHED',
    averageRating: 4.7,
    totalStudents: 2150,
    isForYou: false,
    categorySlug: 'business',
  },
  {
    title: 'Python for Data Science & Machine Learning Bootcamp',
    slug: 'python-data-science-machine-learning-bootcamp',
    shortDescription:
      'Thực chiến phân tích dữ liệu, Pandas, NumPy và thuật toán Machine Learning.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=800&auto=format&fit=crop&q=80',
    badge: 'BESTSELLER',
    price: 1800000,
    discountPrice: 1400000,
    durationHours: 50,
    durationText: '50h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 4120,
    isForYou: false,
    categorySlug: 'ai-data',
  },

  // 3. Khóa học mới ra mắt (New Releases)
  {
    title: 'Cloud Native & DevOps on Kubernetes & AWS',
    slug: 'cloud-native-devops-kubernetes-aws',
    shortDescription:
      'Triển khai CI/CD pipeline tự động hóa và kiến trúc vi dịch vụ.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 2200000,
    discountPrice: 1800000,
    durationHours: 32,
    durationText: '32h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 180,
    isForYou: false,
    categorySlug: 'development',
  },
  {
    title: 'Creative Direction & Visual Storytelling',
    slug: 'creative-direction-visual-storytelling',
    shortDescription:
      'Kể chuyện qua hình ảnh và định hướng phong cách sáng tạo đỉnh cao.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1581291518857-4e27b48ff24e?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1400000,
    discountPrice: 1000000,
    durationHours: 16,
    durationText: '16h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 210,
    isForYou: false,
    categorySlug: 'design',
  },
  {
    title: 'Next-Gen Cybersecurity & Ethical Hacking',
    slug: 'next-gen-cybersecurity-ethical-hacking',
    shortDescription:
      'Bảo mật hệ thống thông tin, phòng chống tấn công mạng thế hệ mới.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 2000000,
    discountPrice: 1500000,
    durationHours: 30,
    durationText: '30h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 145,
    isForYou: false,
    categorySlug: 'digital-skills',
  },
  {
    title: 'Startup Financial Modeling & Pitching for Investors',
    slug: 'startup-financial-modeling-pitching',
    shortDescription:
      'Lập mô hình tài chính và kỹ năng thuyết trình gọi vốn cho startup.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1552664730-d307ca884978?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1500000,
    discountPrice: 1200000,
    durationHours: 15,
    durationText: '15h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 95,
    isForYou: false,
    categorySlug: 'business',
  },
  // --- CÁC KHÓA HỌC NGOÀI IT: NGOẠI NGỮ, TÀI CHÍNH, SỨC KHỎE ---
  {
    title: 'Tiếng Anh Giao Tiếp Phản Xạ Đột Phá Cho Người Mới Bắt Đầu',
    slug: 'tieng-anh-giao-tiep-phan-xa-dot-pha',
    shortDescription:
      'Xây dựng phản xạ phát âm chuẩn quốc tế, tự tin giao tiếp mọi tình huống công sở và đời sống.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1543269865-cbf427effbad?w=800&auto=format&fit=crop&q=80',
    badge: 'HOT',
    price: 1300000,
    discountPrice: 900000,
    durationHours: 25,
    durationText: '25h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 1420,
    isForYou: true,
    categorySlug: 'languages',
  },
  {
    title: 'Chiến Thuật Bứt Phá IELTS 6.5+ Toàn Diện 4 Kỹ Năng',
    slug: 'chien-thuat-but-pha-ielts-6-5-plus',
    shortDescription:
      'Lộ trình học nâng cao từ nền tảng giao tiếp lên band 6.5+, tối ưu chiến lược làm bài thi.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1800000,
    discountPrice: 1400000,
    durationHours: 40,
    durationText: '40h',
    status: 'PUBLISHED',
    averageRating: 5.0,
    totalStudents: 780,
    isForYou: false,
    categorySlug: 'languages',
  },
  {
    title: 'Tiếng Trung Giao Tiếp Thương Mại Dành Cho Người Đi Làm',
    slug: 'tieng-trung-giao-tiep-thuong-mai',
    shortDescription:
      'Nắm vững 500 từ vựng và mẫu câu giao tiếp phổ biến trong thương mại, trao đổi với đối tác.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1200000,
    discountPrice: 800000,
    durationHours: 20,
    durationText: '20h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 610,
    isForYou: true,
    categorySlug: 'languages',
  },
  {
    title: 'Quản Lý Tài Chính Cá Nhân & Tư Duy Tích Lũy Đầu Tư An Toàn',
    slug: 'quan-ly-tai-chinh-ca-nhan-tich-luy',
    shortDescription:
      'Kiểm soát dòng tiền, thoát bẫy nợ nần và xây dựng quỹ dự phòng tài chính vững chắc hướng tới tự do.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=800&auto=format&fit=crop&q=80',
    badge: 'HOT',
    price: 1000000,
    discountPrice: 700000,
    durationHours: 16,
    durationText: '16h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 1100,
    isForYou: true,
    categorySlug: 'finance',
  },
  {
    title: 'Đầu Tư Chứng Khoán Thực Chiến & Đọc Vị Báo Cáo Tài Chính',
    slug: 'dau-tu-chung-khoan-thuc-chien',
    shortDescription:
      'Nâng cao tư duy phân tích kỹ thuật, đọc hiểu báo cáo tài chính và quản trị rủi ro danh mục đầu tư.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 1600000,
    discountPrice: 1300000,
    durationHours: 30,
    durationText: '30h',
    status: 'PUBLISHED',
    averageRating: 4.8,
    totalStudents: 830,
    isForYou: false,
    categorySlug: 'finance',
  },
  {
    title: 'Dinh Dưỡng Khoa Học & Thiết Kế Thực Đơn Sống Khỏe Mỗi Ngày',
    slug: 'dinh-duong-khoa-hoc-thuc-don-song-khoe',
    shortDescription:
      'Hiểu đúng về Calo, Macro, chế độ ăn Eat Clean khoa học không gây kiệt sức, nâng cao thể trạng.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=800&auto=format&fit=crop&q=80',
    badge: 'HOT',
    price: 900000,
    discountPrice: 600000,
    durationHours: 14,
    durationText: '14h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 690,
    isForYou: true,
    categorySlug: 'health-wellness',
  },
  {
    title: 'Yoga Trị Liệu Cổ Vai Gáy & Cải Thiện Vóc Dáng Nơi Công Sở',
    slug: 'yoga-tri-lieu-co-vai-gay-cong-so',
    shortDescription:
      '15 phút mỗi ngày phục hồi cột sống thắt lưng, thư giãn tinh thần và xua tan mệt mỏi văn phòng.',
    thumbnailUrl:
      'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=800&auto=format&fit=crop&q=80',
    badge: 'NEW',
    price: 800000,
    discountPrice: 500000,
    durationHours: 12,
    durationText: '12h',
    status: 'PUBLISHED',
    averageRating: 4.9,
    totalStudents: 950,
    isForYou: true,
    categorySlug: 'health-wellness',
  },
];

let hasSeededCourses = false;

export const seedCoursesIfEmpty = async () => {
  if (hasSeededCourses) return;
  if (mongoose.connection.readyState !== 1) return;

  try {
    const courseCount = await Course.countDocuments();
    if (courseCount >= initialCourses.length) {
      hasSeededCourses = true;
      return;
    }

    const categoryMap: Record<string, string> = {};
    for (const cat of initialCategories) {
      let existingCat = await Category.findOne({ slug: cat.slug });
      if (!existingCat) {
        existingCat = await Category.create(cat);
      }
      categoryMap[cat.slug] = existingCat._id.toString();
    }

    for (const c of initialCourses) {
      const existing = await Course.findOne({ slug: c.slug });
      if (!existing) {
        const categoryId = categoryMap[c.categorySlug];
        await Course.create({
          title: c.title,
          titleEn: c.title,
          slug: c.slug,
          shortDescription: c.shortDescription,
          shortDescriptionEn: c.shortDescription,
          thumbnailUrl: c.thumbnailUrl,
          badge: c.badge,
          price: c.price,
          discountPrice: c.discountPrice,
          durationHours: c.durationHours,
          durationText: c.durationText,
          status: (c.status as 'PUBLISHED' | 'DRAFT') || 'PUBLISHED',
          averageRating: c.averageRating,
          totalStudents: c.totalStudents,
          isForYou: c.isForYou,
          categoryId: categoryId
            ? new mongoose.Types.ObjectId(categoryId)
            : null,
        });
      }
    }

    const categories = await Category.find();
    for (const cat of categories) {
      const skills = await Skill.find({ categoryId: cat._id });
      if (skills.length > 0) {
        const skillIds = skills.map((s) => s._id);
        await Course.updateMany(
          {
            categoryId: cat._id,
            $or: [{ skillIds: { $exists: false } }, { skillIds: { $size: 0 } }],
          },
          { $set: { skillIds: skillIds.slice(0, 3) } },
        );
      }
    }

    await Course.updateMany(
      {
        slug: /advanced|cybersecurity|devops|production/i,
        level: { $ne: 'Advanced' },
      },
      { $set: { level: 'Advanced' } },
    );
    await Course.updateMany(
      {
        slug: /mastery|architecture|typescript|modeling|ielts|thuc-chien/i,
        level: { $ne: 'Intermediate' },
      },
      { $set: { level: 'Intermediate' } },
    );
    await Course.updateMany(
      { level: { $exists: false } },
      { $set: { level: 'Beginner' } },
    );
    hasSeededCourses = true;
  } catch (error) {
    console.error('[CourseController] seedCoursesIfEmpty error:', error);
  }
};
export async function getHomeCourses(actor: IUser | undefined) {
  console.info('[HomeCourses] Request', {
    userId: actor?._id ? String(actor._id) : null,
    authenticated: Boolean(actor),
  });
  await seedCoursesIfEmpty();

  let forYou: ICourse[] = [];
  if (actor) {
    forYou = await getPersonalizedRecommendations(actor._id.toString(), 8);
  }

  if (!forYou || forYou.length === 0) {
    forYou = await Course.find({
      status: 'PUBLISHED',
      isDeleted: false,
      isForYou: true,
    })
      .populate('categoryId', 'name slug')
      .sort({ createdAt: 1 })
      .limit(8);
  }

  type HomeCourseLists = { bestSellers: ICourse[]; newReleases: ICourse[] };
  let cachedLists = await getRedisJson<HomeCourseLists>(
    HOME_COURSE_LISTS_CACHE_KEY,
  );

  if (!cachedLists) {
    const [bestSellers, newReleases] = await Promise.all([
      Course.find({ status: 'PUBLISHED', isDeleted: false })
        .populate('categoryId', 'name slug')
        .sort({ totalStudents: -1 })
        .limit(8)
        .lean(),
      Course.find({ status: 'PUBLISHED', isDeleted: false })
        .populate('categoryId', 'name slug')
        .sort({ createdAt: -1 })
        .limit(8)
        .lean(),
    ]);
    cachedLists = {
      bestSellers: bestSellers as ICourse[],
      newReleases: newReleases as ICourse[],
    };
    void setRedisJson(
      HOME_COURSE_LISTS_CACHE_KEY,
      cachedLists,
      HOME_COURSE_LISTS_CACHE_TTL_SECONDS,
    );
  }

  return {
    success: true,
    data: {
      forYou,
      bestSellers: cachedLists.bestSellers,
      newReleases: cachedLists.newReleases,
    },
  };
}

export async function recordCourseInteraction(
  actor: IUser | undefined,
  input: Record<string, any>,
  verifiedQuizPass = false,
) {
  const { actionType, courseId, searchKeyword, metadata } = input;
  if (!actionType) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu actionType',
    });
  }

  if (actor) {
    const shouldCheckCompletionTransition =
      actor.role === 'STUDENT' &&
      actionType === 'PROGRESS' &&
      metadata?.action === 'COMPLETED_LECTURE' &&
      courseId &&
      mongoose.Types.ObjectId.isValid(String(courseId));
    const wasCourseCompleted = shouldCheckCompletionTransition
      ? (await computeCourseProgress(actor._id.toString(), String(courseId)))
          .isCompleted100
      : false;

    let storedMetadata = metadata;
    if (
      actionType === 'PROGRESS' &&
      metadata &&
      courseId &&
      metadata.action !== 'ENTER_LEARNING_ROOM'
    ) {
      const catalog = await Course.findById(courseId)
        .select(
          'sections.lectures._id sections.lectures.title sections.lectures.isPreview sections.lectures.type sections.lectures.quizData.questions.id',
        )
        .lean();
      // Quiz completion comes from a graded pass, not the manual completion button.
      if (
        !verifiedQuizPass &&
        catalog &&
        (metadata.action === 'COMPLETED_LECTURE' ||
          metadata.completed === true ||
          metadata.isCompleted === true ||
          metadata.watchPercent >= 80 ||
          metadata.progressPercent >= 80)
      ) {
        const lectures = catalog.sections.flatMap((s) => s.lectures);
        const target =
          lectures.find((l) => String(l._id) === String(metadata.lectureId)) ??
          (metadata.sectionIndex !== undefined &&
          metadata.lectureIndex !== undefined
            ? catalog.sections[metadata.sectionIndex]?.lectures?.[
                metadata.lectureIndex
              ]
            : lectures.find(
                (l) => l.title === metadata.lectureTitle?.trim?.(),
              ));
        if (target?.type === 'QUIZ' && target.quizData?.questions?.length)
          throw new ServiceError(409, {
            message: 'Cần đạt điểm yêu cầu để hoàn thành bài kiểm tra.',
          });
      }
      storedMetadata = {
        ...metadata,
        billableLectureId: catalog
          ? (lectureResolver(catalog)(metadata) ?? null)
          : null,
      };
    }
    await recordInteraction({
      userId: actor._id,
      courseId: courseId || null,
      actionType,
      searchKeyword,
      metadata: storedMetadata,
    });

    if (shouldCheckCompletionTransition && !wasCourseCompleted) {
      const progress = await computeCourseProgress(
        actor._id.toString(),
        String(courseId),
      );
      if (progress.isCompleted100) {
        const course = await Course.findById(courseId).select('title').lean();
        if (course) {
          try {
            const admins = await User.find({
              role: 'ADMIN',
              status: 'ACTIVE',
            })
              .select('_id')
              .lean();
            const studentName = actor.fullName || actor.email || 'Học viên';
            await Promise.allSettled([
              Notification.create({
                recipientId: actor._id,
                senderId: actor._id,
                courseId: course._id,
                type: 'COURSE_COMPLETED',
                title: 'Bạn đã hoàn thành khóa học',
                message: `Chúc mừng! Bạn đã hoàn thành 100% khóa học “${course.title}”.`,
              }),
              ...admins.map((admin) =>
                Notification.create({
                  recipientId: admin._id,
                  senderId: actor!._id,
                  courseId: course._id,
                  type: 'COURSE_COMPLETED',
                  title: 'Học viên hoàn thành khóa học',
                  message: `${studentName} đã hoàn thành khóa học “${course.title}”.`,
                }),
              ),
            ]);
          } catch (notificationError) {
            console.error(
              '[CourseController] Could not notify about course completion:',
              notificationError,
            );
          }
        }
      }
    }

    // Tự động kiểm tra & cấp chứng chỉ nếu học viên vừa hoàn thành 100% khóa học (BR16.1)
    if (
      actionType === 'PROGRESS' &&
      courseId &&
      mongoose.Types.ObjectId.isValid(String(courseId))
    ) {
      await issueCertificate(actor._id.toString(), String(courseId));
    }
  }

  return { success: true, message: 'Đã ghi nhận tương tác' };
}

export async function getCourses(filters: ParsedQs) {
  const {
    category,
    instructor,
    instructorId,
    search,
    sort = 'newest',
    page = '1',
    limit = '24',
  } = filters;

  const filter: Record<string, unknown> = {
    status: 'PUBLISHED',
    isDeleted: false,
  };

  const targetInstructor = instructor || instructorId;
  if (targetInstructor && targetInstructor !== 'all') {
    if (mongoose.Types.ObjectId.isValid(targetInstructor as string)) {
      filter.instructorId = new mongoose.Types.ObjectId(
        targetInstructor as string,
      );
    } else if (
      typeof targetInstructor === 'string' &&
      targetInstructor.trim()
    ) {
      const escapedInstructor = targetInstructor
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const insUser = await User.findOne({
        $or: [
          { fullName: { $regex: escapedInstructor, $options: 'i' } },
          { name: { $regex: escapedInstructor, $options: 'i' } },
        ],
      });
      if (insUser) {
        filter.instructorId = insUser._id;
      }
    }
  }

  if (typeof category === 'string' && category && category !== 'all') {
    if (!/^[a-z0-9-]{1,100}$/.test(category)) {
      filter.categoryId = new mongoose.Types.ObjectId();
    } else {
      let cat = await Category.findOne({ slug: category });
      if (!cat && mongoose.Types.ObjectId.isValid(category)) {
        cat = await Category.findById(new mongoose.Types.ObjectId(category));
      }
      filter.categoryId = cat?._id ?? new mongoose.Types.ObjectId();
    }
  }

  let ranked: string[] | undefined;
  if (typeof search === 'string' && search.trim()) {
    const ids = await searchCourseIds(search);
    if (ids?.length) {
      filter._id = { $in: ids };
      if (sort === 'relevance' || !filters.sort) {
        const allowed = new Set(
          (await Course.find(filter).select('_id').lean()).map((c) =>
            String(c._id),
          ),
        );
        ranked = ids.filter((id) => allowed.has(id));
      }
    } else {
      const score = courseScorer(search);
      const matches: { id: string; score: number }[] = [];
      const candidates = Course.find(filter)
        .select('title shortDescription')
        .lean()
        .cursor();
      for await (const course of candidates) {
        const value = score(course.title, course.shortDescription || '');
        if (value) matches.push({ id: String(course._id), score: value });
      }
      if (sort === 'relevance' || !filters.sort)
        ranked = matches.sort((a, b) => b.score - a.score).map((c) => c.id);
      else filter._id = { $in: matches.map((c) => c.id) };
    }
  }

  let sortOption: Record<string, 1 | -1> = { createdAt: -1 };
  if (sort === 'popular') {
    sortOption = { totalStudents: -1 };
  } else if (sort === 'rating') {
    sortOption = { averageRating: -1 };
  } else if (sort === 'price-low') {
    sortOption = { price: 1 };
  } else if (sort === 'price-high') {
    sortOption = { price: -1 };
  }

  const pageNum = Number.parseInt(page as string, 10) || 1;
  const limitNum = Number.parseInt(limit as string, 10) || 12;
  const skip = (pageNum - 1) * limitNum;

  const pageIds = ranked?.slice(skip, skip + limitNum);
  if (pageIds) filter._id = { $in: pageIds };
  const [courses, total] = await Promise.all([
    Course.find(filter)
      .populate('categoryId', 'name slug')
      .populate(
        'instructorId',
        'fullName name avatarUrl avatar email headline bio',
      )
      .sort(sortOption)
      .skip(pageIds ? 0 : skip)
      .limit(limitNum),
    ranked ? ranked.length : Course.countDocuments(filter),
  ]);
  if (pageIds) {
    const position = new Map(pageIds.map((id, i) => [id, i]));
    courses.sort(
      (a, b) => position.get(String(a._id))! - position.get(String(b._id))!,
    );
  }

  return {
    success: true,
    data: {
      courses,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
    },
  };
}

export async function getCourseBySlug(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  filters: ParsedQs,
) {
  const slug = String(params.slug);
  const isObjectId = mongoose.Types.ObjectId.isValid(slug);
  const slugAliases = [slug];
  if (slug === 'tieng-trung-giao-tiep-thuong-mai-nguoi-di-lam') {
    slugAliases.push('tieng-trung-giao-tiep-thuong-mai');
  } else if (slug === 'tieng-trung-giao-tiep-thuong-mai') {
    slugAliases.push('tieng-trung-giao-tiep-thuong-mai-nguoi-di-lam');
  }

  const isDraftPreview = filters.preview === 'draft';
  const query: Record<string, unknown> = isObjectId
    ? {
        $or: [{ slug: { $in: slugAliases } }, { _id: slug }],
        isDeleted: false,
        ...(isDraftPreview ? {} : { status: 'PUBLISHED' }),
      }
    : {
        slug: { $in: slugAliases },
        isDeleted: false,
        ...(isDraftPreview ? {} : { status: 'PUBLISHED' }),
      };

  const course = await Course.findOne(query)
    .populate('categoryId', 'name slug description')
    .populate('skillIds', 'name slug')
    .populate(
      'instructorId',
      'fullName name email avatarUrl avatar headline bio',
    );

  if (!course) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy khóa học',
    });
  }

  if (isDraftPreview) {
    const userId = String(actor?._id || '');
    const courseOwner = course as unknown as {
      instructorId?: { _id?: unknown } | unknown;
    };
    const instructorId = String(
      (courseOwner.instructorId as { _id?: unknown })?._id ||
        courseOwner.instructorId ||
        '',
    );
    if (!userId || (actor?.role !== 'ADMIN' && userId !== instructorId)) {
      throw new ServiceError(403, {
        success: false,
        message: 'Bạn không có quyền xem thử bản nháp này',
      });
    }
  }

  const courseData =
    isDraftPreview && course.draftData
      ? {
          ...course.toObject(),
          ...(course.draftData as Record<string, unknown>),
        }
      : course.toObject();

  // Trang công khai/phòng học không nhận các chương, bài học hoặc quiz đã ẩn.
  // Bản xem thử của giảng viên vẫn giữ nguyên toàn bộ cấu trúc để quản lý.
  const publicCourseData = isDraftPreview
    ? courseData
    : {
        ...courseData,
        sections: Array.isArray(courseData.sections)
          ? courseData.sections
              .filter((section: { isHidden?: boolean }) => !section.isHidden)
              .map((section: { lectures?: unknown[] }) => ({
                ...section,
                lectures: Array.isArray(section.lectures)
                  ? section.lectures.filter(
                      (lecture) =>
                        !(lecture as { isHidden?: boolean }).isHidden,
                    )
                  : [],
              }))
          : [],
      };

  return {
    success: true,
    data: publicCourseData,
  };
}

export async function getPublicInstructorCourses(
  params: Record<string, string | string[]>,
) {
  const instructorId = String(params.instructorId || '');
  if (!instructorId) {
    throw new ServiceError(400, {
      success: false,
      message: 'Thiếu mã giảng viên.',
    });
  }

  let instructor: any = null;
  if (mongoose.Types.ObjectId.isValid(instructorId)) {
    instructor = await User.findById(instructorId).select(
      '_id fullName name email avatarUrl avatar headline bio role createdAt',
    );
  }
  if (!instructor) {
    const escapedName = instructorId
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    instructor = await User.findOne({
      $or: [
        { fullName: { $regex: new RegExp(`^${escapedName}$`, 'i') } },
        { name: { $regex: new RegExp(`^${escapedName}$`, 'i') } },
      ],
    }).select(
      '_id fullName name email avatarUrl avatar headline bio role createdAt',
    );
  }

  // Tìm tất cả khóa học của giảng viên này (chỉ lấy PUBLISHED và chưa xóa)
  const targetId = instructor ? instructor._id : instructorId;
  const courses = await Course.find({
    $or: [{ instructorId: targetId }, { instructorId: String(targetId) }],
    status: 'PUBLISHED',
    isDeleted: false,
  })
    .populate('categoryId', 'name slug')
    .populate('skillIds', 'name slug')
    .populate('instructorId', 'fullName name avatarUrl email headline')
    .sort({ totalStudents: -1, createdAt: -1 });

  const totalStudents = courses.reduce(
    (sum, c) => sum + (c.totalStudents || 0),
    0,
  );
  const validRatings = courses
    .map((c) => c.averageRating)
    .filter((r): r is number => typeof r === 'number' && r > 0);
  const averageRating =
    validRatings.length > 0
      ? Number(
          (
            validRatings.reduce((a, b) => a + b, 0) / validRatings.length
          ).toFixed(1),
        )
      : 4.9;

  return {
    success: true,
    data: {
      instructor: instructor || {
        _id: targetId,
        fullName: 'Giảng viên Purrfect Academy',
        avatarUrl:
          'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=160&q=80',
        headline: 'Chuyên gia đào tạo & Cố vấn cấp cao tại Purrfect Academy',
        bio: 'Với nhiều năm kinh nghiệm thực chiến trong ngành, giảng viên mang đến những khóa học chất lượng cao, bài giảng trực quan và bám sát dự án thực tế.',
      },
      stats: {
        totalCourses: courses.length,
        totalStudents,
        averageRating,
      },
      courses,
    },
  };
}

export async function getCategories() {
  await seedCoursesIfEmpty();
  const categories = await Category.find().sort({ createdAt: 1 }).lean();

  const categoriesWithCount = await Promise.all(
    categories.map(async (cat) => {
      const courseCount = await Course.countDocuments({
        categoryId: cat._id,
        status: 'PUBLISHED',
        isDeleted: false,
      });
      return {
        ...cat,
        courseCount,
      };
    }),
  );

  return {
    success: true,
    data: categoriesWithCount,
  };
}

export async function resetAndSeedCourses() {
  await Course.deleteMany({});
  await Category.deleteMany({});
  await seedCoursesIfEmpty();

  return {
    success: true,
    message: 'Đã thiết lập lại dữ liệu khóa học mẫu thành công!',
  };
}

export async function getMyEnrolledCourses(actor: IUser | undefined) {
  const userId = actor?._id;
  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Vui lòng đăng nhập.',
    });
  }

  // 1. Tìm các đơn hàng của user có status: 'PAID' hoặc 'REFUND_PENDING'
  const orders = await Order.find({
    userId,
    status: { $in: ['PAID', 'REFUND_PENDING'] },
  }).sort({ createdAt: -1 });

  // 2. Tìm các tương tác ENROLL (khóa học miễn phí ghi danh trực tiếp)
  const enrollInteractions = await UserInteraction.find({
    userId,
    actionType: 'ENROLL',
  }).sort({ createdAt: -1 });

  // Tổng hợp danh sách courseId duy nhất
  const courseOrderMap = new Map<
    string,
    { status: string; enrolledAt: Date; isManualEnrollment?: boolean }
  >();
  orders.forEach((o) => {
    const cId = o.courseId?.toString();
    if (cId && !courseOrderMap.has(cId)) {
      courseOrderMap.set(cId, {
        status: o.status,
        enrolledAt: o.createdAt,
        isManualEnrollment: Boolean(o.isManualEnrollment),
      });
    }
  });

  enrollInteractions.forEach((ei) => {
    const cId = ei.courseId?.toString();
    if (cId && !courseOrderMap.has(cId)) {
      courseOrderMap.set(cId, {
        status: 'PAID',
        enrolledAt: ei.createdAt,
        isManualEnrollment: Boolean((ei.metadata as any)?.enrolledBy),
      });
    }
  });

  const courseIds = Array.from(courseOrderMap.keys()).filter((id) =>
    mongoose.Types.ObjectId.isValid(id),
  );

  // 3. Lấy thông tin chi tiết các khóa học
  const courses = await Course.find({ _id: { $in: courseIds } })
    .populate('instructorId', 'fullName avatarUrl email')
    .populate('categoryId', 'name slug')
    .lean();

  // 4 & 5. Tính toán tiến độ từng khóa học nhất quán qua computeCourseProgress
  const result = await Promise.all(
    courses.map(async (course: any) => {
      const cId = course._id.toString();
      const orderInfo = courseOrderMap.get(cId) || {
        status: 'PAID',
        enrolledAt: course.createdAt,
        isManualEnrollment: false,
      };

      const progress = await computeCourseProgress(
        userId.toString(),
        course,
        orderInfo.enrolledAt,
      );
      const totalLectures = progress.totalLectures || 1;

      return {
        _id: course._id,
        title: course.title,
        slug: course.slug,
        thumbnailUrl: course.thumbnailUrl,
        instructor: course.instructorId,
        category: course.categoryId,
        level: course.level,
        durationText: course.durationText,
        enrolledAt: orderInfo.enrolledAt,
        accessStatus: orderInfo.status, // 'PAID' or 'REFUND_PENDING'
        isManualEnrollment: Boolean(orderInfo.isManualEnrollment),
        totalLectures,
        completedLectures: progress.completedCount,
        progressPercent: progress.progressPercent,
        isCompleted: progress.isCompleted100,
      };
    }),
  );

  // Sắp xếp theo ngày đăng ký mới nhất lên đầu
  result.sort(
    (a: any, b: any) =>
      new Date(b.enrolledAt).getTime() - new Date(a.enrolledAt).getTime(),
  );

  return { success: true, courses: result };
}

export const invalidateHomeCourseListsCache = async (): Promise<void> => {
  await deleteRedisKey(HOME_COURSE_LISTS_CACHE_KEY);
};
