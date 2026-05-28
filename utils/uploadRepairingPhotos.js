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
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

exports.uploadRepairPhotos = upload.array('photos', 5);

exports.processRepairPhotos = async (req, res, next) => {
  try {
    //Guard
    if (!req.files || !req.files.length) return next();

    if (req.files.length > 5) {
      return next(new AppError('You can upload up to 5 photos', 400));
    }

    const uploads = await Promise.all(
      req.files.map((file, i) => {
        const buf = file.buffer;
        if (!buf || buf.length === 0)
          return next(new AppError(`Invalid image file index ${i}`, 400));
        return uploadToCloudinary(buf, 'repairs/photos', {}, true);
      }),
    );

    req.body.photos = uploads.map((u) => u.secure_url);

    next();
  } catch (err) {
    next(err);
  }
};
