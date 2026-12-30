import mongoose from 'mongoose';

import { Category } from '../models/Category';

import { Skill } from '../models/Skill';
import { Course } from '../models/Course';

import { OnboardingSurvey } from '../models/OnboardingSurvey';

import { User } from '../models/User';

import type { IUser } from '../models/User';
import { ServiceError } from '../utils/ServiceError';
import { seedCoursesIfEmpty } from './courseService';

// Dữ liệu kỹ năng mẫu theo từng danh mục
const initialSkillsByCategory: Record<string, string[]> = {
  'digital-skills': [
    'Tin học văn phòng (Word, Excel, PowerPoint)',
    'Phân tích dữ liệu với Excel nâng cao',
    'Google Workspace & Tự động hóa công việc',
    'An toàn thông tin & Bảo mật dữ liệu cá nhân',
    'Kỹ năng làm việc từ xa & Quản lý thời gian',
  ],
  development: [
    'Lập trình Web Frontend (React, Next.js, TypeScript)',
    'Lập trình Web Backend (Node.js, Express, NestJS)',
    'Lập trình Python & Tự động hóa',
    'Lập trình ứng dụng di động (Flutter, React Native)',
    'Cơ sở dữ liệu & SQL/NoSQL (MongoDB, PostgreSQL)',
    'DevOps, Docker & Cloud Architecture',
  ],
  design: [
    'Thiết kế giao diện UI/UX (Figma)',
    'Tư duy thiết kế trải nghiệm người dùng (UX Research)',
    'Thiết kế đồ họa & Visual Branding (Photoshop, AI)',
    'Biên tập video & Animation (Premiere, After Effects)',
    'Thiết kế 3D cơ bản (Blender)',
  ],
  business: [
    'Digital Marketing & Social Media Advertising',
    'SEO & Chiến lược tiếp thị nội dung (Content Strategy)',
    'Quản lý dự án theo mô hình Agile / Scrum',
    'Khởi nghiệp & Xây dựng mô hình kinh doanh',
    'Kỹ năng lãnh đạo & Đàm phán kinh doanh',
    'Phân tích tài chính & Đầu tư',
  ],
  'ai-data': [
    'ChatGPT, Claude & Prompt Engineering chuyên sâu',
    'Machine Learning cơ bản đến nâng cao',
    'Deep Learning & Thị giác máy tính (Computer Vision)',
    'Khoa học dữ liệu (Data Science) với Python & Pandas',
    'Xây dựng AI Agents với LangChain & RAG',
    'Trực quan hóa dữ liệu với Power BI & Tableau',
  ],
  languages: [
    'Tiếng Anh giao tiếp công sở & phản xạ đột phá',
    'Luyện thi IELTS 4 kỹ năng (Listening, Speaking, Reading, Writing)',
    'Tiếng Nhật ứng dụng cho người đi làm (JLPT N5 - N3)',
    'Tiếng Trung thương mại & giao tiếp thực chiến',
    'Kỹ năng thuyết trình & đàm phán tự tin trước đám đông',
  ],
  finance: [
    'Quản lý tài chính cá nhân & Kế hoạch tự do tài chính',
    'Đầu tư chứng khoán thực chiến & Phân tích kỹ thuật',
    'Đọc hiểu & Phân tích báo cáo tài chính doanh nghiệp',
    'Quản trị danh mục đầu tư & Quản lý rủi ro',
    'Tư duy tích lũy & Tạo lập thu nhập thụ động',
  ],
  'health-wellness': [
    'Dinh dưỡng học ứng dụng & Chế độ ăn lành mạnh (Eat Clean)',
    'Yoga phục hồi cổ vai gáy & Cột sống cho dân văn phòng',
    'Rèn luyện thể lực & Tập luyện kháng lực tại nhà',
    'Thiền định chánh niệm & Quản trị cảm xúc / Giảm stress',
    'Chăm sóc giấc ngủ & Tối ưu năng lượng sống',
  ],
};

// Hàm seed skills tự động nếu chưa có
export const seedSkillsIfEmpty = async () => {
  try {
    await seedCoursesIfEmpty();
    const categories = await Category.find();

    for (const cat of categories) {
      const existingCount = await Skill.countDocuments({ categoryId: cat._id });
      if (existingCount > 0) continue;

      const skillNames = initialSkillsByCategory[cat.slug] || [];
      if (skillNames.length === 0) continue;

      for (const name of skillNames) {
        const slug = name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');

        await Skill.create({
          name,
          slug: `${slug}-${cat._id.toString().slice(-4)}`,
          categoryId: cat._id,
        });
      }
    }
  } catch (err) {
    console.error('[Onboarding] Lỗi khi seed skills:', err);
  }
};

// Đồng bộ skill do giảng viên nhập trong khóa học vào dữ liệu onboarding.
const syncInstructorSkillsToOnboarding = async () => {
  const courses = await Course.find({
    categoryId: { $ne: null },
  })
    .select('categoryId skillNames')
    .lean();

  const draftCourses = await Course.find({
    categoryId: { $ne: null },
    draftData: { $exists: true },
  })
    .select('categoryId draftData')
    .lean();

  for (const course of [...courses, ...draftCourses]) {
    const data = (course as any).draftData || course;
    if (!course.categoryId || !Array.isArray(data.skillNames)) continue;
    for (const rawName of data.skillNames) {
      const name = String(rawName || '').trim();
      if (!name) continue;
      const slug = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      await Skill.findOneAndUpdate(
        {
          categoryId: course.categoryId,
          name: {
            $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
            $options: 'i',
          },
        },
        {
          $setOnInsert: {
            slug: `${slug || 'skill'}-${String(course.categoryId).slice(-6)}`,
          },
        },
        { upsert: true },
      );
    }
  }
};
export async function getOnboardingData() {
  await seedSkillsIfEmpty();
  // Lỗi đồng bộ skill không được làm hỏng toàn bộ API onboarding.
  try {
    await syncInstructorSkillsToOnboarding();
  } catch (err) {
    console.error('[Onboarding] Lỗi đồng bộ skill từ khóa học:', err);
  }

  const categories = await Category.find().sort({ createdAt: 1 }).lean();
  const skills = await Skill.find().lean();
  const courses = await Course.find({ categoryId: { $ne: null } })
    .select('categoryId skillNames draftData')
    .lean();

  const directCourseSkills = new Map<
    string,
    { id: string; name: string; slug: string; categoryId: string }
  >();
  for (const course of courses) {
    const data = (course as any).draftData || course;
    const categoryId = String(course.categoryId || '');
    if (!categoryId || !Array.isArray(data.skillNames)) continue;
    for (const rawName of data.skillNames) {
      const name = String(rawName || '').trim();
      if (!name) continue;
      const slug = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const key = `${categoryId}:${name.toLowerCase()}`;
      directCourseSkills.set(key, {
        id: `course-skill-${categoryId}-${slug}`,
        name,
        slug,
        categoryId,
      });
    }
  }

  // Map skills grouped by categoryId
  const skillsWithCategory = skills.map((s) => ({
    id: s._id.toString(),
    name: s.name,
    slug: s.slug,
    categoryId: s.categoryId.toString(),
  }));

  return {
    success: true,
    categories: categories.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      slug: c.slug,
      description: c.description || '',
    })),
    skills: [
      ...skillsWithCategory.filter((skill) => skill.id && skill.name),
      ...[...directCourseSkills.values()].filter(
        (courseSkill) =>
          !skillsWithCategory.some(
            (skill) =>
              skill.categoryId === courseSkill.categoryId &&
              String(skill.name || '').toLowerCase() ===
                courseSkill.name.toLowerCase(),
          ),
      ),
    ],
  };
}

export async function saveOnboardingSurvey(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  const userId = actor?._id;
  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Bạn chưa đăng nhập',
    });
  }

  const { primaryGoal, interestedCategoryIds, interestedSkillIds, skillLevel } =
    input;

  if (!primaryGoal) {
    throw new ServiceError(400, {
      success: false,
      message: 'Vui lòng chọn mục tiêu học tập chính của bạn',
    });
  }

  // Convert string ids to ObjectIds safely if valid
  const validCatIds = (interestedCategoryIds || [])
    .filter((id: string) => mongoose.Types.ObjectId.isValid(id))
    .map((id: string) => new mongoose.Types.ObjectId(id));

  const validSkillIds = (interestedSkillIds || [])
    .filter((id: string) => mongoose.Types.ObjectId.isValid(id))
    .map((id: string) => new mongoose.Types.ObjectId(id));

  // Update or create survey
  const survey = await OnboardingSurvey.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    {
      primaryGoal,
      interestedCategoryIds: validCatIds,
      interestedSkillIds: validSkillIds,
      skillLevel: skillLevel || 'Beginner',
      completedAt: new Date(),
    },
    { upsert: true, new: true },
  );

  const savedCategories = await Category.find({
    _id: { $in: validCatIds },
  })
    .select('_id name slug')
    .lean();
  console.info('[Onboarding] Saved survey', {
    userId: String(userId),
    categoryIds: validCatIds.map(String),
    categories: savedCategories.map((category) => ({
      id: String(category._id),
      name: category.name,
      slug: category.slug,
    })),
    skillIds: validSkillIds.map(String),
    skillLevel: skillLevel || 'Beginner',
  });

  // Cập nhật trạng thái người dùng đã hoàn thành onboarding
  await User.findByIdAndUpdate(userId, { onboardingCompleted: true });

  return {
    success: true,
    message: 'Khảo sát định hướng onboarding đã được lưu thành công!',
    survey,
  };
}

export async function getUserOnboarding(actor: IUser | undefined) {
  const userId = actor?._id;
  if (!userId) {
    throw new ServiceError(401, {
      success: false,
      message: 'Bạn chưa đăng nhập',
    });
  }

  const survey = await OnboardingSurvey.findOne({
    userId: new mongoose.Types.ObjectId(userId),
  })
    .populate('interestedCategoryIds', 'name slug')
    .populate('interestedSkillIds', 'name slug')
    .lean();

  return {
    success: true,
    survey: survey || null,
  };
}
