import { Category as CategoryDomain } from '../domain/accounts';
import mongoose from 'mongoose';

import { Category, ICategory } from '../models/Category';

import { Course } from '../models/Course';

import type { ParsedQs } from 'qs';
import type { IUser } from '../models/User';
import { recordAuditLog } from '../utils/auditLogger';
import { ServiceError } from '../utils/ServiceError';

export function slugify(text: string): string {
  if (!text) return '';
  return text
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

export interface CategoryTreeNode {
  _id: string;
  name: string;
  nameEn?: string;
  slug: string;
  description?: string;
  icon?: string;
  parentId?: string | null;
  isHidden: boolean;
  courseCount: number;
  children: CategoryTreeNode[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Hàm kiểm tra targetParentId có phải là hậu duệ của currentId không
 */
async function checkIsDescendant(
  currentId: mongoose.Types.ObjectId,
  targetParentId: string | mongoose.Types.ObjectId,
): Promise<boolean> {
  const targetIdStr = targetParentId.toString();
  const visited = new Set<string>();
  const queue: string[] = [currentId.toString()];

  while (queue.length > 0) {
    const parent = queue.shift()!;
    visited.add(parent);

    const children = await Category.find({ parentId: parent }, '_id').lean();
    for (const child of children) {
      const childIdStr = child._id.toString();
      if (childIdStr === targetIdStr) {
        return true;
      }
      if (!visited.has(childIdStr)) {
        queue.push(childIdStr);
      }
    }
  }

  return false;
}
export async function getCategories(
  actor: IUser | undefined,
  filters: ParsedQs,
) {
  const isTree = filters.tree === 'true';

  const includeHidden =
    filters.includeHidden === 'true' && actor?.role === 'ADMIN';
  const categories = await Category.find(
    includeHidden ? {} : { isHidden: { $ne: true } },
  )
    .sort({ createdAt: 1 })
    .lean();

  // Đếm số khóa học theo từng categoryId
  const courseCounts = await Course.aggregate([
    { $match: { isDeleted: false } },
    { $group: { _id: '$categoryId', count: { $sum: 1 } } },
  ]);

  const countMap = new Map<string, number>();
  for (const item of courseCounts) {
    if (item._id) {
      countMap.set(item._id.toString(), item.count);
    }
  }

  const categoriesWithCount = categories.map((cat) => ({
    ...cat,
    _id: cat._id.toString(),
    parentId: cat.parentId ? cat.parentId.toString() : null,
    isHidden: Boolean(cat.isHidden),
    courseCount: countMap.get(cat._id.toString()) || 0,
  }));

  if (!isTree) {
    return {
      success: true,
      data: categoriesWithCount,
    };
  }

  // Xây dựng cây danh mục (Category Tree)
  const nodeMap = new Map<string, CategoryTreeNode>();
  const rootNodes: CategoryTreeNode[] = [];

  // Khởi tạo các node
  for (const cat of categoriesWithCount) {
    nodeMap.set(cat._id, {
      _id: cat._id,
      name: cat.name,
      nameEn: cat.nameEn || '',
      slug: cat.slug,
      description: cat.description || '',
      icon: cat.icon || '',
      parentId: cat.parentId,
      isHidden: cat.isHidden,
      courseCount: cat.courseCount,
      children: [],
      createdAt: cat.createdAt,
      updatedAt: cat.updatedAt,
    });
  }

  // Gắn con vào cha
  for (const cat of categoriesWithCount) {
    const node = nodeMap.get(cat._id)!;
    if (cat.parentId && nodeMap.has(cat.parentId)) {
      nodeMap.get(cat.parentId)!.children.push(node);
    } else {
      rootNodes.push(node);
    }
  }

  return {
    success: true,
    data: rootNodes,
  };
}

export async function getCategoryByIdentifier(
  params: Record<string, string | string[]>,
) {
  const identifier = String(params.identifier);

  let category: ICategory | null = null;
  if (mongoose.Types.ObjectId.isValid(identifier)) {
    category = await Category.findById(identifier);
  }
  if (!category) {
    category = await Category.findOne({ slug: identifier });
  }

  if (!category) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy danh mục yêu cầu',
    });
  }

  if (category.isHidden) {
    throw new ServiceError(404, {
      success: false,
      message: 'Danh mục hiện đang ẩn',
    });
  }

  const courseCount = await Course.countDocuments({
    categoryId: category._id,
    isDeleted: false,
  });

  return {
    success: true,
    data: {
      ...category.toObject(),
      courseCount,
    },
  };
}

export async function createCategory(
  actor: IUser | undefined,
  input: Record<string, any>,
  ipAddress: string | undefined,
) {
  const { name, nameEn, slug, description, parentId, icon, isHidden } = input;

  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new ServiceError(400, {
      success: false,
      message: 'Tên danh mục không được để trống',
    });
  }

  const cleanName = name.trim();
  const finalSlug = (
    slug && typeof slug === 'string' && slug.trim()
      ? slugify(slug)
      : slugify(cleanName)
  ).toLowerCase();

  if (!finalSlug) {
    throw new ServiceError(400, {
      success: false,
      message: 'Đường dẫn tĩnh (Slug) không hợp lệ',
    });
  }

  // Kiểm tra tính duy nhất của slug
  const existingSlug = await Category.findOne({ slug: finalSlug });
  if (existingSlug) {
    throw new ServiceError(400, {
      success: false,
      message: `Đường dẫn tĩnh "${finalSlug}" đã tồn tại trên hệ thống. Vui lòng chọn đường dẫn khác.`,
    });
  }

  let validParentId: mongoose.Types.ObjectId | null = null;
  if (parentId && parentId !== 'null' && parentId !== '') {
    const parentIdStr = String(parentId);
    if (!mongoose.Types.ObjectId.isValid(parentIdStr)) {
      throw new ServiceError(400, {
        success: false,
        message: 'Mã danh mục cha không hợp lệ',
      });
    }
    const parentExists = await Category.findById(parentIdStr);
    if (!parentExists) {
      throw new ServiceError(400, {
        success: false,
        message: 'Danh mục cha được chọn không tồn tại',
      });
    }
    validParentId = new mongoose.Types.ObjectId(parentIdStr);
  }

  const newCategory: ICategory = await new Category({
    name: cleanName,
    nameEn: typeof nameEn === 'string' ? nameEn.trim() : '',
    slug: finalSlug,
    description: description ? description.trim() : '',
    parentId: validParentId,
    icon: icon ? icon.trim() : '',
    isHidden: Boolean(isHidden),
  }).save();

  // Ghi nhật ký kiểm toán (Audit Log)
  if (actor) {
    await recordAuditLog({
      adminId: actor._id,
      action: 'CREATE_CATEGORY',
      targetType: 'CATEGORY',
      targetId: newCategory._id.toString(),
      details: {
        name: newCategory.name,
        nameEn: newCategory.nameEn || '',
        slug: newCategory.slug,
        parentId: validParentId ? validParentId.toString() : null,
      },
      ipAddress: ipAddress || '',
    });
  }

  return {
    success: true,
    message: 'Thêm danh mục mới thành công',
    data: newCategory,
  };
}

export async function updateCategory(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  input: Record<string, any>,
  ipAddress: string | undefined,
) {
  const id = String(params.id);
  const { name, nameEn, slug, description, parentId, icon, isHidden } = input;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã danh mục không hợp lệ',
    });
  }

  const category = await Category.findById(id);
  if (!category) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy danh mục cần cập nhật',
    });
  }

  const oldData = {
    name: category.name,
    nameEn: category.nameEn || '',
    slug: category.slug,
    parentId: category.parentId,
    icon: category.icon,
    isHidden: category.isHidden,
  };

  if (name && typeof name === 'string') {
    new CategoryDomain(category).changeName(name);
  }

  if (nameEn !== undefined) {
    category.nameEn = typeof nameEn === 'string' ? nameEn.trim() : '';
  }

  if (slug && typeof slug === 'string') {
    const cleanSlug = slugify(slug).toLowerCase();
    if (cleanSlug !== category.slug) {
      const existing = await Category.findOne({
        slug: cleanSlug,
        _id: { $ne: category._id },
      });
      if (existing) {
        throw new ServiceError(400, {
          success: false,
          message: `Đường dẫn tĩnh "${cleanSlug}" đã thuộc về danh mục khác`,
        });
      }
      new CategoryDomain(category).changeSlug(cleanSlug);
    }
  }

  if (description !== undefined) {
    category.description =
      typeof description === 'string' ? description.trim() : '';
  }

  if (icon !== undefined) {
    category.icon = typeof icon === 'string' ? icon.trim() : '';
  }

  if (isHidden !== undefined) {
    category.isHidden = Boolean(isHidden);
  }

  if (parentId !== undefined) {
    if (!parentId || parentId === 'null' || parentId === '') {
      category.parentId = null;
    } else {
      const parentIdStr = String(parentId);
      if (!mongoose.Types.ObjectId.isValid(parentIdStr)) {
        throw new ServiceError(400, {
          success: false,
          message: 'Mã danh mục cha không hợp lệ',
        });
      }

      // Chặn chu trình lặp: Không thể chọn chính mình làm cha
      if (parentIdStr === category._id.toString()) {
        throw new ServiceError(400, {
          success: false,
          message: 'Không thể chọn chính danh mục này làm danh mục cha của nó',
        });
      }

      // Chặn chu trình lặp: Không thể chọn con cháu của chính nó làm cha
      const isDescendant = await checkIsDescendant(category._id, parentIdStr);
      if (isDescendant) {
        throw new ServiceError(400, {
          success: false,
          message: 'Không thể gán danh mục con trực thuộc làm danh mục cha',
        });
      }

      const parentExists = await Category.findById(parentIdStr);
      if (!parentExists) {
        throw new ServiceError(400, {
          success: false,
          message: 'Danh mục cha không tồn tại trên hệ thống',
        });
      }

      category.parentId = new mongoose.Types.ObjectId(parentIdStr);
    }
  }

  await category.save();

  // Ghi nhật ký kiểm toán
  if (actor) {
    await recordAuditLog({
      adminId: actor._id,
      action: 'UPDATE_CATEGORY',
      targetType: 'CATEGORY',
      targetId: category._id.toString(),
      details: {
        before: oldData,
        after: {
          name: category.name,
          nameEn: category.nameEn || '',
          slug: category.slug,
          parentId: category.parentId,
          icon: category.icon,
          isHidden: category.isHidden,
        },
      },
      ipAddress: ipAddress || '',
    });
  }

  return {
    success: true,
    message: 'Cập nhật danh mục thành công',
    data: category,
  };
}

export async function deleteCategory(
  actor: IUser | undefined,
  params: Record<string, string | string[]>,
  ipAddress: string | undefined,
) {
  const id = String(params.id);

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ServiceError(400, {
      success: false,
      message: 'Mã danh mục không hợp lệ',
    });
  }

  const category = await Category.findById(id);
  if (!category) {
    throw new ServiceError(404, {
      success: false,
      message: 'Không tìm thấy danh mục cần xóa',
    });
  }

  // 1. Kiểm tra khóa học trực thuộc
  const activeCourseCount = await Course.countDocuments({
    categoryId: category._id,
    isDeleted: false,
  });

  if (activeCourseCount > 0) {
    throw new ServiceError(400, {
      success: false,
      message: `Chặn thao tác: Danh mục "${category.name}" hiện đang chứa ${activeCourseCount} khóa học đang hoạt động. Vui lòng chuyển toàn bộ khóa học sang danh mục khác trước khi thực hiện xóa.`,
      data: { activeCourseCount },
    });
  }

  // 2. Kiểm tra danh mục con
  const subCategoryCount = await Category.countDocuments({
    parentId: category._id,
  });

  if (subCategoryCount > 0) {
    throw new ServiceError(400, {
      success: false,
      message: `Chặn thao tác: Danh mục "${category.name}" đang có ${subCategoryCount} danh mục con trực thuộc. Vui lòng di chuyển hoặc xóa các danh mục con trước.`,
      data: { subCategoryCount },
    });
  }

  const deletedData = {
    name: category.name,
    slug: category.slug,
    parentId: category.parentId,
  };

  await Category.findByIdAndDelete(category._id);

  // Ghi nhật ký kiểm toán
  if (actor) {
    await recordAuditLog({
      adminId: actor._id,
      action: 'DELETE_CATEGORY',
      targetType: 'CATEGORY',
      targetId: category._id.toString(),
      details: deletedData,
      ipAddress: ipAddress || '',
    });
  }

  return {
    success: true,
    message: `Đã xóa thành công danh mục "${category.name}"`,
  };
}
