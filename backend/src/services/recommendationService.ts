import mongoose from 'mongoose';
import { Course, ICourse } from '../models/Course';
import { Category } from '../models/Category';
import { OnboardingSurvey } from '../models/OnboardingSurvey';
import { Skill } from '../models/Skill';
import { UserInteraction, InteractionType } from '../models/UserInteraction';

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';

const INTERACTION_WEIGHTS: Record<InteractionType, number> = {
  SEARCH: 0.5,
  VIEW: 1.0,
  CART: 2.0,
  PLAYLIST: 2.5,
  ENROLL: 3.0,
  PROGRESS: 3.5,
  RATING: 4.5,
};

export async function recordInteraction(data: {
  userId: string | mongoose.Types.ObjectId;
  courseId?: string | mongoose.Types.ObjectId | null;
  actionType: InteractionType;
  searchKeyword?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    const weight = INTERACTION_WEIGHTS[data.actionType] || 1.0;
    await UserInteraction.create({
      userId: new mongoose.Types.ObjectId(data.userId.toString()),
      courseId: data.courseId
        ? new mongoose.Types.ObjectId(data.courseId.toString())
        : null,
      actionType: data.actionType,
      searchKeyword: data.searchKeyword ? data.searchKeyword.trim() : '',
      weightScore: weight,
      metadata: data.metadata || {},
    });
  } catch (err) {
    console.error('[RecommendationService] recordInteraction error:', err);
  }
}

function normalizeLevel(
  levelStr?: string,
): 'Beginner' | 'Intermediate' | 'Advanced' {
  if (!levelStr) return 'Beginner';
  const lower = levelStr.toLowerCase();
  if (lower.includes('inter') || lower.includes('trung')) return 'Intermediate';
  if (lower.includes('adv') || lower.includes('cao')) return 'Advanced';
  return 'Beginner';
}

async function callPythonAIService(
  payload: Record<string, unknown>,
): Promise<string[] | null> {
  try {
    const controller = new AbortController();
    // Recommendation includes the full course catalog and interaction history;
    // 1.5s caused the service to fall back to the generic "for you" list before
    // it could recalculate a newly saved onboarding profile.
    const timeout = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(`${AI_SERVICE_URL}/api/v1/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      if (data.success && Array.isArray(data.recommended_course_ids)) {
        return data.recommended_course_ids;
      }
    }
  } catch {
    // Fallback to local matching
  }
  return null;
}

export async function getPersonalizedRecommendations(
  userId: string,
  limit = 8,
): Promise<ICourse[]> {
  try {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const survey = await OnboardingSurvey.findOne({ userId: userObjectId });

    const recentInteractions = await UserInteraction.find({
      userId: userObjectId,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const enrolledCourseIds = new Set<string>();
    const searchKeywords: string[] = [];

    for (const item of recentInteractions) {
      if (item.actionType === 'ENROLL' && item.courseId) {
        enrolledCourseIds.add(item.courseId.toString());
      }
      if (item.actionType === 'SEARCH' && item.searchKeyword) {
        searchKeywords.push(item.searchKeyword.toLowerCase());
      }
    }

    const allCourses = await Course.find({
      status: 'PUBLISHED',
      isDeleted: false,
    })
      .populate('categoryId', 'name slug')
      .populate('skillIds', 'name slug')
      .lean();

    const candidates = allCourses.filter(
      (c) => !enrolledCourseIds.has(c._id.toString()),
    );

    if (candidates.length === 0) {
      return [];
    }

    if (
      !survey &&
      recentInteractions.length === 0 &&
      searchKeywords.length === 0
    ) {
      return (await Course.find({
        status: 'PUBLISHED',
        isDeleted: false,
        isForYou: true,
      })
        .populate('categoryId', 'name slug')
        .sort({ averageRating: -1, totalStudents: -1 })
        .limit(limit)
        .lean()) as unknown as ICourse[];
    }

    const [onboardingCategories, onboardingSkills, platformInteractions] =
      await Promise.all([
        survey
          ? Category.find({
              _id: { $in: survey.interestedCategoryIds || [] },
            })
              .select('slug')
              .lean()
          : Promise.resolve([]),
        survey
          ? Skill.find({ _id: { $in: survey.interestedSkillIds || [] } })
              .select('slug')
              .lean()
          : Promise.resolve([]),
        // SVD phải học từ hành vi cộng dồn của nhiều học viên, không chỉ
        // 30 tương tác của người đang mở trang chủ.
        UserInteraction.find({ courseId: { $ne: null } })
          .sort({ createdAt: -1 })
          .limit(5000)
          .lean(),
      ]);

    console.info('[Recommendation] Input profile', {
      userId,
      categoryIds: (survey?.interestedCategoryIds || []).map(String),
      categorySlugs: onboardingCategories.map((category) =>
        String(category.slug),
      ),
      skillSlugs: onboardingSkills.map((skill) => String(skill.slug)),
      courseCount: allCourses.length,
    });

    const pythonPayload = {
      user_id: userId,
      onboarding: survey
        ? {
            primary_goal: survey.primaryGoal || '',
            category_slugs: onboardingCategories.map((category) =>
              String(category.slug),
            ),
            skill_slugs: onboardingSkills.map((skill) => String(skill.slug)),
            skill_level: survey.skillLevel || 'Beginner',
          }
        : null,
      search_keywords: searchKeywords,
      enrolled_courses: Array.from(enrolledCourseIds).map((id) => ({
        course_id: id,
        progress_percent: 0,
      })),
      all_courses: allCourses.map((c) => ({
        course_id: c._id.toString(),
        title: c.title,
        title_en: c.titleEn || c.title,
        short_description: c.shortDescription || '',
        short_description_en: c.shortDescriptionEn || c.shortDescription || '',
        category_slug: (c.categoryId as { slug?: string } | null)?.slug || '',
        skill_slugs: Array.isArray(c.skillIds)
          ? (c.skillIds as Array<{ slug?: string; name?: string }>).map(
              (s) => s.slug || s.name || String(s),
            )
          : [],
        level: c.level || 'Beginner',
        average_rating: c.averageRating || 5.0,
        total_students: c.totalStudents || 0,
      })),
      interactions: platformInteractions.map((i) => ({
        userId: i.userId.toString(),
        courseId: i.courseId!.toString(),
        rating: i.weightScore || 1.0,
      })),
      limit,
    };

    // Map ObjectId onboarding sang slug trước khi gọi AI service để TF-IDF và
    // SVD có thể chạy cho cả học viên đã hoàn thành khảo sát.
    const pythonRecommendedIds = await callPythonAIService(pythonPayload);
    if (pythonRecommendedIds && pythonRecommendedIds.length > 0) {
      const courseMap = new Map(allCourses.map((c) => [c._id.toString(), c]));
      const recommended = pythonRecommendedIds
        .map((id) => courseMap.get(id))
        .filter(Boolean) as unknown as ICourse[];
      if (recommended.length > 0) {
        console.info('[Recommendation] AI result', {
          userId,
          recommended: recommended.map((course) => ({
            title: course.title,
            category: (course.categoryId as { slug?: string } | null)?.slug,
          })),
        });
        return recommended;
      }
    }

    const userCategoryIds = new Set(
      (survey?.interestedCategoryIds || []).map((id) => id.toString()),
    );
    const userSkillIds = new Set(
      (survey?.interestedSkillIds || []).map((id) => id.toString()),
    );
    const userLevel = normalizeLevel(survey?.skillLevel);

    const scoredCourses = candidates.map((course) => {
      let score = 0;

      const catObj = course.categoryId as { _id?: unknown } | null;
      const courseCatId = catObj
        ? catObj._id
          ? String(catObj._id)
          : String(course.categoryId)
        : '';
      if (courseCatId && userCategoryIds.has(courseCatId)) {
        score += 0.4;
      }

      const courseSkillList = Array.isArray(course.skillIds)
        ? course.skillIds
        : [];
      if (courseSkillList.length > 0 && userSkillIds.size > 0) {
        const matchedSkills = courseSkillList.filter((s: unknown) => {
          const item = s as { _id?: unknown } | null;
          const sId = item?._id ? String(item._id) : s ? String(s) : '';
          return Boolean(sId && userSkillIds.has(sId));
        });
        score += 0.3 * (matchedSkills.length / courseSkillList.length);
      }

      const courseLevel = normalizeLevel(course.level);
      if (courseLevel === userLevel) {
        score += 0.2;
      } else if (
        (userLevel === 'Beginner' && courseLevel === 'Intermediate') ||
        (userLevel === 'Intermediate' && courseLevel === 'Advanced')
      ) {
        score += 0.08;
      }

      if (searchKeywords.length > 0) {
        const textCorpus = `${course.title} ${course.titleEn || ''} ${
          course.shortDescription
        } ${course.shortDescriptionEn || ''}`.toLowerCase();
        for (const kw of searchKeywords) {
          if (textCorpus.includes(kw)) {
            score += 0.1;
            break;
          }
        }
      }

      score += ((course.averageRating || 5.0) / 5.0) * 0.05;

      return {
        course,
        score,
      };
    });

    scoredCourses.sort((a, b) => b.score - a.score);
    return scoredCourses
      .slice(0, limit)
      .map((item) => item.course as unknown as ICourse);
  } catch (err) {
    console.error(
      '[RecommendationService] getPersonalizedRecommendations error:',
      err,
    );
    return (await Course.find({
      status: 'PUBLISHED',
      isDeleted: false,
      isForYou: true,
    })
      .populate('categoryId', 'name slug')
      .sort({ createdAt: 1 })
      .limit(limit)
      .lean()) as unknown as ICourse[];
  }
}
