export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedCourses?: ChatSuggestedCourse[];
  sources?: RagSourceItem[];
  timestamp: Date;
}

export interface RagSourceItem {
  title: string;
  sourceType:
    | 'POLICY'
    | 'CATEGORY'
    | 'COURSE_OVERVIEW'
    | 'COURSE_SYLLABUS'
    | 'LECTURE_TRANSCRIPT';
  courseSlug?: string;
  score: number;
}

export interface ChatSuggestedCourse {
  _id: string;
  title: string;
  slug: string;
  price: number;
  discountPrice?: number;
  thumbnailUrl?: string;
  averageRating?: number;
  level?: string;
}

export interface AiQuotaInfo {
  used: number;
  limit: number | null;
  remaining: number | null;
  unlimited?: boolean;
  periodKey?: string;
  monthYear?: string;
  subjectType?: 'USER' | 'GUEST';
}

export interface AiChatApiResponse {
  success: boolean;
  code?: string;
  message?: string;
  data?: {
    message: string;
    suggestedCourses: ChatSuggestedCourse[];
    sources?: RagSourceItem[];
    ragMode?: string;
    quota?: AiQuotaInfo | null;
  };
  fallback?: {
    faqUrl: string;
    coursesUrl: string;
    supportEmail: string;
  };
  quota?: AiQuotaInfo | null;
}
