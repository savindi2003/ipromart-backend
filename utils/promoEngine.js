const crypto = require('crypto');
const prisma = require('./prismaClient');

const sha256 = (s) =>
  crypto.createHash('sha256').update(String(s)).digest('hex');

const toCents = (n) => Math.round(Number(n || 0) * 100);
const fromCents = (c) => Number((c / 100).toFixed(2));

const isWithinWindow = (promo, now = new Date()) => {
  if (!promo.isActive) return false;
  if (promo.startsAt && now < promo.startsAt) return false;
  if (promo.endsAt && now > promo.endsAt) return false;

  const c = promo.Coupon;
  if (!c) return false;
  if (!c.isActive) return false;
  if (c.expiresAt && now > c.expiresAt) return false;
  return true;
};

/**
 * Resolve promo token -> CouponLink + Coupon
 * NOTE: We do NOT trust frontend totals. Promo is validated here.
 */
exports.resolvePromo = async (token) => {
  if (!token) return null;

  const tokenHash = sha256(token);

  const promo = await prisma.couponLink.findFirst({
    where: { tokenHash },
    include: { Coupon: true },
  });

  if (!promo) return null;

  // Enforce maxRedemptions and deactivate link once exceeded.
  if (
    promo.maxRedemptions !== null &&
    promo.maxRedemptions !== undefined &&
    promo.redeemedCount >= promo.maxRedemptions
  ) {
    if (promo.isActive) {
      try {
        await prisma.couponLink.update({
          where: { id: promo.id },
          data: { isActive: false },
        });
      } catch (e) {
        // ignore (best-effort)
      }
    }
    return null;
  }

  if (!isWithinWindow(promo)) return null;

  return promo;
};

/**
 * Product page discount preview:
 * discount applies only to that product (closed link).
 */
exports.getPromoPriceForProduct = async ({
  token,
  productId,
  baseFinalPrice,
}) => {
  const promo = await exports.resolvePromo(token);
  if (!promo) return null;
  if (promo.product !== productId) return null;

  const baseC = toCents(baseFinalPrice);
  const discC = Math.min(toCents(promo.Coupon.discountAmount), baseC);
  const promoC = Math.max(0, baseC - discC);

  return {
    promoApplied: discC > 0,
    promoId: promo.id,
    couponCode: promo.Coupon.code,
    discountAmount: fromCents(discC),
    promoFinalPrice: fromCents(promoC),
  };
};

/**
 * Order/cart discount:
 * discount amount is capped by that product’s subtotal
 * and coupon minSubtotal is checked against whole subtotal (simple & safe).
 */
exports.applyPromoToTotals = async ({
  token,
  subtotalAmount,
  targetProductSubtotal,
}) => {
  const promo = await exports.resolvePromo(token);
  if (!promo) return { promo: null, discountAmount: 0, couponCode: null };

  const subtotalC = toCents(subtotalAmount);
  const minC = toCents(promo.Coupon.minSubtotal || 0);
  if (subtotalC < minC) {
    return { promo, discountAmount: 0, couponCode: promo.Coupon.code };
  }

  const capC = toCents(targetProductSubtotal);
  const discC = Math.min(toCents(promo.Coupon.discountAmount), capC);

  return {
    promo,
    couponCode: promo.Coupon.code,
    discountAmount: fromCents(discC),
  };
};

/**
 * Utility to create a new token + hash for DB.
 */
exports.generateTokenPair = () => {
  const token = crypto.randomBytes(24).toString('hex');
  const tokenHash = sha256(token);
  return { token, tokenHash };
};
