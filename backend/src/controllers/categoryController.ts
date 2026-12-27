import { Request, Response } from 'express';

import { AuthRequest } from '../middlewares/auth';

import * as categoryService from '../services/categoryService';
import { ServiceError } from '../utils/ServiceError';
export { CategoryTreeNode, slugify } from '../services/categoryService';

/**
 * Lấy danh sách danh mục (Hỗ trợ định dạng phẳng hoặc cây lồng nhau)
 * GET /api/categories?tree=true
 */
export const getCategories = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await categoryService.getCategories(
      (req as AuthRequest).user,
      req.query,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CategoryController] getCategories error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tải danh sách danh mục',
    });
  }
};

/**
 * Lấy chi tiết một danh mục theo ID hoặc Slug
 * GET /api/categories/:identifier
 */
export const getCategoryByIdentifier = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const result = await categoryService.getCategoryByIdentifier(req.params);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CategoryController] getCategoryByIdentifier error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi máy chủ khi lấy thông tin danh mục',
    });
  }
};

/**
 * Thêm danh mục mới (Admin only)
 * POST /api/categories
 */
export const createCategory = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await categoryService.createCategory(
      req.user,
      req.body,
      req.ip,
    );
    res.status(201).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CategoryController] createCategory error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi tạo danh mục mới',
    });
  }
};

/**
 * Cập nhật danh mục (Admin only)
 * PUT /api/categories/:id
 */
export const updateCategory = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await categoryService.updateCategory(
      req.user,
      req.params,
      req.body,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CategoryController] updateCategory error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi cập nhật danh mục',
    });
  }
};

/**
 * Xóa danh mục (Admin only)
 * Quy tắc nghiệp vụ: Chặn xóa nếu danh mục đang chứa khóa học hoạt động hoặc có danh mục con
 * DELETE /api/categories/:id
 */
export const deleteCategory = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const result = await categoryService.deleteCategory(
      req.user,
      req.params,
      req.ip,
    );
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    console.error('[CategoryController] deleteCategory error:', error);
    res.status(500).json({
      success: false,
      message: 'Lỗi khi xóa danh mục',
    });
  }
};
