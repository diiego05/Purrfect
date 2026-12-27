import { Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as playlistService from '../services/playlistService';
import { ServiceError } from '../utils/ServiceError';
export {
  MAX_COURSES_PER_PLAYLIST,
  MAX_PLAYLISTS_PER_USER,
} from '../services/playlistService';

/**
 * 1. Lấy danh sách Playlist công khai (Public Playlists)
 * GET /api/playlists/public
 */
export const getPublicPlaylists = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.getPublicPlaylists(
      req.user,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi lấy playlist công khai:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi lấy playlist' });
  }
};

/**
 * 2. Lấy danh sách Playlist cá nhân (Đã tạo + Đang theo dõi)
 * GET /api/playlists/my
 */
export const getMyPlaylists = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.getMyPlaylists(req.user);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi lấy playlist cá nhân:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy playlist cá nhân',
    });
  }
};

/**
 * 3. Lấy chi tiết một Playlist theo ID
 * GET /api/playlists/:id
 */
export const getPlaylistById = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.getPlaylistById(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi lấy chi tiết playlist:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi lấy playlist' });
  }
};

/**
 * 4. Tạo playlist mới
 * POST /api/playlists
 * Basic Flow bước 1 & 2
 * Exception 1b &    Giới hạn số lượng playlist tối đa
 */
export const createPlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.createPlaylist(req.user, req.body);
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi tạo playlist:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi tạo playlist' });
  }
};

/**
 * 5. Cập nhật thông tin hoặc sắp xếp playlist
 * PUT /api/playlists/:id
 * Alternative Flow 5a1,    Exception 3a4
 */
export const updatePlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.updatePlaylist(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi cập nhật playlist:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi cập nhật playlist' });
  }
};

/**
 * 6. Xóa toàn bộ playlist
 * DELETE /api/playlists/:id
 * Alternative Flow 5a2
 */
export const deletePlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.deletePlaylist(req.user, req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi xóa playlist:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi xóa playlist' });
  }
};

/**
 * 7. Thêm khóa học vào playlist
 * POST /api/playlists/:id/courses
 * Basic Flow bước 3 & 4
 *   & Exception 4b: Tránh thêm trùng lặp
 *   & Exception 3b: Giới hạn số khóa học tối đa trong 1 playlist
 *   & Exception 3a4: Chỉ chủ sở hữu mới được thêm khóa học
 */
export const addCourseToPlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.addCourseToPlaylist(
      req.user,
      req.params,
      req.body,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi thêm khóa học vào playlist:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi thêm khóa học vào playlist',
    });
  }
};

/**
 * 8. Gỡ khóa học khỏi playlist
 * DELETE /api/playlists/:id/courses/:courseId
 * Alternative Flow 5a1
 */
export const removeCourseFromPlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.removeCourseFromPlaylist(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi gỡ khóa học khỏi playlist:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi gỡ khóa học khỏi playlist',
    });
  }
};

/**
 * 9. Theo dõi / Bỏ theo dõi Playlist công khai
 * POST /api/playlists/:id/follow
 * Alternative Flow 3a2, 3a3,    */
export const toggleFollowPlaylist = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await playlistService.toggleFollowPlaylist(
      req.user,
      req.params,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('Lỗi theo dõi playlist:', error);
    res
      .status(500)
      .json({ success: false, message: 'Lỗi máy chủ khi theo dõi playlist' });
  }
};
