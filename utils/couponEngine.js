// const Coupon = require('../models/couponModel');

// const toCents = (v) => Math.round(Number(v || 0) * 100);
// const fromCents = (c) => Number((c / 100).toFixed(2));
// const normalize = (code) =>
//   String(code || '')
//     .trim()
//     .toUpperCase();

// exports.applyCouponToSubtotal = async (couponCode, subtotal) => {
//   const code = normalize(couponCode);
//   const subtotalC = toCents(subtotal);

//   if (!code) {
//     return { valid: false, code: '', discountAmount: 0, reason: 'NO_CODE' };
//   }

//   const coupon = await Coupon.findOne({ code, isActive: true });
//   if (!coupon) {
//     return { valid: false, code, discountAmount: 0, reason: 'NOT_FOUND' };
//   }

//   const minC = toCents(coupon.minSubtotal);
//   if (subtotalC < minC) {
//     return { valid: false, code, discountAmount: 0, reason: 'MIN_NOT_MET' };
//   }

//   const discountC = Math.min(toCents(coupon.discountAmount), subtotalC);
//   return {
//     valid: true,
//     code: coupon.code,
//     discountAmount: fromCents(discountC),
//     coupon, // if you ever want to show minSubtotal/discount
//   };
// };

const prisma = require('./prismaClient');

const toCents = (v) => Math.round(Number(v || 0) * 100);
const fromCents = (c) => Number((c / 100).toFixed(2));
const normalize = (code) =>
  String(code || '')
    .trim()
    .toUpperCase();

exports.applyCouponToSubtotal = async (couponCode, subtotal) => {
  const code = normalize(couponCode);
  const subtotalC = toCents(subtotal);

  if (!code) {
    return { valid: false, code: '', discountAmount: 0, reason: 'NO_CODE' };
  }

  const coupon = await prisma.coupon.findFirst({ where: { code } });

  if (!coupon) {
    return { valid: false, code, discountAmount: 0, reason: 'NOT_FOUND' };
  }

  if (!coupon.isActive) {
    return { valid: false, code, discountAmount: 0, reason: 'INACTIVE' };
  }

  const now = new Date();
  if (coupon.expiresAt && now > coupon.expiresAt) {
    return { valid: false, code, discountAmount: 0, reason: 'EXPIRED' };
  }

  const minC = toCents(coupon.minSubtotal);
  if (subtotalC < minC) {
    return { valid: false, code, discountAmount: 0, reason: 'MIN_NOT_MET' };
  }

  const discountC = Math.min(toCents(coupon.discountAmount), subtotalC);

  return {
    valid: discountC > 0,
    code: coupon.code,
    discountAmount: fromCents(discountC),
    reason: null,
    coupon,
  };
};
