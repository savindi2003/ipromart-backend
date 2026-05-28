const multer = require('multer');
const { uploadToCloudinary } = require('../utils/uploadImage');
const HeroSlide = require('../models/heroSlideModel');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const factory = require('./handlerFactory');
const prisma = require('../utils/prismaClient');

// Configure multer
const storage = multer.memoryStorage();
const fileFilter = (req, file, cb) =>
  file.mimetype.startsWith('image')
    ? cb(null, true)
    : cb(new AppError('Not an image!', 400), false);
const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

exports.uploadHeroImage = upload.single('image');

exports.processHeroImage = catchAsync(async (req, res, next) => {
  if (!req.file) return next();

  const result = await uploadToCloudinary(req.file.buffer, 'hero/hero_slides', {
    width: 1280,
    height: 720,
  });

  req.body.image = result.secure_url;
  next();
});

exports.countCheck = catchAsync(async (req, res, next) => {
  const currentSlideCount = await prisma.heroSlide.count();

  if (currentSlideCount >= 10) {
    return next(new AppError('Cannot add more than 10 hero slides', 400));
  }
  next();
});

exports.getAllHeroSlides = factory.getAllPrisma(prisma.heroSlide);
exports.getHeroSlide = factory.getOne(HeroSlide);
exports.createHeroSlide = factory.createOnePrisma(prisma.heroSlide, {
  ints: ['order'],
});
exports.updateHeroSlide = factory.updateOnePrisma(prisma.heroSlide);
exports.deleteHeroSlide = factory.deleteOnePrisma(prisma.heroSlide);
