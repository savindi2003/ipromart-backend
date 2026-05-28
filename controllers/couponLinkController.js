const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const { generateTokenPair } = require('../utils/promoEngine');
const { coerce } = require('../utils/helper');

const toMongo = (doc) => {
  if (!doc) return doc;
  const { id, ...rest } = doc;
  return { _id: id, ...rest };
};

// POST /api/v1/coupon-links
exports.createCouponLink = catchAsync(async (req, res, next) => {
  // tolerate common misspelling from frontend: maxRedemtions
  const rawBody = { ...req.body };
  if (
    rawBody.maxRedemptions === undefined &&
    rawBody.maxRedemtions !== undefined
  ) {
    rawBody.maxRedemptions = rawBody.maxRedemtions;
  }

  const body = coerce(rawBody, {
    bools: ['isActive'],
    ints: ['maxRedemptions', 'perCustomerLimit'],
  });

  // allow clearing with explicit null; avoid NaN from coerce()
  if (req.body.maxRedemptions === null) body.maxRedemptions = null;
  if (req.body.perCustomerLimit === null) body.perCustomerLimit = null;
  if (Number.isNaN(body.maxRedemptions)) body.maxRedemptions = undefined;
  if (Number.isNaN(body.perCustomerLimit)) body.perCustomerLimit = undefined;

  if (
    body.maxRedemptions !== undefined &&
    body.maxRedemptions !== null &&
    body.maxRedemptions < 1
  ) {
    return next(new AppError('maxRedemptions must be >= 1', 400));
  }
  if (
    body.perCustomerLimit !== undefined &&
    body.perCustomerLimit !== null &&
    body.perCustomerLimit < 1
  ) {
    return next(new AppError('perCustomerLimit must be >= 1', 400));
  }

  const { couponId, productId } = body;
  if (!couponId || !productId) {
    return next(new AppError('couponId and productId are required', 400));
  }

  // ensure both exist
  const [coupon, product] = await Promise.all([
    prisma.coupon.findUnique({ where: { id: couponId } }),
    prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, slug: true },
    }),
  ]);

  if (!coupon) return next(new AppError('Coupon not found', 404));
  if (!product) return next(new AppError('Product not found', 404));

  const { token, tokenHash } = generateTokenPair();

  const promo = await prisma.couponLink.create({
    data: {
      tokenHash,
      publicCode: token, // store raw code so admin can copy later

      couponId,
      product: productId,
      isActive: body.isActive ?? true,
      startsAt: body.startsAt ? new Date(body.startsAt) : undefined,
      endsAt: body.endsAt ? new Date(body.endsAt) : undefined,
      campaign: body.campaign || undefined,
      maxRedemptions:
        body.maxRedemptions === null
          ? null
          : (body.maxRedemptions ?? undefined),
      perCustomerLimit:
        body.perCustomerLimit === null
          ? null
          : (body.perCustomerLimit ?? undefined),
    },
  });

  const apiBase = `${req.protocol}://${req.get('host')}/api/v1`;
  const link = `${apiBase}/p/${token}`;

  res.status(201).json({
    status: 'success',
    data: {
      data: {
        ...toMongo(promo),
        token, // still return once (nice for UX)
        link,
      },
    },
  });
});

// GET /api/v1/coupon-links
exports.getAllCouponLinks = catchAsync(async (req, res) => {
  const docs = await prisma.couponLink.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      Coupon: { select: { id: true, code: true, discountAmount: true } },
      Product: { select: { id: true, name: true, slug: true, finalPrice: true } },
    },
  });

  res.status(200).json({
    status: 'success',
    results: docs.length,
    data: { data: docs.map(toMongo) },
  });
});

// POST /api/v1/coupon-links/:id/rotate
// Regenerates a new public code + tokenHash so admin can copy link again.
// Note: this WILL invalidate the old link token.
// We reset redeemedCount -> 0 so it's usable as a new campaign link.
exports.rotateCouponLink = catchAsync(async (req, res, next) => {
  const id = req.params.id;

  const exists = await prisma.couponLink.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!exists) return next(new AppError('No document found with that ID', 404));

  const { token, tokenHash } = generateTokenPair();

  const updated = await prisma.couponLink.update({
    where: { id },
    data: {
      tokenHash,
      publicCode: token,
      redeemedCount: 0,
      isActive: true,
    },
  });

  const apiBase = `${req.protocol}://${req.get('host')}/api/v1`;
  const link = `${apiBase}/p/${token}`;

  res.status(200).json({
    status: 'success',
    data: {
      data: {
        ...toMongo(updated),
        token,
        link,
      },
    },
  });
});

// PATCH /api/v1/coupon-links/:id
exports.updateCouponLink = catchAsync(async (req, res, next) => {
  const rawBody = { ...req.body };
  if (
    rawBody.maxRedemptions === undefined &&
    rawBody.maxRedemtions !== undefined
  ) {
    rawBody.maxRedemptions = rawBody.maxRedemtions;
  }

  const body = coerce(rawBody, {
    bools: ['isActive'],
    ints: ['maxRedemptions', 'perCustomerLimit'],
  });

  if (req.body.maxRedemptions === null) body.maxRedemptions = null;
  if (req.body.perCustomerLimit === null) body.perCustomerLimit = null;
  if (Number.isNaN(body.maxRedemptions)) body.maxRedemptions = undefined;
  if (Number.isNaN(body.perCustomerLimit)) body.perCustomerLimit = undefined;

  if (
    body.maxRedemptions !== undefined &&
    body.maxRedemptions !== null &&
    body.maxRedemptions < 1
  ) {
    return next(new AppError('maxRedemptions must be >= 1', 400));
  }
  if (
    body.perCustomerLimit !== undefined &&
    body.perCustomerLimit !== null &&
    body.perCustomerLimit < 1
  ) {
    return next(new AppError('perCustomerLimit must be >= 1', 400));
  }

  const data = {};
  if (body.isActive !== undefined) data.isActive = body.isActive;
  if (body.maxRedemptions !== undefined)
    data.maxRedemptions = body.maxRedemptions;
  if (body.perCustomerLimit !== undefined)
    data.perCustomerLimit = body.perCustomerLimit;

  if (Object.keys(data).length === 0) {
    return next(
      new AppError(
        'Provide at least one of: isActive, maxRedemptions, perCustomerLimit',
        400,
      ),
    );
  }

  try {
    const doc = await prisma.couponLink.update({
      where: { id: req.params.id },
      data,
    });

    res.status(200).json({
      status: 'success',
      data: { data: toMongo(doc) },
    });
  } catch (err) {
    if (err.code === 'P2025')
      return next(new AppError('No document found with that ID', 404));
    throw err;
  }
});

// DELETE /api/v1/coupon-links/:id
exports.deleteCouponLink = catchAsync(async (req, res, next) => {
  try {
    await prisma.couponLink.delete({ where: { id: req.params.id } });
    res.status(204).json({ status: 'success', data: null });
  } catch (err) {
    if (err.code === 'P2025')
      return next(new AppError('No document found with that ID', 404));
    throw err;
  }
});
