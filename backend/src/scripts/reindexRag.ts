import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../config/db';
import { reindexAllKnowledgeBase } from '../services/ragIndexerService';

async function main() {
  const connected = await connectDB();
  if (!connected) {
    console.error('❌ Không thể kết nối MongoDB để re-index RAG.');
    process.exit(1);
  }

  console.log('🚀 Bắt đầu đồng bộ toàn bộ cơ sở tri thức RAG vào MongoDB...');
  const result = await reindexAllKnowledgeBase();
  console.log('✅ Hoàn tất đồng bộ RAG:', JSON.stringify(result, null, 2));

  await mongoose.disconnect();
  process.exit(0);
}

main().catch(async (err) => {
  console.error('❌ Lỗi re-index RAG:', err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
