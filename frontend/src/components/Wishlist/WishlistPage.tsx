import React from 'react';
import { useCartWishlist } from '../../context/CartWishlistContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { IconlyHeart } from '../Onboarding/IconlyIcons';
import { CourseCard } from '../Courses/CourseCard';
import './WishlistPage.css';

export const WishlistPage: React.FC = () => {
  const { wishlistItems, wishlistCount } = useCartWishlist();
  const { navigate } = useAuth();
  const { language } = useLanguage();

  const handleGoToCourse = (slug: string) => {
    navigate(`/courses/${slug}`);
  };

  return (
    <div className="wishlist-page-wrapper">
      <div className="wishlist-page-container">
        {/* Breadcrumb */}
        <nav className="wishlist-breadcrumb" aria-label="Breadcrumb">
          <span
            className="wishlist-breadcrumb-link"
            onClick={() => navigate('/')}
          >
            {language === 'vi' ? 'Trang chủ' : 'Home'}
          </span>
          <span className="wishlist-breadcrumb-separator">/</span>
          <span className="wishlist-breadcrumb-current">
            {language === 'vi' ? 'Khóa học yêu thích' : 'My Wishlist'}
          </span>
        </nav>

        {/* Page Header */}
        <header className="wishlist-page-header">
          <div className="wishlist-page-title-group">
            <h1 className="wishlist-page-title">
              {language === 'vi' ? 'Khóa học yêu thích' : 'My Wishlist'}
            </h1>
            <span className="wishlist-page-count-badge">
              {wishlistCount} {language === 'vi' ? 'khóa học' : 'courses'}
            </span>
          </div>
        </header>

        {wishlistItems.length === 0 ? (
          <div className="wishlist-page-empty-state">
            <div className="wishlist-page-empty-icon-circle">
              <IconlyHeart size={56} color="#e11d48" />
            </div>
            <h2>
              {language === 'vi'
                ? 'Chưa có khóa học yêu thích nào'
                : 'Your wishlist is empty'}
            </h2>
            <p>
              {language === 'vi'
                ? 'Nhấn biểu tượng trái tim ở bất kỳ khóa học nào bạn quan tâm để lưu vào danh sách và tiện theo dõi học tập sau này!'
                : 'Click the heart icon on any course you find interesting to save it to your wishlist!'}
            </p>
            <button
              type="button"
              className="wishlist-page-explore-btn"
              onClick={() => navigate('/')}
            >
              {language === 'vi'
                ? 'Khám phá khóa học ngay'
                : 'Browse Courses Now'}
            </button>
          </div>
        ) : (
          <div className="wishlist-page-grid">
            {wishlistItems.map((item) => {
              const c = item.courseId;
              if (!c) return null;
              return (
                <CourseCard
                  key={item._id || c._id}
                  course={c}
                  onClick={() => handleGoToCourse(c.slug)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default WishlistPage;
