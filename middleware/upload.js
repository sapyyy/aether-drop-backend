import multer from 'multer';

// Use memory storage for direct streaming to Cloudflare R2
const storage = multer.memoryStorage();

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB per file

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 10 // Up to 10 files per drop
  },
  fileFilter: (req, file, cb) => {
    // All file types allowed under 50MB (Universal 50MB relay)
    cb(null, true);
  }
});
