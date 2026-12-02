import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { Recording } from '../models/index.js';

await mongoose.connect(config.mongoUri);
console.log(`Uploads folder: ${config.uploadDir}`);
const recs = await Recording.find().populate('speaker', 'speakerId').lean();
let missing = 0;
for (const r of recs) {
  try { await fs.access(path.join(config.uploadDir, r.filePath)); }
  catch { missing++; console.log(`MISSING  ${r._id}  ${r.speaker?.speakerId || '?'}  ${r.filePath}`); }
}
console.log(`${recs.length} recordings checked, ${missing} missing.`);
await mongoose.disconnect();
process.exit(missing ? 1 : 0);
