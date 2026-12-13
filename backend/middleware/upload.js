const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ApiError = require('../utils/ApiError');

const isProduction = process.env.NODE_ENV === 'production';
const uploadDir = isProduction
  ? '/tmp/uploads'
  : path.join(__dirname, '..', 'uploads');

try {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
} catch {
  // In strict serverless environments (e.g. Vercel read-only filesystem),
  // fall back to the writable /tmp directory at runtime.
  const fallbackDir = isProduction ? '/tmp/uploads' : uploadDir;
  try {
    fs.mkdirSync(fallbackDir, { recursive: true });
  } catch {
    // If the fallback also fails, Multer will receive the path as-is and
    // fail per-upload with a clear error instead of crashing startup.
  }
}

/**
 * The stored extension comes from the declared MIME type, never from the
 * client-supplied filename. A request cannot land an .html or .svg file in a
 * statically served folder, which removes the stored XSS path.
 */
const ALLOWED_TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const ext = ALLOWED_TYPES[file.mimetype];
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  },
});

const fileFilter = (req, file, cb) => {
  if (ALLOWED_TYPES[file.mimetype] && path.extname(file.originalname).toLowerCase() !== '.svg') {
    return cb(null, true);
  }
  cb(new ApiError(400, 'Only JPEG, PNG, WebP or GIF images are allowed'));
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 3 * 1024 * 1024, files: 1, fields: 10, parts: 15 },
});

module.exports = upload;
