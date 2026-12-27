import mongoose from 'mongoose';

import { Playlist } from '../models/Playlist';

import { Course } from '../models/Course';

import { User } from '../models/User';

import type { ParsedQs } from 'qs';
import type { IUser } from '../models/User';
import { recordInteraction } from '../services/recommendationService';
import { ServiceError } from '../utils/ServiceError';

export const MAX_PLAYLISTS_PER_USER = 15;

export const MAX_COURSES_PER_PLAYLIST = 30;

/**
 * Tự động tạo một số playlist công khai mẫu nếu hệ thống chưa có playlist nào
 */
async function autoSeedPublicPlaylistsIfEmpty() {
  try {
    const count = await Playlist.countDocuments();
    if (count > 0) return;

    // Tìm giảng viên hoặc admin để gán quyền tác giả
    const instructors = await User.find({
      role: { $in: ['INSTRUCTOR', 'ADMIN'] },
    });
    if (instructors.length === 0) return;

    const allCourses = await Course.find({
      status: 'PUBLISHED',
      isDeleted: false,
    });
    if (allCourses.length === 0) return;

    const seedDefs = [
      {
        name: 'Lộ trình Full-Stack Web Developer từ số 0',
        description:
          'Tổng hợp các khóa học từ nền tảng HTML/CSS/JS đến React, Node.js và triển khai ứng dụng thực chiến.',
        author: instructors[0]._id,
        courseKeywords: ['react', 'node', 'web', 'javascript', 'lập trình'],
      },
      {
        name: 'Lộ trình Chuyên viên Thiết kế UI/UX & Sản phẩm số',
        description:
          'Bộ sưu tập khóa học thiết kế giao diện Figma chuyên sâu, nghiên cứu trải nghiệm người dùng UX.',
        author: instructors[1] ? instructors[1]._id : instructors[0]._id,
        courseKeywords: ['figma', 'ui', 'ux', 'thiết kế', 'design'],
      },
      {
        name: 'Chinh phục Trí tuệ Nhân tạo & Khoa học Dữ liệu 2026',
        description:
          'Lộ trình toàn diện từ Python cơ bản, Machine Learning, Deep Learning đến ứng dụng Generative AI.',
        author: instructors[2] ? instructors[2]._id : instructors[0]._id,
        courseKeywords: ['python', 'ai', 'data', 'dữ liệu', 'machine'],
      },
      {
        name: 'Bộ kỹ năng số & Năng suất làm việc 4.0',
        description:
          'Khóa học thực chiến về Excel nâng cao, tự động hóa công việc và công cụ số cho người đi làm.',
        author: instructors[0]._id,
        courseKeywords: ['excel', 'tin học', 'kỹ năng số', 'văn phòng'],
      },
    ];

    for (const def of seedDefs) {
      const matched = allCourses.filter((c) => {
        const text = (c.title + ' ' + (c.shortDescription || '')).toLowerCase();
        return def.courseKeywords.some((kw) => text.includes(kw));
      });
      const selected =
        matched.length >= 2 ? matched.slice(0, 4) : allCourses.slice(0, 3);
      if (selected.length > 0) {
        await Playlist.create({
          name: def.name,
          description: def.description,
          userId: def.author,
          isPublic: true,
          courses: selected.map((c) => c._id),
          followers: [],
        });
      }
    }
    console.log('[PlaylistController] Đã khởi tạo các playlist mẫu công khai');
  } catch (err) {
    console.warn('[PlaylistController] Lỗi khi seed playlist:', err);
  }
}
export async function getPublicPlaylists(
  actor: IUser | undefined,
  filters: ParsedQs,
) {
  await autoSeedPublicPlaylistsIfEmpty();

  const search = filters.search ? String(filters.search).trim() : '';
  const query: Record<string, unknown> = { isPublic: true };

  if (search) {
    query.$or = [
      { name: { $regex: search, $options: 'i' } },
      { description: { $regex: search, $options: 'i' } },
    ];
  }

  const currentUserId = actor ? actor._id.toString() : null;

  const playlists = await Playlist.find(query)
    .sort({ createdAt: -1 })
    .populate('userId', 'fullName email role avatarUrl')
    .populate({
      path: 'courses',
      select:
        'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId',
    })
    .lean();

  const formatted = playlists.map((p) => {
    const followerIds = (p.followers || []).map((f: mongoose.Types.ObjectId) =>
      f.toString(),
    );
    return {
      ...p,
      courseCount: (p.courses || []).length,
      followerCount: followerIds.length,
      isFollowedByMe: currentUserId
        ? followerIds.includes(currentUserId)
        : false,
      isOwner:
        currentUserId && p.userId
          ? (p.userId as { _id: mongoose.Types.ObjectId })._id.toString() ===
            currentUserId
          : false,
    };
  });

  return {
    success: true,
    playlists: formatted,
  };
}

export async function getMyPlaylists(actor: IUser | undefined) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const currentUserId = actor._id;

  // Danh sách playlist do chính người dùng tạo
  const createdPlaylists = await Playlist.find({ userId: currentUserId })
    .sort({ updatedAt: -1 })
    .populate('userId', 'fullName email role avatarUrl')
    .populate({
      path: 'courses',
      select:
        'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId',
    })
    .lean();

  // Danh sách playlist công khai mà người dùng đang theo dõi
  const followedPlaylists = await Playlist.find({
    followers: currentUserId,
    userId: { $ne: currentUserId },
  })
    .sort({ updatedAt: -1 })
    .populate('userId', 'fullName email role avatarUrl')
    .populate({
      path: 'courses',
      select:
        'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId',
    })
    .lean();

  const mapPlaylist = (p: (typeof createdPlaylists)[0]) => {
    const followerIds = (p.followers || []).map((f: mongoose.Types.ObjectId) =>
      f.toString(),
    );
    return {
      ...p,
      courseCount: (p.courses || []).length,
      followerCount: followerIds.length,
      isFollowedByMe: followerIds.includes(currentUserId.toString()),
      isOwner:
        p.userId &&
        (p.userId as { _id: mongoose.Types.ObjectId })._id.toString() ===
          currentUserId.toString(),
    };
  };

  return {
    success: true,
    created: createdPlaylists.map(mapPlaylist),
    followed: followedPlaylists.map(mapPlaylist),
    limits: {
      maxPlaylists: MAX_PLAYLISTS_PER_USER,
      maxCoursesPerPlaylist: MAX_COURSES_PER_PLAYLIST,
    },
  };
}

export async function getPlaylistById(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  const id = String(params.id);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID playlist không hợp lệ',
    });
  }

  const playlist = await Playlist.findById(id)
    .populate('userId', 'fullName email role avatarUrl')
    .populate({
      path: 'courses',
      select:
        'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId shortDescription',
    })
    .lean();

  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  const currentUserId = actor ? actor._id.toString() : null;
  const authorId = playlist.userId
    ? (playlist.userId as { _id: mongoose.Types.ObjectId })._id.toString()
    : '';
  const isOwner = currentUserId === authorId;

  // Nếu playlist riêng tư và không phải tác giả -> chặn quyền truy cập
  if (!playlist.isPublic && !isOwner) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền truy cập playlist riêng tư này',
    });
  }

  const followerIds = (playlist.followers || []).map(
    (f: mongoose.Types.ObjectId) => f.toString(),
  );

  return {
    success: true,
    playlist: {
      ...playlist,
      courseCount: (playlist.courses || []).length,
      followerCount: followerIds.length,
      isFollowedByMe: currentUserId
        ? followerIds.includes(currentUserId)
        : false,
      isOwner,
    },
  };
}

export async function createPlaylist(
  actor: IUser | undefined,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const { name, description, isPublic } = input;
  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Tên playlist không được để trống',
    });
  }

  if (name.trim().length > 100) {
    throw new ServiceError(400, {
      success: false,
      message: 'Tên playlist không được vượt quá 100 ký tự',
    });
  }

  const currentCount = await Playlist.countDocuments({
    userId: actor._id,
  });
  if (currentCount >= MAX_PLAYLISTS_PER_USER) {
    throw new ServiceError(400, {
      success: false,
      message: `Bạn đã đạt giới hạn tối đa ${MAX_PLAYLISTS_PER_USER} playlist. Vui lòng xóa bớt playlist cũ trước khi tạo mới.`,
    });
  }

  const newPlaylist = await Playlist.create({
    name: name.trim(),
    description: typeof description === 'string' ? description.trim() : '',
    userId: actor._id,
    isPublic: isPublic !== undefined ? Boolean(isPublic) : true,
    courses: [],
    followers: [],
  });

  await newPlaylist.populate('userId', 'fullName email role avatarUrl');

  return {
    success: true,
    message: 'Khởi tạo playlist mới thành công!',
    playlist: newPlaylist,
  };
}

export async function updatePlaylist(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const id = String(params.id);
  const { name, description, isPublic, courses } = input;

  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  if (!playlist.userId.equals(actor._id)) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Bạn không có quyền chỉnh sửa playlist của người khác. Bạn chỉ được phép theo dõi playlist này.',
    });
  }

  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim()) {
      throw new ServiceError(400, {
        success: false,
        message: 'Tên playlist không được để trống',
      });
    }
    if (name.trim().length > 100) {
      throw new ServiceError(400, {
        success: false,
        message: 'Tên playlist không được vượt quá 100 ký tự',
      });
    }
    playlist.name = name.trim();
  }

  if (description !== undefined) {
    playlist.description =
      typeof description === 'string' ? description.trim() : '';
  }

  if (isPublic !== undefined) {
    playlist.isPublic = Boolean(isPublic);
  }

  // Cập nhật sắp xếp thứ tự khóa học trong playlist (Basic Flow bước 5)
  if (courses !== undefined && Array.isArray(courses)) {
    if (courses.length > MAX_COURSES_PER_PLAYLIST) {
      throw new ServiceError(400, {
        success: false,
        message: `Playlist không thể chứa quá ${MAX_COURSES_PER_PLAYLIST} khóa học.`,
      });
    }
    playlist.courses = courses
      .filter((cid) => mongoose.Types.ObjectId.isValid(cid))
      .map((cid) => new mongoose.Types.ObjectId(cid));
  }

  await playlist.save();
  await playlist.populate('userId', 'fullName email role avatarUrl');
  await playlist.populate({
    path: 'courses',
    select:
      'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId',
  });

  return {
    success: true,
    message: 'Cập nhật playlist thành công!',
    playlist,
  };
}

export async function deletePlaylist(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const id = String(params.id);
  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  if (!playlist.userId.equals(actor._id)) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền xóa playlist của người khác.',
    });
  }

  await Playlist.findByIdAndDelete(id);

  return {
    success: true,
    message: 'Đã xóa playlist thành công!',
  };
}

export async function addCourseToPlaylist(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const id = String(params.id);
  const { courseId } = input;

  if (!courseId || !mongoose.Types.ObjectId.isValid(courseId)) {
    throw new ServiceError(400, {
      success: false,
      message: 'ID khóa học không hợp lệ',
    });
  }

  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  if (!playlist.userId.equals(actor._id)) {
    throw new ServiceError(403, {
      success: false,
      message:
        'Bạn không có quyền chỉnh sửa nội dung của playlist này. Bạn chỉ được phép theo dõi.',
    });
  }

  // Kiểm tra khóa học có tồn tại trên hệ thống không
  const courseExists = await Course.findById(courseId);
  if (!courseExists || courseExists.isDeleted) {
    throw new ServiceError(404, {
      success: false,
      message: 'Khóa học không tồn tại hoặc đã bị gỡ bỏ',
    });
  }

  const alreadyExists = playlist.courses.some(
    (cId) => cId.toString() === courseId.toString(),
  );
  if (alreadyExists) {
    throw new ServiceError(400, {
      success: false,
      message: 'Khóa học này đã có sẵn trong danh sách phát này.',
    });
  }

  if (playlist.courses.length >= MAX_COURSES_PER_PLAYLIST) {
    throw new ServiceError(400, {
      success: false,
      message: `Playlist đã đạt số lượng tối đa (${MAX_COURSES_PER_PLAYLIST} khóa học). Vui lòng dọn dẹp trước khi tiếp tục.`,
    });
  }

  playlist.courses.push(new mongoose.Types.ObjectId(courseId));
  await playlist.save();

  // Lưu khóa học vào playlist là một tín hiệu quan tâm mạnh, dùng cho
  // collaborative filtering ở trang gợi ý cá nhân.
  await recordInteraction({
    userId: actor._id,
    courseId,
    actionType: 'PLAYLIST',
    metadata: { playlistId: playlist._id.toString() },
  });

  await playlist.populate({
    path: 'courses',
    select:
      'title slug thumbnailUrl price discountPrice durationHours averageRating totalStudents level categoryId',
  });

  return {
    success: true,
    message: `Đã thêm khóa học "${courseExists.title}" vào playlist "${playlist.name}" thành công!`,
    playlist,
  };
}

export async function removeCourseFromPlaylist(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const id = String(params.id);
  const courseId = String(params.courseId);
  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  if (!playlist.userId.equals(actor._id)) {
    throw new ServiceError(403, {
      success: false,
      message: 'Bạn không có quyền chỉnh sửa playlist này.',
    });
  }

  playlist.courses = playlist.courses.filter(
    (cId) => cId.toString() !== courseId.toString(),
  );
  await playlist.save();

  return {
    success: true,
    message: 'Đã gỡ khóa học khỏi playlist thành công!',
    playlist,
  };
}

export async function toggleFollowPlaylist(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
) {
  if (!actor) {
    throw new ServiceError(401, { success: false, message: 'Chưa xác thực' });
  }

  const id = String(params.id);
  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy playlist',
    });
  }

  // Không cho theo dõi playlist riêng tư của người khác
  if (!playlist.isPublic && !playlist.userId.equals(actor._id)) {
    throw new ServiceError(403, {
      success: false,
      message: 'Không thể theo dõi playlist riêng tư này.',
    });
  }

  // Không cần theo dõi playlist của chính mình
  if (playlist.userId.equals(actor._id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Bạn không thể theo dõi playlist do chính mình tạo.',
    });
  }

  const currentUserIdStr = actor._id.toString();
  const isCurrentlyFollowing = playlist.followers.some(
    (fId) => fId.toString() === currentUserIdStr,
  );

  if (isCurrentlyFollowing) {
    // Bỏ theo dõi
    playlist.followers = playlist.followers.filter(
      (fId) => fId.toString() !== currentUserIdStr,
    );
    await playlist.save();

    return {
      success: true,
      isFollowed: false,
      followerCount: playlist.followers.length,
      message: `Đã bỏ theo dõi playlist "${playlist.name}"`,
    };
  } else {
    // Theo dõi playlist công khai (Alternative Flow 3a2 & 3a3)
    playlist.followers.push(actor._id);
    await playlist.save();

    return {
      success: true,
      isFollowed: true,
      followerCount: playlist.followers.length,
      message: `Đã theo dõi playlist "${playlist.name}" thành công! Playlist sẽ xuất hiện trong danh sách theo dõi của bạn.`,
    };
  }
}
