import { useEffect, useState, type FC } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { IconlyDiscovery } from './Onboarding/IconlyIcons';

export const Hero: FC = () => {
  const { user, isAuthenticated, navigate } = useAuth();
  const { language } = useLanguage();
  const [bookOpen, setBookOpen] = useState(false);
  const displayName =
    user?.fullName?.trim() || (language === 'vi' ? 'bạn' : 'there');
  const needsOnboarding = Boolean(
    isAuthenticated && user && !user.onboardingCompleted,
  );

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setBookOpen(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <section className="hero-section book-hero-section">
      <div className={`learning-book ${bookOpen ? 'is-open' : ''}`}>
        <div className="book-spine" aria-hidden="true" />

        <article className="book-page book-page-left">
          <span className="book-page-number">01</span>
          <div className="book-left-copy">
            <h1>
              {language === 'vi' ? 'Chào mừng trở lại,' : 'Welcome back,'}
              <strong>{displayName}.</strong>
            </h1>
          </div>
          <span className="book-mark" aria-hidden="true" />
        </article>

        <article className="book-page book-page-right">
          <span className="book-page-number">02</span>
          {isAuthenticated ? (
            needsOnboarding ? (
              <div className="book-action-copy">
                <h2>
                  {language === 'vi'
                    ? 'Cùng tìm đúng hướng đi của bạn.'
                    : 'Let’s find the path that fits you.'}
                </h2>
                <p>
                  {language === 'vi'
                    ? 'Dành một phút hoàn tất định hướng để nhận gợi ý khóa học phù hợp.'
                    : 'Take a minute to finish your preferences and get relevant course suggestions.'}
                </p>
                <button
                  type="button"
                  className="book-primary-action"
                  onClick={() => navigate('/onboarding')}
                >
                  <IconlyDiscovery size={17} color="#ffffff" />
                  {language === 'vi' ? 'Bắt đầu định hướng' : 'Start your path'}
                </button>
              </div>
            ) : (
              <div className="book-action-copy">
                <h2>
                  {language === 'vi'
                    ? 'Bạn muốn học gì hôm nay?'
                    : 'What would you like to learn today?'}
                </h2>
              </div>
            )
          ) : (
            <div className="book-action-copy">
              <h2>
                {language === 'vi'
                  ? 'Một cuốn sách mới đang chờ bạn.'
                  : 'A new book is waiting for you.'}
              </h2>
              <p>
                {language === 'vi'
                  ? 'Đăng nhập để lưu tiến độ và xây dựng lộ trình học riêng.'
                  : 'Sign in to save your progress and build a path of your own.'}
              </p>
              <button
                type="button"
                className="book-primary-action"
                onClick={() => navigate('/login')}
              >
                {language === 'vi'
                  ? 'Đăng nhập để bắt đầu'
                  : 'Sign in to begin'}
              </button>
            </div>
          )}
        </article>
      </div>
    </section>
  );
};
