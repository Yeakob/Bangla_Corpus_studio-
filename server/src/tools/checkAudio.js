import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Recording } from '../models/index.js';
import { isCloudStorage, objectExists } from '../utils/storage.js';

await mongoose.connect(config.mongoUri);
console.log(
  isCloudStorage()
    ? `Storage: Supabase (${config.supabaseBucket}) + local fallback (${config.uploadDir})`
    : `Uploads folder: ${config.uploadDir}`
);
const recs = await Recording.find().populate('speaker', 'speakerId').lean();
let missing = 0;
for (const r of recs) {
  if (!(await objectExists(r.filePath))) {
    missing++;
    console.log(`MISSING  ${r._id}  ${r.speaker?.speakerId || '?'}  ${r.filePath}`);
  }
}
console.log(`${recs.length} recordings checked, ${missing} missing.`);
await mongoose.disconnect();
process.exit(missing ? 1 : 0);
