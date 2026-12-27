import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import cloudinary from '../config/cloudinary';
import {
  ALLOWED_CHAT_IMAGE_MIMES,
  ALLOWED_CHAT_MIMES,
  ChatHttpError,
} from './chatService';
export const CHAT_UPLOAD_DIR = path.join(
  __dirname,
  '../../private_uploads/chat',
);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const ALLOWED_FILE_EXTENSIONS = new Set(['pdf', 'txt', 'doc', 'docx', 'zip']);
export const isCloudinaryConfigured = (): boolean =>
  Boolean(
    (process.env.CLOUDINARY_NAME || process.env.CLOUDINARY_CLOUD_NAME) &&
    (process.env.CLOUDINARY_KEY || process.env.CLOUDINARY_API_KEY) &&
    (process.env.CLOUDINARY_SECRET || process.env.CLOUDINARY_API_SECRET),
  );

export async function storeChatAttachment(file?: Express.Multer.File) {
  if (!file) {
    throw new ChatHttpError(400, 'Vui lòng chọn tệp cần tải lên');
  }

  const originalName = file.originalname || 'attachment';
  const ext = originalName.split('.').pop()?.toLowerCase() || '';
  const mime = (file.mimetype || '').toLowerCase();
  const isValidImage =
    ALLOWED_CHAT_IMAGE_MIMES.has(mime) && ALLOWED_IMAGE_EXTENSIONS.has(ext);
  const isValidFile =
    ALLOWED_CHAT_MIMES.has(mime) &&
    !ALLOWED_CHAT_IMAGE_MIMES.has(mime) &&
    ALLOWED_FILE_EXTENSIONS.has(ext);
  if (!isValidImage && !isValidFile) {
    throw new ChatHttpError(
      400,
      'Định dạng tệp không hợp lệ hoặc không khớp đuôi tệp. Chỉ chấp nhận ảnh (jpg, png, webp, gif) và tài liệu (pdf, doc, docx, txt, zip).',
    );
  }

  const isImage = isValidImage;
  const fileType = isImage ? ('IMAGE' as const) : ('FILE' as const);

  if (isCloudinaryConfigured()) {
    const resourceType = isImage ? 'image' : 'raw';
    const uploaded = await new Promise<{
      secure_url: string;
      public_id: string;
      resource_type: string;
    }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'purrfect/chat',
          resource_type: resourceType,
        },
        (err, result) => {
          if (err || !result) {
            reject(err || new Error('Cloudinary upload failed'));
            return;
          }
          resolve(result);
        },
      );
      stream.end(file.buffer);
    });

    return {
      success: true,
      data: {
        url: uploaded.secure_url,
        fileName: originalName,
        fileType,
        mimeType: file.mimetype,
        size: file.size,
        cloudinaryPublicId: uploaded.public_id,
        resourceType: uploaded.resource_type,
      },
    };
  }

  // Fallback lưu tệp cục bộ khi môi trường local chưa cấu hình Cloudinary
  await fs.promises.mkdir(CHAT_UPLOAD_DIR, { recursive: true });
  const safeBase = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const diskName = `${crypto.randomUUID()}-${safeBase}`;
  await fs.promises.writeFile(
    path.join(CHAT_UPLOAD_DIR, diskName),
    file.buffer,
  );

  return {
    success: true,
    data: {
      url: `/api/v1/chat/files/${encodeURIComponent(diskName)}`,
      fileName: originalName,
      fileType,
      mimeType: file.mimetype,
      size: file.size,
    },
  };
}
