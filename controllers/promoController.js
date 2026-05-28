const catchAsync = require('../utils/catchAsync');
const { resolvePromo } = require('../utils/promoEngine');
const prisma = require('../utils/prismaClient');

const buildFrontendUrl = (baseUrl, pathWithQuery) => {
  const base = baseUrl || '/';
  if (base === '/')
    return pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  const normalized = base.endsWith('/') ? base : `${base}/`;
  const path = pathWithQuery.startsWith('/')
    ? pathWithQuery.slice(1)
    : pathWithQuery;
  return `${normalized}${path}`;
};

const redirectPromoError = (req, res, { message, statusCode }) => {
  const msg = encodeURIComponent(message || 'Promo link error');
  const code = encodeURIComponent(String(statusCode || 400));
  const url = buildFrontendUrl(
    process.env.BASE_URL,
    `/promo/error?message=${msg}&statusCode=${code}`,
  );
  return res.redirect(url);
};

exports.activatePromo = catchAsync(async (req, res, next) => {
  const { token } = req.params;

  const promo = await resolvePromo(token);
  if (!promo) {
    return redirectPromoError(req, res, {
      message: 'Invalid or expired promo link',
      statusCode: 400,
    });
  }

  // Track promo link usage (increment on link visit)
  if (promo.maxRedemptions !== null && promo.maxRedemptions !== undefined) {
    const inc = await prisma.couponLink.updateMany({
      where: {
        id: promo.id,
        isActive: true,
        redeemedCount: { lt: promo.maxRedemptions },
      },
      data: { redeemedCount: { increment: 1 } },
    });

    if (inc.count === 0) {
      // best-effort: ensure it gets disabled
      await prisma.couponLink
        .update({ where: { id: promo.id }, data: { isActive: false } })
        .catch(() => {});
      return redirectPromoError(req, res, {
        message: 'Promo link redemption limit reached',
        statusCode: 400,
      });
    }

    const updated = await prisma.couponLink.findUnique({
      where: { id: promo.id },
      select: { redeemedCount: true, maxRedemptions: true },
    });

    if (
      updated &&
      updated.maxRedemptions !== null &&
      updated.maxRedemptions !== undefined &&
      updated.redeemedCount >= updated.maxRedemptions
    ) {
      await prisma.couponLink.update({
        where: { id: promo.id },
        data: { isActive: false },
      });
    }
  } else {
    await prisma.couponLink.update({
      where: { id: promo.id },
      data: { redeemedCount: { increment: 1 } },
    });
  }

  // set cookie (good)
  res.cookie('promo_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000,
  });

  // fetch product slug (because frontend route is /products/[slug])
  const product = await prisma.product.findUnique({
    where: { id: promo.product },
    select: { slug: true },
  });
  if (!product) {
    return redirectPromoError(req, res, {
      message: 'Product not found',
      statusCode: 404,
    });
  }

  // redirect to slug + include promo token (SSR will work)
  return res.redirect(
    `${process.env.BASE_URL}products/${product.slug}?promo=${token}`,
  );
});
