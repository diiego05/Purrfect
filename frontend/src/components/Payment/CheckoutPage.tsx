import React, { useState, useEffect, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useCartWishlist } from '../../context/CartWishlistContext';
import { fetchCourseBySlug } from '../../services/courseApi';
import { paymentApi } from '../../services/paymentApi';
import { formatVND } from '../../utils/format';
import { toast } from '../../context/ToastContext';
import { IconlyClose } from '../Onboarding/IconlyIcons';
import type { Course } from '../../types/course';
import './CheckoutPage.css';

interface CheckoutPageProps {
  courseParam?: string;
}

export const CheckoutPage: React.FC<CheckoutPageProps> = ({ courseParam }) => {
  const { navigate, isAuthenticated, user, updateUser } = useAuth();
  const { t, language } = useLanguage();
  const {
    cartItems,
    totalAmount: cartTotalAmount,
    removeFromCart,
    refreshCart,
  } = useCartWishlist();

  const [course, setCourse] = useState<Course | null>(null);
  const [loadingCourse, setLoadingCourse] = useState<boolean>(
    Boolean(courseParam),
  );

  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    points?: number;
    code: string;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const selectedBank = '';
  const [paymentMethod, setPaymentMethod] = useState<'VNPAY' | 'PURR_POINTS'>(
    'VNPAY',
  );
  const [pointRate, setPointRate] = useState<number | null>(null);
  const [walletError, setWalletError] = useState(false);
  useEffect(() => {
    if (!user?.id || isSubmitting) return;
    let active = true;
    const refresh = () => {
      paymentApi
        .pointWallet()
        .then(({ balance, rate }) => {
          if (!active) return;
          updateUser({ purrPoints: balance });
          setPointRate(rate);
          setWalletError(false);
        })
        .catch(() => {
          if (active) setWalletError(true);
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, updateUser, isSubmitting]);

  // Khôi phục trạng thái nút thanh toán khi người dùng ấn nút Back trên trình duyệt quay lại từ VNPAY (bfcache)
  useEffect(() => {
    const handlePageShow = () => {
      setIsSubmitting(false);
    };

    window.addEventListener('pageshow', handlePageShow);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  // Load single course if param is provided
  useEffect(() => {
    let isMounted = true;
    if (courseParam) {
      fetchCourseBySlug(courseParam).then((data) => {
        if (isMounted) {
          setCourse(data);
          setLoadingCourse(false);
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [courseParam]);

  // Compute pricing
  const rawPrice = course
    ? course.discountPrice &&
      course.discountPrice > 0 &&
      course.discountPrice < course.price
      ? course.discountPrice
      : course.price
    : 0;

  const singlePrice =
    rawPrice > 0 && rawPrice < 1000
      ? Math.round((rawPrice * 10000) / 50000) * 50000
      : Math.round(rawPrice);
  const cartKey = JSON.stringify(cartItems.map((item) => item.courseId._id));
  const [cartQuote, setCartQuote] = useState<{
    key: string;
    amount: number;
    points: number;
  } | null>(null);
  useEffect(() => {
    if (courseParam || cartKey === '[]') return;
    let active = true;
    setAppliedCoupon(null);
    paymentApi
      .cart('quote', { courseIds: JSON.parse(cartKey) })
      .then((result) => {
        if (!active) return;
        if (result.success)
          setCartQuote({
            key: cartKey,
            amount: result.finalAmount,
            points: result.requiredPoints,
          });
        else setErrorMessage(result.message || 'Không thể tính tổng giỏ hàng.');
      })
      .catch(() => {
        if (active) setErrorMessage('Không thể tải giá giỏ hàng.');
      });
    return () => {
      active = false;
    };
  }, [courseParam, cartKey]);
  const originalPrice = course
    ? singlePrice
    : cartQuote?.key === cartKey
      ? cartQuote.amount
      : cartTotalAmount;

  const formatAmount = (amount: number) =>
    amount.toLocaleString('vi-VN') + ' ₫';
  const currentFinalAmount = appliedCoupon
    ? appliedCoupon.finalAmount
    : originalPrice;
  const requiredPoints = courseParam
    ? pointRate
      ? Math.ceil(currentFinalAmount / pointRate)
      : undefined
    : (appliedCoupon?.points ?? cartQuote?.points);
  const shortage = Math.max(0, (requiredPoints ?? 0) - (user?.purrPoints ?? 0));
  const belowVnpayMinimum =
    currentFinalAmount > 0 && currentFinalAmount < 10_000;
  const vnpayBlocked = paymentMethod === 'VNPAY' && belowVnpayMinimum;
  const pointsBlocked =
    isAuthenticated &&
    paymentMethod === 'PURR_POINTS' &&
    currentFinalAmount > 0 &&
    (walletError || !pointRate || shortage > 0);

  // Apply Coupon
  const handleApplyCoupon = async (e: FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;

    setIsCheckingCoupon(true);
    setAppliedCoupon(null);
    setCouponFeedback(null);

    const targetCourseId =
      course?._id || course?.id || cartItems[0]?.courseId?._id;
    if (!courseParam) {
      try {
        const result = await paymentApi.cart('quote', {
          courseIds: JSON.parse(cartKey),
          couponCode: couponCode.trim(),
        });
        if (result.success)
          setAppliedCoupon({
            points: result.requiredPoints,
            code: couponCode.trim(),
            discountAmount: result.discountAmount,
            finalAmount: result.finalAmount,
          });
        setCouponFeedback({
          type: result.success ? 'success' : 'error',
          message: result.message || 'Đã áp dụng mã giảm giá.',
        });
      } catch {
        setCouponFeedback({
          type: 'error',
          message: 'Không thể kiểm tra mã giảm giá.',
        });
      } finally {
        setIsCheckingCoupon(false);
      }
      return;
    }
    const res = await paymentApi.validateCoupon(
      couponCode.trim(),
      originalPrice,
      targetCourseId,
    );
    setIsCheckingCoupon(false);

    if (res.valid && res.finalAmount !== undefined) {
      setAppliedCoupon({
        code: res.coupon?.code || couponCode.trim().toUpperCase(),
        discountAmount: res.discountAmount || 0,
        finalAmount: res.finalAmount,
      });
      setCouponFeedback({
        type: 'success',
        message: `Áp dụng mã ${res.coupon?.code || couponCode} thành công! Giảm ${formatAmount(res.discountAmount || 0)}.`,
      });
    } else {
      setCouponFeedback({
        type: 'error',
        message: res.message || 'Mã giảm giá không hợp lệ hoặc đã hết hạn.',
      });
    }
  };

  // Submit payment: Chuyển hướng trực tiếp toàn trang sang Cổng VNPAY (không popup modal)
  const handleSubmitPayment = async () => {
    if (vnpayBlocked || pointsBlocked) return;
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }

    const targetCourseId =
      course?._id || course?.id || cartItems[0]?.courseId?._id;
    if (!targetCourseId) {
      setErrorMessage('Không tìm thấy thông tin khóa học để thanh toán.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      if (!courseParam) {
        const result = await paymentApi.cart('checkout', {
          courseIds: JSON.parse(cartKey),
          couponCode: appliedCoupon?.code,
          expectedAmount: currentFinalAmount,
          paymentMethod,
        });
        if (!result.success)
          throw new Error(result.message || 'Thanh toán không thành công.');
        if (result.paymentUrl) {
          window.location.href = result.paymentUrl;
          return;
        }
        if (result.balance !== undefined)
          updateUser({ purrPoints: result.balance });
        await refreshCart();
        toast.success('Đã mở quyền học cho các khóa đã mua.');
        navigate('/my-courses');
        return;
      }
      // 1. Khóa học miễn phí (hoặc coupon 100%)
      if (currentFinalAmount <= 0) {
        const res = await paymentApi.directCheckout({
          courseId: targetCourseId,
          couponCode: appliedCoupon?.code,
          paymentMethod: 'FREE',
        });
        if (res.success) {
          if (course?._id) removeFromCart(course._id);
          toast.success(res.message || 'Đăng ký khóa học miễn phí thành công!');
          navigate(`/learning/${course?.slug || targetCourseId}`);
        } else {
          setErrorMessage(res.message || 'Không thể đăng ký khóa học.');
        }
        setIsSubmitting(false);
        return;
      }

      if (paymentMethod === 'PURR_POINTS') {
        const res = await paymentApi.directCheckout({
          courseId: targetCourseId,
          couponCode: appliedCoupon?.code,
          paymentMethod: 'PURR_POINTS',
        });
        if (res.success) {
          if (res.balance !== undefined)
            updateUser({ purrPoints: res.balance });
          toast.success(res.message || 'Thanh toán bằng PurrPoint thành công!');
          navigate(`/learning/${course?.slug || targetCourseId}`);
        } else
          setErrorMessage(
            res.message || 'Không thể thanh toán bằng PurrPoint.',
          );
        setIsSubmitting(false);
        return;
      }

      // 2. Tạo phiên thanh toán và chuyển hướng sang Cổng VNPAY
      const res = await paymentApi.createPaymentUrl({
        courseId: targetCourseId,
        couponCode: appliedCoupon?.code,
        paymentMethod: 'VNPAY',
        bankCode: selectedBank || undefined,
      });

      if (res.success && res.paymentUrl) {
        if (course?._id) removeFromCart(course._id);
        // Chuyển hướng trực tiếp sang VNPAY
        window.location.href = res.paymentUrl;
        setTimeout(() => {
          setIsSubmitting(false);
        }, 5000);
      } else {
        setErrorMessage(
          res.message || 'Không thể khởi tạo liên kết thanh toán VNPAY.',
        );
        setIsSubmitting(false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Lỗi kết nối tới cổng VNPAY.',
      );
      setIsSubmitting(false);
    }
  };

  if (loadingCourse) {
    return (
      <div className="checkout-page-loading">
        <div className="checkout-loading-spinner" />
        <p>Đang chuẩn bị thông tin thanh toán...</p>
      </div>
    );
  }

  // If no course specified and cart is empty
  if (!course && cartItems.length === 0) {
    return (
      <div className="checkout-page-empty">
        <h2>Không có đơn hàng nào cần thanh toán</h2>
        <p>
          Vui lòng chọn khóa học hoặc thêm vào giỏ hàng trước khi thanh toán.
        </p>
        <button
          type="button"
          className="checkout-btn-back"
          onClick={() => navigate('/')}
        >
          Khám phá khóa học ngay
        </button>
      </div>
    );
  }

  return (
    <div className="checkout-page-wrapper">
      <div className="checkout-page-container">
        {/* Breadcrumb */}
        <nav className="checkout-breadcrumb" aria-label="Breadcrumb">
          <span
            className="checkout-breadcrumb-link"
            onClick={() => navigate('/')}
          >
            {language === 'vi' ? 'Trang chủ' : 'Home'}
          </span>
          <span className="checkout-breadcrumb-separator">/</span>
          <span
            className="checkout-breadcrumb-link"
            onClick={() => navigate('/cart')}
          >
            {t('nav_cart', 'Giỏ hàng')}
          </span>
          <span className="checkout-breadcrumb-separator">/</span>
          <span className="checkout-breadcrumb-current">
            {t('checkout_title', 'Thanh toán đơn hàng')}
          </span>
        </nav>

        <h1 className="checkout-page-heading">
          {t('checkout_title', 'Thanh toán đơn hàng')}
        </h1>

        <div className="checkout-page-grid">
          {/* Cột trái: Thông tin khóa học & Phương thức thanh toán */}
          <div className="checkout-main-col">
            {/* Khóa học thanh toán */}
            <section className="checkout-section-card">
              <h2 className="section-card-title">
                {t('checkout_courses', 'Khóa học thanh toán')}
              </h2>
              {course ? (
                <div className="checkout-course-preview">
                  <img
                    src={
                      course.thumbnailUrl ||
                      '/assets/advanced_digital_skills.jpg'
                    }
                    alt={course.title}
                    className="checkout-course-thumb"
                  />
                  <div className="checkout-course-details">
                    <h3 className="checkout-course-title">{course.title}</h3>
                    <div className="checkout-course-meta">
                      {course.level && (
                        <span className="meta-badge">{course.level}</span>
                      )}
                      {course.durationText && (
                        <span className="meta-duration">
                          {course.durationText}
                        </span>
                      )}
                    </div>
                    <div className="checkout-course-price">
                      {formatVND(singlePrice)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="checkout-cart-items-preview">
                  <p className="checkout-items-count-text">
                    {language === 'vi' ? (
                      <>
                        Đơn hàng gồm{' '}
                        <strong>{cartItems.length} khóa học</strong>:
                      </>
                    ) : (
                      <>
                        Order contains{' '}
                        <strong>{cartItems.length} courses</strong>:
                      </>
                    )}
                  </p>
                  <ul className="checkout-cart-preview-list">
                    {cartItems.map((item) => (
                      <li key={item._id} className="preview-cart-row">
                        <span className="preview-title">
                          {item.courseId.title}
                        </span>
                        <span className="preview-price">
                          {formatVND(
                            item.courseId.discountPrice &&
                              item.courseId.discountPrice > 0 &&
                              item.courseId.discountPrice < item.courseId.price
                              ? item.courseId.discountPrice
                              : item.courseId.price,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Phương thức thanh toán */}
            <section className="checkout-section-card">
              <h2 className="section-card-title">
                {t('checkout_payment_method', 'Phương thức thanh toán')}
              </h2>

              <div className="checkout-payment-methods">
                <label
                  className={`checkout-method-option ${paymentMethod === 'VNPAY' ? 'active' : ''}`}
                >
                  <input
                    type="radio"
                    name="paymentMethodRadio"
                    checked={paymentMethod === 'VNPAY'}
                    onChange={() => setPaymentMethod('VNPAY')}
                  />
                  <div className="method-option-info">
                    <div className="method-option-header">
                      <strong>
                        {t('checkout_vnpay_official', 'Cổng thanh toán VNPAY')}
                      </strong>
                    </div>
                    <p className="method-option-desc">
                      {t(
                        'checkout_vnpay_desc',
                        'Hỗ trợ quét mã VNPAY-QR, Thẻ nội địa (ATM), Internet Banking và Thẻ quốc tế Visa/MasterCard.',
                      )}
                    </p>
                    {belowVnpayMinimum && (
                      <p className="points-shortfall" role="status">
                        {language === 'vi'
                          ? 'Purrfect áp dụng mức tối thiểu 10.000 ₫ khi thanh toán qua VNPAY. Bạn có thể dùng PurrPoint.'
                          : 'Purrfect requires at least 10,000 VND for VNPAY. You can pay with PurrPoint instead.'}
                      </p>
                    )}
                  </div>
                </label>
                <label
                  className={`checkout-method-option ${paymentMethod === 'PURR_POINTS' ? 'active' : ''}`}
                >
                  <input
                    type="radio"
                    name="paymentMethodRadio"
                    checked={paymentMethod === 'PURR_POINTS'}
                    onChange={() => setPaymentMethod('PURR_POINTS')}
                  />
                  <div className="method-option-info">
                    <strong>Thanh toán bằng PurrPoint</strong>
                    <p className="method-option-desc">
                      {walletError ? (
                        'Không thể tải số dư. Vui lòng tải lại trang.'
                      ) : !isAuthenticated ? (
                        'Đăng nhập để xem số dư.'
                      ) : !pointRate ? (
                        'Đang tải số dư…'
                      ) : (
                        <>
                          Số dư {user?.purrPoints?.toLocaleString('vi-VN')} điểm
                          {requiredPoints !== undefined &&
                            ` · Cần ${requiredPoints.toLocaleString('vi-VN')} điểm`}
                        </>
                      )}
                    </p>
                    {pointRate && !walletError && shortage > 0 && (
                      <p className="points-shortfall" role="status">
                        Còn thiếu {shortage.toLocaleString('vi-VN')} điểm.
                      </p>
                    )}
                  </div>
                </label>
              </div>
            </section>
          </div>

          {/* Cột phải: Tóm tắt chi phí & Nút thanh toán */}
          <aside className="checkout-summary-col">
            <div className="checkout-summary-box">
              <h2 className="summary-box-title">
                {t('checkout_summary_title', 'Chi tiết thanh toán')}
              </h2>

              {/* Nhập mã giảm giá */}
              <form
                className="checkout-coupon-form"
                onSubmit={handleApplyCoupon}
              >
                <label className="coupon-form-label">
                  {t('checkout_coupon_label', 'MÃ GIẢM GIÁ (NẾU CÓ)')}
                </label>
                <div className="coupon-input-group">
                  <input
                    type="text"
                    className="coupon-text-input"
                    placeholder={t(
                      'checkout_coupon_placeholder',
                      'Nhập mã voucher / giảm giá',
                    )}
                    value={couponCode}
                    disabled={isCheckingCoupon || isSubmitting}
                    onChange={(e) => {
                      setAppliedCoupon(null);
                      setCouponFeedback(null);
                      setCouponCode(e.target.value.toUpperCase());
                    }}
                  />
                  <button
                    type="submit"
                    className="coupon-apply-btn"
                    disabled={
                      !couponCode.trim() || isCheckingCoupon || isSubmitting
                    }
                  >
                    {isCheckingCoupon
                      ? '...'
                      : t('checkout_coupon_apply', 'Áp dụng')}
                  </button>
                </div>
                {couponFeedback && (
                  <div className={`coupon-msg ${couponFeedback.type}`}>
                    {couponFeedback.message}
                  </div>
                )}
              </form>

              <div className="summary-breakdown">
                <div className="breakdown-line">
                  <span>{t('checkout_subtotal', 'Tạm tính:')}</span>
                  <span>{formatAmount(originalPrice)}</span>
                </div>

                {appliedCoupon && appliedCoupon.discountAmount > 0 && (
                  <div className="breakdown-line discount-line">
                    <span>{t('checkout_discount', 'Giảm giá:')}</span>
                    <span>- {formatAmount(appliedCoupon.discountAmount)}</span>
                  </div>
                )}

                <div className="breakdown-divider" />

                <div className="breakdown-total-line">
                  <span>{t('checkout_total', 'Tổng thanh toán:')}</span>
                  <span className="total-highlight">
                    {formatAmount(currentFinalAmount)}
                  </span>
                </div>
              </div>

              <p>
                {language === 'vi'
                  ? 'Nếu yêu cầu hoàn tiền được duyệt, giá trị của khóa học sẽ được hoàn bằng PurrPoint vào tài khoản, kể cả khi thanh toán qua VNPAY.'
                  : 'Approved refunds are credited to your account in PurrPoints, including purchases paid through VNPAY.'}
              </p>

              {errorMessage && (
                <div
                  className="checkout-error-banner"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <IconlyClose size={14} color="#ef4444" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <button
                type="button"
                className="checkout-confirm-btn"
                disabled={
                  isSubmitting ||
                  pointsBlocked ||
                  vnpayBlocked ||
                  isCheckingCoupon ||
                  (!courseParam && cartQuote?.key !== cartKey) ||
                  (!!courseParam && !course)
                }
                onClick={handleSubmitPayment}
              >
                {isSubmitting
                  ? paymentMethod === 'PURR_POINTS' || currentFinalAmount === 0
                    ? 'Đang xử lý…'
                    : language === 'vi'
                      ? 'Đang chuyển hướng VNPAY...'
                      : 'Redirecting to VNPAY...'
                  : t('checkout_btn_pay', 'Thanh Toán')}
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
