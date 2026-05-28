const multer = require('multer');
const slugify = require('slugify');
const { uploadToCloudinary } = require('../utils/uploadImage');
const prisma = require('../utils/prismaClient');
const factory = require('./handlerFactory');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const { getPromoPriceForProduct } = require('../utils/promoEngine');
const { coerce } = require('../utils/helper');

// -------------------- Multer setup --------------------
const multerStorage = multer.memoryStorage();

const multerFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image')) cb(null, true);
  else cb(new AppError('Not an image! Please upload only images.', 400), false);
};

const upload = multer({
  storage: multerStorage,
  fileFilter: multerFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

exports.uploadProductImages = upload.fields([
  { name: 'imageCover', maxCount: 1 },
  { name: 'images', maxCount: 5 },
]);

exports.processProductImages = async (req, res, next) => {
  try {
    if (!req.files) return next();

    // imageCover
    if (req.files.imageCover) {
      const coverBuffer = req.files.imageCover[0].buffer;

      if (!coverBuffer || coverBuffer.length === 0) {
        return next(new AppError('Invalid image file', 400));
      }

      const coverResult = await uploadToCloudinary(
        coverBuffer,
        'products/product_cover_images',
        { width: 800, height: 800 },
      );

      req.body.imageCover = coverResult.secure_url;
    }

    // gallery images
    if (req.files.images && req.files.images.length > 0) {
      const imagesPromises = req.files.images.map(async (file) => {
        if (!file.buffer || file.buffer.length === 0) return null;

        const result = await uploadToCloudinary(
          file.buffer,
          'products/product_images',
          { width: 800, height: 800 },
        );

        return result.secure_url;
      });

      const imageUrls = (await Promise.all(imagesPromises)).filter(Boolean);

      if (imageUrls.length > 0) {
        // PATCH: append if req.body.images already has values
        if (req.method === 'PATCH' && req.body.images) {
          const existing = Array.isArray(req.body.images)
            ? req.body.images
            : [req.body.images];
          req.body.images = [...existing, ...imageUrls];
        } else {
          req.body.images = imageUrls;
        }
      }
    }

    next();
  } catch (err) {
    next(err);
  }
};

// -------------------- Helpers --------------------
// const mapId = (doc) => {
//   if (!doc) return doc;
//   if (Array.isArray(doc)) return doc.map(mapId);

//   const out = { ...doc, _id: doc.id };
//   // keep `id` if you want; mongoose didn't have it, but frontend can ignore it
//   // delete out.id;

//   // keep included relations as-is (frontend mainly needs category.name/subcategory.name)
//   return out;
// };
const mapId = (doc) => {
  if (!doc) return doc;
  if (Array.isArray(doc)) return doc.map(mapId);

  const out = { ...doc, _id: doc.id };

  // keep FK ids (so admin forms still can use them)
  out.categoryId = doc.category;
  out.subcategoryId = doc.subcategory;

  // ✅ map Prisma relation -> frontend expected keys
  if (doc.Category) {
    out.category = { _id: doc.Category.id, name: doc.Category.name };
  }
  if (doc.Subcategory) {
    out.subcategory = { _id: doc.Subcategory.id, name: doc.Subcategory.name };
  }

  // optional: remove Prisma relation keys to avoid confusion
  delete out.Category;
  delete out.Subcategory;

  return out;
};

const normalizeStringArray = (val) => {
  if (val === undefined) return undefined;
  if (Array.isArray(val)) return val;
  return [val];
};

// -------------------- Queries --------------------

// same as: factory.getAll(Product).populate(category name + subcategory name)
exports.getAllProducts = factory.getAllPrisma(prisma.product, {
  include: {
    Category: { select: { id: true, name: true } },
    Subcategory: { select: { id: true, name: true } },
  },
});

exports.getProduct = catchAsync(async (req, res, next) => {
  const doc = await prisma.product.findUnique({
    where: { id: req.params.id },
    include: {
      Category: { select: { id: true, name: true, subcategories: true } },
    },
  });

  if (!doc) return next(new AppError('No document found with that ID', 404));

  // ✅ if query param is a real token use it, otherwise fallback to cookie
  const qp = typeof req.query.promo === 'string' ? req.query.promo : null;
  const promoToken = qp && qp !== '1' ? qp : req.cookies?.promo_token;

  const promo = promoToken
    ? await getPromoPriceForProduct({
        token: promoToken,
        productId: doc.id,
        baseFinalPrice: doc.finalPrice,
      })
    : null;

  const shaped = mapId(doc);

  // ✅ SIMPLE V1 (no frontend change):
  // override finalPrice so UI instantly shows discounted price
  if (promo?.promoApplied) {
    shaped.originalFinalPrice = shaped.finalPrice; // optional
    shaped.finalPrice = promo.promoFinalPrice; // ✅ UI already uses finalPrice
    shaped.promoApplied = true;
    shaped.promoDiscountAmount = promo.discountAmount;
    shaped.promoCouponCode = promo.couponCode;
  }

  res.status(200).json({
    status: 'success',
    data: { data: shaped },
  });
});

// same logic as mongoose create (slug + finalPrice computed)
exports.createProduct = catchAsync(async (req, res, next) => {
  // coerce types like mongoose casting did
  const body = coerce(
    { ...req.body },
    {
      floats: ['price', 'priceDiscount', 'finalPrice'],
      ints: ['availability', 'warranty', 'clicks', 'ordersCount', 'unitsSold'],
      bools: ['isUsed'],
    },
  );

  // normalize arrays (multipart can send single value as string)
  body.features = normalizeStringArray(body.features);
  body.images = normalizeStringArray(body.images);

  const { price } = body;
  const priceDiscount = body.priceDiscount ?? 0;

  if (priceDiscount >= price) {
    return next(
      new AppError('Discount must be less than the regular price', 400),
    );
  }

  const { name } = body;
  const slug = slugify(name, { lower: true });
  const finalPrice = price - (priceDiscount || 0);

  const doc = await prisma.product.create({
    data: {
      ...body,
      slug,
      finalPrice,
      // ensure scalar lists are saved correctly
      ...(body.features !== undefined ? { features: body.features } : {}),
      ...(body.images !== undefined ? { images: body.images } : {}),
    },
  });

  res.status(201).json({
    status: 'success',
    data: { data: mapId(doc) },
  });
});

// same logic as your mongoose updateProduct:
// - findById
// - delete clicks from body
// - assign changes
// - save => validators + slug + finalPrice
exports.updateProduct = catchAsync(async (req, res, next) => {
  const existing = await prisma.product.findUnique({
    where: { id: req.params.id },
  });

  if (!existing) {
    return next(new AppError('No document found with that ID', 404));
  }

  delete req.body.clicks;

  const body = coerce(
    { ...req.body },
    {
      floats: ['price', 'priceDiscount', 'finalPrice'],
      ints: ['availability', 'warranty', 'ordersCount', 'unitsSold'],
      bools: ['isUsed'],
    },
  );

  body.features = normalizeStringArray(body.features);
  body.images = normalizeStringArray(body.images);

  const price = body.price ?? existing.price;
  const priceDiscount = body.priceDiscount ?? existing.priceDiscount ?? 0;

  if (priceDiscount >= price) {
    return next(
      new AppError('Discount must be less than the regular price', 400),
    );
  }

  const name = body.name ?? existing.name;
  const slug = slugify(name, { lower: true });
  const finalPrice = price - (priceDiscount || 0);

  const data = {
    ...body,
    slug,
    finalPrice,
    ...(body.features !== undefined
      ? { features: { set: body.features } }
      : {}),
    ...(body.images !== undefined ? { images: { set: body.images } } : {}),
  };

  const doc = await prisma.product.update({
    where: { id: req.params.id },
    data,
  });

  res.status(200).json({
    status: 'success',
    data: { data: mapId(doc) },
  });
});

// same as mongoose deleteOne(Product) + pre('findOneAndDelete') cart cleanup
exports.deleteProduct = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  try {
    // remove product from all carts (mongoose pre hook equivalent)
    // (Assumes you have CartItem model with `product` field)
    await prisma.cartItem.deleteMany({
      where: { product: id },
    });

    await prisma.product.delete({ where: { id } });

    res.status(204).json({ status: 'success', data: null });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});

// exports.getProductBySlug = catchAsync(async (req, res, next) => {
//   const product = await prisma.product.findFirst({
//     where: { slug: req.params.slug },
//     include: {
//       Category: { select: { id: true, name: true, subcategories: true } },
//     },
//   });

//   if (!product) {
//     return next(new AppError('No document found with that slug', 404));
//   }

//   res.status(200).json({
//     status: 'success',
//     data: { data: mapId(product) },
//   });
// });
exports.getProductBySlug = catchAsync(async (req, res, next) => {
  const doc = await prisma.product.findFirst({
    where: { slug: req.params.slug },
    include: {
      Category: { select: { id: true, name: true } },
    },
  });

  console.log(doc);
  if (!doc) return next(new AppError('No document found with that slug', 404));

  const qp = typeof req.query.promo === 'string' ? req.query.promo : null;
  const promoToken = qp && qp !== '1' ? qp : req.cookies?.promo_token;

  const promo = promoToken
    ? await getPromoPriceForProduct({
        token: promoToken,
        productId: doc.id,
        baseFinalPrice: doc.finalPrice,
      })
    : null;

  const shaped = mapId(doc);

  if (promo?.promoApplied) {
    shaped.originalFinalPrice = shaped.finalPrice; // optional
    shaped.finalPrice = promo.promoFinalPrice; // ✅ immediate UI change
    shaped.promoApplied = true;
    shaped.promoDiscountAmount = promo.discountAmount;
    shaped.promoCouponCode = promo.couponCode;
  }

  res.status(200).json({
    status: 'success',
    data: { data: shaped },
  });
});

exports.getProductBySubcategoryName = catchAsync(async (req, res, next) => {
  const { subcategoryName, categoryId } = req.params;

  // Step 1: Check category exists + has subcategory name
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, subcategories: true },
  });

  if (!category) {
    return next(
      new AppError(
        `No category ${categoryId} with subcategory ${subcategoryName}`,
        404,
      ),
    );
  }

  const subExists = await prisma.subcategory.findFirst({
    where: {
      id: { in: category.subcategories || [] },
      name: { equals: subcategoryName.toLowerCase(), mode: 'insensitive' },
    },
    select: { id: true },
  });

  if (!subExists) {
    return next(
      new AppError(
        `No category ${categoryId} with subcategory ${subcategoryName}`,
        404,
      ),
    );
  }

  // Step 2: Get products linked to this category (same as your code)
  const products = await prisma.product.findMany({
    where: { category: categoryId },
    include: {
      Category: { select: { id: true, name: true, subcategories: true } },
    },
  });

  if (!products || products.length === 0) {
    return next(
      new AppError(
        `No products found in category ${categoryId} with subcategory ${subcategoryName}`,
        404,
      ),
    );
  }

  res.status(200).json({
    status: 'success',
    results: products.length,
    data: { data: mapId(products) },
  });
});

exports.incrementProductClicksBySlug = catchAsync(async (req, res, next) => {
  const { slug } = req.params;

  const result = await prisma.product.updateMany({
    where: { slug },
    data: { clicks: { increment: 1 } },
  });

  if (result.count === 0) {
    return next(new AppError('No product found with that slug', 404));
  }

  res.status(204).json({ status: 'success' });
});
