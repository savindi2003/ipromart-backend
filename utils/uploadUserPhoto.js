const multer = require('multer');
const AppError = require('./appError');
const { uploadToCloudinary } = require('./uploadImage');

// Memory storage
const multerStorage = multer.memoryStorage();

// File type filter
const multerFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image')) cb(null, true);
  else cb(new AppError('Not an image! Please upload only images.', 400), false);
};

// Base multer upload
const upload = multer({
  storage: multerStorage,
  fileFilter: multerFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

// Middleware: upload photo from field "photo"
exports.uploadUserPhoto = upload.single('photo');

// Factory Middleware: process user photo and upload to cloud
exports.processUserPhoto = (userType) => async (req, res, next) => {
  try {
    if (!req.file) return next();

    const photoBuffer = req.file.buffer;
    if (!photoBuffer || photoBuffer.length === 0)
      return next(new AppError('Invalid image file', 400));

    const result = await uploadToCloudinary(photoBuffer, `${userType}/photos`, {
      width: 320,
      height: 320,
    });
    req.body.photo = result.secure_url;

    next();
  } catch (err) {
    next(err);
  }
};
