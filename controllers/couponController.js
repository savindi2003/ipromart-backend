const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const factory = require('./handlerFactory');
const { coerce } = require('../utils/helper');

const { applyCouponToSubtotal } = require('../utils/couponEngine');
const { resolvePromo, applyPromoToTotals } = require('../utils/promoEngine');

exports.quote = catchAsync(async (req, res, next) => {
  const { isCart, itemObj, includingShipping, couponCode, promoToken } =
    req.body;

  if (typeof includingShipping !== 'boolean') {
    return next(new AppError('Invalid shipping flag', 400));
  }

  const settingId = process.env.SETTING_DOC_ID || 'singleton';
  const settings = await prisma.setting.findUnique({
    where: { id: settingId },
    select: { shippingFee: true },
  });
  const shippingFee = Number(settings?.shippingFee ?? 0);

  // promo token: prefer explicit promoToken, fallback to couponCode (so frontend can reuse field)
  const possibleToken = promoToken || couponCode || req.cookies?.promo_token;

  // Try resolve promo first (closed link)
  const promo = await resolvePromo(possibleToken);

  let subtotalAmount = 0;
  let targetProductSubtotal = 0; // subtotal only for promo’s product

  if (isCart) {
    const userCart = await prisma.cart.findUnique({
      where: { customer: req.user._id },
      include: {
        cartItems: {
          include: { Product: { select: { id: true, finalPrice: true } } },
        },
      },
    });

    if (!userCart || userCart.cartItems.length === 0) {
      return next(new AppError('Cart is empty', 400));
    }

    subtotalAmount = userCart.cartItems.reduce((acc, item) => {
      const p = item.Product;
      if (!p) throw new AppError('Invalid product in cart', 400);
      return acc + Number(p.finalPrice) * Number(item.quantity);
    }, 0);

    if (promo) {
      targetProductSubtotal = userCart.cartItems.reduce((acc, item) => {
        const p = item.Product;
        if (!p) return acc;
        if (p.id !== promo.product) return acc;
        return acc + Number(p.finalPrice) * Number(item.quantity);
      }, 0);
    }
  } else {
    const itemId = itemObj?.item?._id || itemObj?.item?.id;
    const qty = Number(itemObj?.quantity);

    if (!itemId || !Number.isInteger(qty) || qty <= 0) {
      return next(new AppError('Invalid item object', 400));
    }

    const product = await prisma.product.findUnique({
      where: { id: itemId },
      select: { id: true, finalPrice: true },
    });
    if (!product) return next(new AppError('Product not found', 404));

    subtotalAmount = Number(product.finalPrice) * qty;

    if (promo && promo.product === product.id) {
      targetProductSubtotal = subtotalAmount;
    }
  }

  // discount logic (promo takes priority; no stacking)
  let discountAmount = 0;
  let appliedCode = null;
  let appliedType = null;
  let couponReason = null;

  if (promo) {
    const promoResult = await applyPromoToTotals({
      token: possibleToken,
      subtotalAmount,
      targetProductSubtotal,
    });

    discountAmount = Number(promoResult.discountAmount || 0);
    appliedCode = promoResult.couponCode || null;
    appliedType = 'PROMO_LINK';
    couponReason = null;
  } else {
    const couponResult = await applyCouponToSubtotal(
      couponCode,
      subtotalAmount,
    );
    discountAmount = couponResult.valid
      ? Number(couponResult.discountAmount || 0)
      : 0;
    appliedCode = couponResult.valid ? couponResult.code : null;
    appliedType = couponResult.valid ? 'COUPON_CODE' : null;
    couponReason = couponResult.reason;
  }

  let total = Math.max(0, Number(subtotalAmount) - Number(discountAmount));
  if (includingShipping) total += shippingFee;

  res.status(200).json({
    status: 'success',
    subtotalAmount: Number(Number(subtotalAmount).toFixed(2)),
    shippingFee: includingShipping ? Number(Number(shippingFee).toFixed(2)) : 0,
    discountAmount: Number(Number(discountAmount).toFixed(2)),
    total: Number(Number(total).toFixed(2)),
    coupon: {
      valid: Boolean(discountAmount > 0),
      code:
        appliedCode ||
        (couponCode ? String(couponCode).trim().toUpperCase() : ''),
      type: appliedType,
      reason: couponReason,
    },
  });
});

// GET /coupons
exports.getAllCoupons = factory.getAllPrisma(prisma.coupon, {
  containsFields: ['code'],
  defaultOrderBy: [{ createdAt: 'desc' }],
});

// POST /coupons
const parseOptionalDate = (v) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? 'INVALID' : d;
};

exports.createCoupon = catchAsync(async (req, res, next) => {
  const data = coerce(
    { ...req.body },
    { floats: ['minSubtotal', 'discountAmount'], bools: ['isActive'] },
  );

  data.code = String(data.code || '')
    .trim()
    .toUpperCase();

  const expiresAt = parseOptionalDate(data.expiresAt);
  if (expiresAt === 'INVALID') {
    return next(new AppError('Invalid expiresAt date', 400));
  }

  const doc = await prisma.coupon.create({
    data: {
      code: data.code,
      minSubtotal: data.minSubtotal ?? 0,
      discountAmount: data.discountAmount,
      isActive: data.isActive ?? true,
      expiresAt: expiresAt === undefined ? undefined : expiresAt,
    },
  });

  const { id, ...rest } = doc;
  res
    .status(201)
    .json({ status: 'success', data: { data: { _id: id, ...rest } } });
});

// PATCH /coupons/:id  (needs coerce, because form inputs often come as strings)
exports.updateCoupon = catchAsync(async (req, res, next) => {
  const data = coerce(
    { ...req.body },
    {
      floats: ['minSubtotal', 'discountAmount'],
      bools: ['isActive'],
    },
  );

  if (data.code !== undefined) {
    data.code = String(data.code || '')
      .trim()
      .toUpperCase();
  }

  if (data.expiresAt !== undefined) {
    const expiresAt = parseOptionalDate(data.expiresAt);
    if (expiresAt === 'INVALID') {
      return next(new AppError('Invalid expiresAt date', 400));
    }
    data.expiresAt = expiresAt;
  }

  try {
    const doc = await prisma.coupon.update({
      where: { id: req.params.id },
      data,
    });

    const { id, ...rest } = doc;

    res.status(200).json({
      status: 'success',
      data: {
        data: { _id: id, ...rest },
      },
    });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});

// DELETE /coupons/:id
exports.deleteCoupon = factory.deleteOnePrisma(prisma.coupon);
