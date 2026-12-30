import type { HomeCoursesData, Course, Category } from '../types/course';
import { getAccessToken } from './authApi';
import { parseJsonSafe } from '../utils/api';

const API_BASE = '/api/courses';

export const defaultCategories: Category[] = [
  {
    name: 'Kỹ năng số',
    slug: 'digital-skills',
    description: 'Tin học, tự động hóa & kỹ năng hiện đại',
    courseCount: 12,
  },
  {
    name: 'Lập trình & Phát triển',
    slug: 'development',
    description: 'Web, Mobile, Backend & Cloud Architecture',
    courseCount: 16,
  },
  {
    name: 'Thiết kế & Sáng tạo',
    slug: 'design',
    description: 'UI/UX, Đồ họa & Visual Storytelling',
    courseCount: 13,
  },
  {
    name: 'Kinh doanh & Quản trị',
    slug: 'business',
    description: 'Khởi nghiệp, Marketing & Quản trị',
    courseCount: 13,
  },
  {
    name: 'Trí tuệ nhân tạo & Dữ liệu',
    slug: 'ai-data',
    description: 'AI, LLMs, Machine Learning & Data Science',
    courseCount: 13,
  },
  {
    name: 'Ngoại ngữ & Giao tiếp',
    slug: 'languages',
    description: 'Tiếng Anh giao tiếp, IELTS, tiếng Trung, tiếng Nhật',
    courseCount: 14,
  },
  {
    name: 'Tài chính & Đầu tư',
    slug: 'finance',
    description: 'Quản lý tài chính cá nhân, chứng khoán & đầu tư',
    courseCount: 14,
  },
  {
    name: 'Sức khỏe & Đời sống',
    slug: 'health-wellness',
    description: 'Dinh dưỡng Eat Clean, Yoga trị liệu & thiền chánh niệm',
    courseCount: 14,
  },
  {
    name: 'TEST',
    slug: 'test-1',
    description: 'Danh mục kiểm thử hệ thống',
    courseCount: 1,
  },
];

let cachedCategories: Category[] | null = null;

/**
 * Lấy danh sách danh mục (categories) của nền tảng
 */
export const fetchCategories = async (
  forceRefresh = false,
): Promise<Category[]> => {
  if (cachedCategories && cachedCategories.length > 0 && !forceRefresh) {
    return cachedCategories;
  }
  try {
    let res = await fetch('/api/categories');
    if (!res.ok) {
      res = await fetch(`${API_BASE}/categories`);
    }
    if (!res.ok) throw new Error('Không thể tải danh mục');
    const json = await parseJsonSafe<{
      success?: boolean;
      data?: Category[];
    }>(res, 'Không thể tải danh mục');
    if (json.success && Array.isArray(json.data) && json.data.length > 0) {
      cachedCategories = json.data;
      return json.data;
    }
    return cachedCategories || defaultCategories;
  } catch {
    return cachedCategories || defaultCategories;
  }
};

export interface FetchCoursesParams {
  category?: string;
  search?: string;
  sort?:
    'relevance' | 'newest' | 'popular' | 'rating' | 'price-low' | 'price-high';
  page?: number;
  limit?: number;
}

export interface FetchCoursesResponse {
  courses: Course[];
  total: number;
  page: number;
  totalPages: number;
}

export const fetchCourses = async (
  params: FetchCoursesParams = {},
): Promise<FetchCoursesResponse> => {
  const query = new URLSearchParams();
  if (params.category) query.append('category', params.category);
  if (params.search) query.append('search', params.search);
  if (params.sort) query.append('sort', params.sort);
  if (params.page) query.append('page', String(params.page));
  if (params.limit) query.append('limit', String(params.limit));

  try {
    const res = await fetch(`${API_BASE}?${query.toString()}`);
    if (res.ok) {
      const json = await parseJsonSafe<{
        success?: boolean;
        data?: FetchCoursesResponse;
      }>(res, 'Không thể tải danh sách khóa học');
      if (json.success && json.data) {
        return json.data;
      }
    }
  } catch (err) {
    console.error('[courseApi] fetchCourses error:', err);
  }

  // Fallback
  return {
    courses: [],
    total: 0,
    page: 1,
    totalPages: 0,
  };
};

export const fetchHomeCourses = async (
  tokenOverride?: string,
): Promise<HomeCoursesData> => {
  try {
    // AuthContext can briefly hold an old token after onboarding/login refresh.
    // Use the current storage token first so /courses/home is authenticated as
    // the same user who just saved the survey.
    const token = getAccessToken() || tokenOverride;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const refreshQuery = token ? `?recommendationRefresh=${Date.now()}` : '';
    console.info('[HomeCourses] Fetching homepage', {
      authenticated: Boolean(token),
      url: `${API_BASE}/home${refreshQuery}`,
    });
    const res = await fetch(`${API_BASE}/home${refreshQuery}`, {
      headers,
      credentials: 'include',
      cache: 'no-store',
    });

    if (!res.ok) {
      throw new Error(`Lỗi kết nối máy chủ (${res.status})`);
    }

    const data = await parseJsonSafe<{
      success?: boolean;
      data?: HomeCoursesData;
      message?: string;
    }>(res, 'Không thể tải dữ liệu khóa học');
    if (data.success && data.data) {
      return data.data;
    }

    throw new Error(data.message || 'Không thể tải dữ liệu khóa học');
  } catch (error) {
    console.error('[HomeCourses] Failed to load personalized courses:', error);
    throw error;
  }
};

export const recordCourseInteraction = async (data: {
  actionType: 'SEARCH' | 'VIEW' | 'CART' | 'ENROLL' | 'PROGRESS' | 'RATING';
  courseId?: string;
  searchKeyword?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> => {
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    await fetch(`${API_BASE}/interactions`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(data),
    });
  } catch {
    // Ignore interaction network failure
  }
};

/**
 * Lấy chi tiết khóa học theo slug
 */
export const fetchCourseBySlug = async (
  slug: string,
  options?: { previewDraft?: boolean },
): Promise<Course | null> => {
  try {
    const token = options?.previewDraft ? getAccessToken() : null;
    const query = options?.previewDraft ? '?preview=draft' : '';
    const res = await fetch(`${API_BASE}/${slug}${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (res.ok) {
      const json = await parseJsonSafe<{ success?: boolean; data?: Course }>(
        res,
        'Không thể tải chi tiết khóa học',
      );
      if (json.success && json.data) {
        return json.data;
      }
    }
  } catch {
    // Fallback if offline
  }

  const fallbacks = getFallbackCourses();
  const all = [
    ...fallbacks.forYou,
    ...fallbacks.bestSellers,
    ...fallbacks.newReleases,
  ];
  return all.find((c) => c.slug === slug || c._id === slug) || null;
};

// Dữ liệu dự phòng chuẩn đẹp (chính xác mẫu trong ảnh)
const getFallbackCourses = (): HomeCoursesData => ({
  forYou: [
    {
      _id: 'ads-1',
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
      totalStudents: 340,
      isForYou: true,
    },
    {
      _id: 'fullstack-1',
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
    },
    {
      _id: 'uiux-1',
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
    },
    {
      _id: 'genai-1',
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
    },
  ],
  bestSellers: [
    {
      _id: 'bs-1',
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
    },
    {
      _id: 'bs-2',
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
    },
    {
      _id: 'bs-3',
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
    },
    {
      _id: 'bs-4',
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
    },
  ],
  newReleases: [
    {
      _id: 'nr-1',
      title: 'Cloud Native & DevOps on Kubernetes & AWS',
      slug: 'cloud-native-devops-kubernetes-aws',
      shortDescription:
        'Triển khai CI/CD pipeline tự động hóa và kiến trúc vi dịch vụ.',
      thumbnailUrl:
        'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800&auto=format&fit=crop&q=80',
      badge: 'NEW',
      price: 2200000,
      discountPrice: 1800000,
      durationHours: 32,
      durationText: '32h',
      status: 'PUBLISHED',
      averageRating: 4.9,
      totalStudents: 180,
    },
    {
      _id: 'nr-2',
      title: 'Creative Direction & Visual Storytelling',
      slug: 'creative-direction-visual-storytelling',
      shortDescription:
        'Kể chuyện qua hình ảnh và định hướng phong cách sáng tạo đỉnh cao.',
      thumbnailUrl:
        'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800&auto=format&fit=crop&q=80',
      badge: 'NEW',
      price: 1400000,
      discountPrice: 1000000,
      durationHours: 16,
      durationText: '16h',
      status: 'PUBLISHED',
      averageRating: 4.8,
      totalStudents: 210,
    },
    {
      _id: 'nr-3',
      title: 'Next-Gen Cybersecurity & Ethical Hacking',
      slug: 'next-gen-cybersecurity-ethical-hacking',
      shortDescription:
        'Bảo mật hệ thống thông tin, phòng chống tấn công mạng thế hệ mới.',
      thumbnailUrl:
        'https://images.unsplash.com/photo-1563986768609-322da13575f3?w=800&auto=format&fit=crop&q=80',
      badge: 'NEW',
      price: 2000000,
      discountPrice: 1500000,
      durationHours: 30,
      durationText: '30h',
      status: 'PUBLISHED',
      averageRating: 4.8,
      totalStudents: 145,
    },
    {
      _id: 'nr-4',
      title: 'Startup Financial Modeling & Pitching for Investors',
      slug: 'startup-financial-modeling-pitching',
      shortDescription:
        'Lập mô hình tài chính và kỹ năng thuyết trình gọi vốn cho startup.',
      thumbnailUrl:
        'https://images.unsplash.com/photo-1551836022-d5d88e9218df?w=800&auto=format&fit=crop&q=80',
      badge: 'NEW',
      price: 1500000,
      discountPrice: 1200000,
      durationHours: 15,
      durationText: '15h',
      status: 'PUBLISHED',
      averageRating: 4.9,
      totalStudents: 95,
    },
  ],
});

export interface EnrolledCourseItem {
  _id: string;
  title: string;
  slug: string;
  thumbnailUrl?: string;
  instructor?: {
    _id: string;
    fullName: string;
    avatarUrl?: string;
    email: string;
  };
  category?: {
    _id: string;
    name: string;
    slug: string;
  };
  level?: string;
  durationText?: string;
  enrolledAt: string;
  accessStatus: 'PAID' | 'REFUND_PENDING';
  isManualEnrollment?: boolean;
  totalLectures: number;
  completedLectures: number;
  progressPercent: number;
  isCompleted: boolean;
}

export const fetchMyEnrolledCourses = async (): Promise<{
  success: boolean;
  courses: EnrolledCourseItem[];
}> => {
  const token = getAccessToken();
  const res = await fetch(`${API_BASE}/my-courses`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: 'include',
  });
  return parseJsonSafe<{ success: boolean; courses: EnrolledCourseItem[] }>(
    res,
    'Lỗi khi tải danh sách khóa học của tôi',
  );
};

export interface PublicInstructorProfileData {
  instructor: {
    _id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string;
    headline?: string;
    bio?: string;
  };
  stats: {
    totalCourses: number;
    totalStudents: number;
    averageRating: number;
  };
  courses: Course[];
}

export const fetchInstructorCourses = async (
  instructorId: string,
): Promise<PublicInstructorProfileData | null> => {
  try {
    const res = await fetch(
      `${API_BASE}/instructor/${encodeURIComponent(instructorId)}`,
    );
    if (!res.ok) return null;
    const json = await res.json();
    return json.data || null;
  } catch (err) {
    console.error('Lỗi khi fetch thông tin và khóa học của giảng viên:', err);
    return null;
  }
};
