import { Router } from 'express';
import { authenticateToken } from '../middlewares/auth';
import {
  chatUpload,
  createOrOpenConversation,
  getChatAttachment,
  getContacts,
  getConversations,
  getMessages,
  getSocketToken,
  getUnreadCount,
  markAsRead,
  postMessage,
  serveLocalChatFile,
  uploadChatAttachment,
} from '../controllers/chatController';

const router = Router();

router.use(authenticateToken);

router.get('/socket-token', getSocketToken);
router.get('/unread-count', getUnreadCount);
router.get('/contacts', getContacts);
router.get('/conversations', getConversations);
router.post('/conversations', createOrOpenConversation);
router.get('/conversations/:id/messages', getMessages);
router.post('/conversations/:id/messages', postMessage);
router.patch('/conversations/:id/read', markAsRead);
router.post('/upload', chatUpload.single('file'), uploadChatAttachment);
router.get('/attachment', getChatAttachment);
router.get('/files/:fileName', serveLocalChatFile);

export default router;
