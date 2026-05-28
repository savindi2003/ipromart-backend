const crypto = require('crypto');

const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const Email = require('../utils/email');

const { resolvePromo, applyPromoToTotals } = require('../utils/promoEngine');
const {
  normalizePointsSettings,
  toSafeInt,
  calcRedeemQuote,
  calcEarnedPoints,
} = require('../utils/pointsEngine');
// ---------------- helpers ----------------

function generatePayHereHash(
  merchantId,
  orderId,
  amount,
  currency,
  statusCode,
  merchantSecret,
) {
  const formattedAmount = Number(amount).toFixed(2);
  const hashedSecret = crypto
    .createHash('md5')
    .update(merchantSecret)
    .digest('hex')
    .toUpperCase();

  const raw =
    merchantId +
    orderId +
    formattedAmount +
    currency +
    (statusCode ?? '') +
    hashedSecret;

  return crypto.createHash('md5').update(raw).digest('hex').toUpperCase();
}

const normalizeCouponCode = (code) =>
  String(code || '')
    .trim()
    .toUpperCase();

async function getCouponDiscount(couponCode, subtotalAmount) {
  const code = normalizeCouponCode(couponCode);

  if (!code) {
    return { valid: false, code: '', discountAmount: 0, reason: 'NO_CODE' };
  }

  const coupon = await prisma.coupon.findFirst({
    where: { code, isActive: true },
  });

  if (!coupon) {
    return { valid: false, code, discountAmount: 0, reason: 'NOT_FOUND' };
  }

  const subtotal = Number(subtotalAmount || 0);
  const minSubtotal = Number(coupon.minSubtotal || 0);

  if (subtotal < minSubtotal) {
    return {
      valid: false,
      code,
      discountAmount: 0,
      reason: 'MIN_NOT_MET',
      minSubtotal,
    };
  }

  const configured = Number(coupon.discountAmount || 0);
  const discountAmount = Math.min(configured, subtotal);

  return {
    valid: true,
    code: coupon.code,
    discountAmount,
    minSubtotal,
    configured,
  };
}

const buildProductStatIncrements = (orderItems) => {
  const increments = orderItems.reduce((acc, item) => {
    const id = String(item.product);
    const prev = acc[id] ?? { ordersInc: 0, unitsInc: 0 };

    acc[id] = {
      ordersInc: 1, // once per order per product
      unitsInc: prev.unitsInc + item.quantity,
    };
    return acc;
  }, {});

  return Object.entries(increments).map(([productId, inc]) => ({
    productId,
    ordersInc: inc.ordersInc,
    unitsInc: inc.unitsInc,
  }));
};

// Order email needs: orderItems[].product.name
const shapeOrderForEmail = (order) => {
  if (!order) return order;

  return {
    ...order,
    orderItems: (order.orderItems || []).map((it) => ({
      ...it,
      product: it.Product || null,
      Product: undefined,
    })),
  };
};

exports.createSession = catchAsync(async (req, res, next) => {
  const {
    isCart,
    customer: customerFromBody,
    itemObj,
    includingShipping,
    couponCode,
    promoToken, // ✅ NEW (optional). If not sent, we'll fallback to couponCode
    redeemPoints, // ✅ NEW
  } = req.body;

  if (typeof includingShipping !== 'boolean') {
    return next(new AppError('Invalid shipping flag', 400));
  }

  // ✅ Prefer authenticated customer, fallback to body._id (legacy)
  let customer = req.user;
  if (!customer) {
    const bodyId = customerFromBody?._id;
    if (!bodyId) return next(new AppError('Missing customer', 400));

    customer = await prisma.customer.findFirst({
      where: { id: bodyId, active: { not: false } },
      include: { shippingAddresses: true },
    });

    if (!customer) return next(new AppError('Customer not found', 404));
  } else if (
    customerFromBody?._id &&
    String(customerFromBody._id) !== String(customer._id)
  ) {
    return next(new AppError('Customer mismatch', 403));
  } else {
    // protect() currently doesn't include shippingAddresses, so fetch full customer here
    customer = await prisma.customer.findFirst({
      where: { id: customer.id || customer._id, active: { not: false } },
      include: { shippingAddresses: true },
    });
    if (!customer) return next(new AppError('Customer not found', 404));
  }

  const settingId = process.env.SETTING_DOC_ID || 'singleton';
  const settingsDoc = await prisma.setting.findUnique({
    where: { id: settingId },
  });
  const shippingFee = Number(settingsDoc?.shippingFee ?? 0);

  const pointsSettings = normalizePointsSettings(settingsDoc);

  const defaultAddress = customer.shippingAddresses?.find(
    (addr) => addr.isDefault === true,
  );

  if (!defaultAddress) {
    return next(new AppError('No default shipping address found', 400));
  }

  let subtotalAmount = 0;
  let itemsDescription = '';
  let orderType = '';
  let pendingOrderCart = [];
  let pendingOrderSingleItem = null;

  if (isCart) {
    // 🛒 Cart Mode
    const userCart = await prisma.cart.findUnique({
      where: { customer: customer.id },
      include: {
        cartItems: {
          include: {
            Product: true,
          },
        },
      },
    });

    if (!userCart || userCart.cartItems.length === 0) {
      return next(new AppError('Cart is empty', 400));
    }

    pendingOrderCart = userCart.cartItems.map((item) => {
      const product = item.Product;
      if (!product) throw new AppError('Invalid product in cart', 400);

      return {
        product: product.id,
        name: product.name,
        img: product.imageCover,
        quantity: item.quantity,
        priceAtAddTime: product.finalPrice, // keep same logic
      };
    });

    subtotalAmount = userCart.cartItems.reduce((acc, item) => {
      const product = item.Product;
      if (!product) throw new AppError('Invalid product in cart', 400);
      return acc + Number(product.finalPrice) * Number(item.quantity);
    }, 0);

    itemsDescription = `Cart items (${userCart.cartItems.length})`;
    orderType = 'cart';
  } else {
    // 🛒 Single Item (Buy Now)
    if (!itemObj?.item?._id || !itemObj?.quantity) {
      return next(new AppError('Invalid item object', 400));
    }

    const product = await prisma.product.findUnique({
      where: { id: itemObj.item._id },
    });

    if (!product) return next(new AppError('Product not found', 404));

    const quantity = Number(itemObj.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return next(new AppError('Invalid quantity', 400));
    }

    if (product.availability < quantity) {
      return next(new AppError('Insufficient stock', 400));
    }

    subtotalAmount = Number(product.finalPrice) * quantity;
    itemsDescription = `${product.name} x${quantity}`;
    orderType = 'single';
    pendingOrderSingleItem = {
      item: product.id,
      name: product.name,
      img: product.imageCover,
      quantity,
      priceAtPurchase: product.finalPrice,
    };
  }

  // =========================================================
  // ✅ STEP 5: Promo-link discount (priority) OR normal coupon
  // Place it HERE (exactly where you currently apply coupon)
  // =========================================================
  const possibleToken = promoToken || couponCode || req.cookies?.promo_token;

  const promo = await resolvePromo(possibleToken);

  let couponResult = null;
  let discountAmount = 0;

  if (promo) {
    // promo applies ONLY to promo.product, cap discount by that product subtotal
    let targetProductSubtotal = 0;

    if (orderType === 'cart') {
      targetProductSubtotal = pendingOrderCart.reduce((acc, it) => {
        if (String(it.product) !== String(promo.product)) return acc;
        return acc + Number(it.priceAtAddTime) * Number(it.quantity);
      }, 0);
    } else {
      // single item
      // eslint-disable-next-line no-lonely-if
      if (String(pendingOrderSingleItem?.item) === String(promo.product)) {
        targetProductSubtotal =
          Number(pendingOrderSingleItem.priceAtPurchase) *
          Number(pendingOrderSingleItem.quantity);
      }
    }

    const promoResult = await applyPromoToTotals({
      token: possibleToken,
      subtotalAmount,
      targetProductSubtotal,
    });

    discountAmount = Number(promoResult.discountAmount || 0);

    // shape like your old couponResult so frontend stays same
    couponResult = {
      valid: discountAmount > 0,
      code: promoResult.couponCode || promo?.Coupon?.code,
      discountAmount,
      reason: discountAmount > 0 ? 'PROMO_LINK' : 'MIN_NOT_MET',
      minSubtotal: promo?.Coupon?.minSubtotal ?? 0,
    };
  } else {
    // normal coupon path (unchanged)
    couponResult = await getCouponDiscount(couponCode, subtotalAmount);

    discountAmount = couponResult.valid
      ? Number(couponResult.discountAmount || 0)
      : 0;
  }

  const orderId = `ORDER_${Date.now()}`;

  // ---------------- points reservation + pending order create (transaction) ----------------
  const requestedPoints = toSafeInt(redeemPoints, 0);

  const result = await prisma.$transaction(async (tx) => {
    const freshCustomer = await tx.customer.findUnique({
      where: { id: customer.id },
      select: { id: true, pointsBalance: true, pointsReserved: true },
    });

    if (!freshCustomer) throw new AppError('Customer not found', 404);

    // stacking rule (V1)
    if (
      requestedPoints > 0 &&
      !pointsSettings.pointsAllowWithCoupon &&
      couponResult?.valid
    ) {
      throw new AppError(
        'Points cannot be combined with coupons/promos (V1)',
        400,
      );
    }

    let pointsRedeemedFinal = 0;
    let pointsDiscountAmount = 0;

    if (pointsSettings.pointsEnabled && requestedPoints > 0) {
      const quote = calcRedeemQuote({
        subtotalAmount,
        discountAmount,
        pointsBalance: freshCustomer.pointsBalance,
        settings: pointsSettings,
      });

      const minRedeem = toSafeInt(pointsSettings.pointsMinRedeemPoints, 0);

      if (minRedeem > 0 && freshCustomer.pointsBalance < minRedeem) {
        throw new AppError(
          `You need at least ${minRedeem} points available to redeem`,
          400,
        );
      }

      if (requestedPoints > quote.usablePoints) {
        throw new AppError(
          `You can use up to ${quote.usablePoints} points for this order`,
          400,
        );
      }

      pointsRedeemedFinal = requestedPoints;
      pointsDiscountAmount = pointsRedeemedFinal * quote.pointValueRs;

      // reserve points (balance -> reserved)
      await tx.customer.update({
        where: { id: freshCustomer.id },
        data: {
          pointsBalance: { decrement: pointsRedeemedFinal },
          pointsReserved: { increment: pointsRedeemedFinal },
        },
      });

      await tx.pointsTransaction.create({
        data: {
          customer: freshCustomer.id,
          orderCode: orderId,
          type: 'Redeem',
          status: 'Pending',
          points: pointsRedeemedFinal,
          note: 'Reserved for PayHere checkout',
        },
      });
    }

    // final amount
    let finalAmount = Math.max(
      0,
      Number(subtotalAmount) -
        Number(discountAmount) -
        Number(pointsDiscountAmount),
    );

    if (includingShipping) finalAmount += shippingFee;

    await tx.pendingOrder.create({
      data: {
        orderId,
        customer: customer.id,
        type: orderType,

        cart: orderType === 'cart' ? pendingOrderCart : [],
        singleItem: orderType === 'single' ? pendingOrderSingleItem : null,

        total: Number(finalAmount.toFixed(2)),
        subtotalAmount: Number(Number(subtotalAmount).toFixed(2)),
        discountAmount: Number(Number(discountAmount).toFixed(2)),
        couponCode: couponResult?.valid ? couponResult.code : undefined,

        // ✅ points
        pointsRedeemed: pointsRedeemedFinal,
        pointsDiscountAmount: Number(Number(pointsDiscountAmount).toFixed(2)),

        includingShipping,
        shippingFee: includingShipping ? shippingFee : 0,
        shippingAddress: {
          street: defaultAddress.street,
          city: defaultAddress.city,
          mobileNumber: defaultAddress.mobileNumber,
        },
      },
    });

    return {
      finalAmount,
      pointsRedeemedFinal,
      pointsDiscountAmount,
    };
  });

  const hash = generatePayHereHash(
    process.env.PAYHERE_MID,
    orderId,
    Number(result.finalAmount).toFixed(2),
    'LKR',
    '',
    process.env.PAYHERE_SECRET,
  );

  const notifyUrl =
    process.env.PAYHERE_NOTIFY_URL ||
    'https://8e137d7e6775.ngrok-free.app/api/v1/payhere/notify';

  const payhereParams = {
    sandbox: true,
    merchant_id: process.env.PAYHERE_MID,
    return_url: `${process.env.BASE_URL}payment/success?orderId=${orderId}`,
    cancel_url: `${process.env.BASE_URL}payment/cancel?orderId=${orderId}`,
    notify_url: notifyUrl,
    order_id: orderId,
    items: itemsDescription,
    amount: Number(result.finalAmount).toFixed(2),
    currency: 'LKR',
    first_name: customer?.firstName,
    last_name: customer?.lastName,
    email: customer.email,
    phone: defaultAddress.mobileNumber,
    address: defaultAddress.street,
    city: defaultAddress.city,
    country: 'Sri Lanka',
    hash,
  };

  res.json({
    payhereParams,
    coupon: {
      valid: couponResult?.valid,
      code: couponResult?.valid
        ? couponResult.code
        : normalizeCouponCode(couponCode),
      discountAmount: Number(Number(discountAmount).toFixed(2)),
      reason: couponResult?.reason,
      minSubtotal: couponResult?.minSubtotal,
    },
    points: {
      enabled: pointsSettings.pointsEnabled,
      redeemed: result.pointsRedeemedFinal,
      discountAmount: Number(Number(result.pointsDiscountAmount).toFixed(2)),
      pointValueRs: pointsSettings.pointsValueRs,
      capPercent: pointsSettings.pointsRedeemCapPercent,
    },
    amounts: {
      subtotalAmount: Number(Number(subtotalAmount).toFixed(2)),
      shippingFee: includingShipping
        ? Number(Number(shippingFee).toFixed(2))
        : 0,
      couponDiscountAmount: Number(Number(discountAmount).toFixed(2)),
      pointsDiscountAmount: Number(
        Number(result.pointsDiscountAmount).toFixed(2),
      ),
      total: Number(Number(result.finalAmount).toFixed(2)),
    },
  });
});

exports.createNotify = catchAsync(async (req, res, next) => {
  const {
    order_id: orderId,
    status_code: statusCode,
    md5sig,
    merchant_id: merchantId,
    payhere_amount: payhereAmount,
    payhere_currency: payhereCurrency,
  } = req.body;

  if (statusCode !== '2') {
    return next(new AppError('Payment not successful', 400));
  }

  const hash = generatePayHereHash(
    merchantId,
    orderId,
    Number(payhereAmount).toFixed(2),
    payhereCurrency,
    statusCode,
    process.env.PAYHERE_SECRET,
  );

  if (hash !== md5sig) {
    return next(new AppError('Invalid signature', 403));
  }

  // Idempotent behavior: if order already exists, return success
  const orderExists = await prisma.order.findUnique({ where: { orderId } });
  if (orderExists) {
    return res.status(200).json({ status: 'success' });
  }

  const pending = await prisma.pendingOrder.findUnique({
    where: { orderId },
    include: {
      Customer: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
    },
  });

  if (!pending) {
    return next(new AppError('Pending order not found', 404));
  }

  // ✅ Amount mismatch safety
  const expected = Number(pending.total || 0).toFixed(2);
  const received = Number(payhereAmount || 0).toFixed(2);
  if (expected !== received) {
    return next(new AppError('Paid amount mismatch', 400));
  }

  const cartItems = Array.isArray(pending.cart) ? pending.cart : [];
  const singleItem = pending.singleItem || null;

  const orderItems =
    pending.type === 'cart'
      ? cartItems.map((item) => ({
          product: item.product,
          name: item.name,
          img: item.img,
          quantity: item.quantity,
          priceAtPurchase: item.priceAtAddTime,
        }))
      : [
          {
            product: singleItem?.item,
            name: singleItem?.name,
            img: singleItem?.img,
            quantity: singleItem?.quantity,
            priceAtPurchase: singleItem?.priceAtPurchase,
          },
        ];

  const settingId = process.env.SETTING_DOC_ID || 'singleton';

  let createdOrder;

  await prisma.$transaction(async (tx) => {
    const settingsDoc = await tx.setting.findUnique({
      where: { id: settingId },
    });
    const pointsSettings = normalizePointsSettings(settingsDoc);

    // Earn points (pending until Delivered)
    const earnedPoints = pointsSettings.pointsEnabled
      ? calcEarnedPoints({
          subtotalAmount: pending.subtotalAmount || 0,
          discountAmount: pending.discountAmount || 0,
          pointsDiscountAmount: pending.pointsDiscountAmount || 0,
          settings: pointsSettings,
        })
      : 0;

    createdOrder = await tx.order.create({
      data: {
        customer: pending.customer,
        orderId: pending.orderId,
        shippingAddress: pending.shippingAddress,
        paymentMethod: 'Card',
        paymentStatus: 'Paid',
        orderStatus: 'Pending',
        shippingFee: pending.shippingFee || 0,

        subtotalAmount: pending.subtotalAmount || 0,
        discountAmount: pending.discountAmount || 0,
        couponCode: pending.couponCode || undefined,

        // ✅ points snapshot
        pointsRedeemed: pending.pointsRedeemed || 0,
        pointsDiscountAmount: pending.pointsDiscountAmount || 0,
        pointsEarned: earnedPoints,

        totalAmount: Number(pending.total || 0),

        orderItems: {
          create: orderItems.map((it) => ({
            product: it.product,
            name: it.name,
            img: it.img,
            quantity: it.quantity,
            priceAtPurchase: it.priceAtPurchase,
          })),
        },

        orderStatusHistory: {
          create: [{ status: 'Pending', changedAt: new Date() }],
        },
      },
      include: {
        orderItems: {
          include: { Product: { select: { id: true, name: true } } },
        },
      },
    });

    // ✅ Activate reserved redeem (Pending -> Active) and release reserved bucket
    const redeemed = Number(pending.pointsRedeemed || 0);
    if (redeemed > 0) {
      const redeemTxn = await tx.pointsTransaction.findFirst({
        where: {
          customer: pending.customer,
          orderCode: pending.orderId,
          type: 'Redeem',
          status: 'Pending',
        },
        select: { id: true },
      });

      if (redeemTxn) {
        await tx.pointsTransaction.update({
          where: { id: redeemTxn.id },
          data: { status: 'Active', activatedAt: new Date() },
        });

        await tx.customer.update({
          where: { id: pending.customer },
          data: { pointsReserved: { decrement: redeemed } },
        });
      }
    }

    // ✅ Create Earn transaction (Pending) + increment customer.pending
    if (earnedPoints > 0) {
      await tx.pointsTransaction.create({
        data: {
          customer: pending.customer,
          orderCode: pending.orderId,
          type: 'Earn',
          status: 'Pending',
          points: earnedPoints,
          note: 'Earned from order (pending until Delivered)',
        },
      });

      await tx.customer.update({
        where: { id: pending.customer },
        data: { pointsPending: { increment: earnedPoints } },
      });
    }

    // Update product stats
    const incs = buildProductStatIncrements(orderItems);
    if (incs.length) {
      await Promise.all(
        incs.map((x) =>
          tx.product.update({
            where: { id: x.productId },
            data: {
              ordersCount: { increment: x.ordersInc },
              unitsSold: { increment: x.unitsInc },
            },
          }),
        ),
      );
    }

    // Clear cart
    if (pending.type === 'cart') {
      const cart = await tx.cart.findUnique({
        where: { customer: pending.customer },
        select: { id: true },
      });

      if (cart) {
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      }
    }

    // delete pending order
    await tx.pendingOrder.delete({ where: { orderId: pending.orderId } });
  });

  // Send order email (do not fail notify if email fails)
  try {
    const customer = pending.Customer;
    await new Email(customer, shapeOrderForEmail(createdOrder)).sendOrder();
  } catch (e) {
    console.log('WARN: Order email failed (ignored):', e?.message || e);
  }

  return res.status(200).json({ status: 'success' });
});

exports.cancelPendingOrder = catchAsync(async (req, res, next) => {
  const { orderId } = req.body;
  const customerId = req.user?.id || req.user?._id;

  if (!orderId) return next(new AppError('Missing orderId', 400));

  const pending = await prisma.pendingOrder.findUnique({ where: { orderId } });
  if (!pending) return res.status(200).json({ status: 'success' });

  if (String(pending.customer) !== String(customerId)) {
    return next(new AppError('Forbidden', 403));
  }

  await prisma.$transaction(async (tx) => {
    const redeemed = Number(pending.pointsRedeemed || 0);

    if (redeemed > 0) {
      await tx.customer.update({
        where: { id: customerId },
        data: {
          pointsReserved: { decrement: redeemed },
          pointsBalance: { increment: redeemed },
        },
      });

      await tx.pointsTransaction.updateMany({
        where: {
          customer: customerId,
          orderCode: orderId,
          type: 'Redeem',
          status: 'Pending',
        },
        data: { status: 'Cancelled', cancelledAt: new Date() },
      });
    }

    await tx.pendingOrder.delete({ where: { orderId } });
  });

  res.status(200).json({ status: 'success' });
});

exports.createRepairSession = catchAsync(async (req, res, next) => {
  const { jobId, totalAmount } = req.body;
  if (!jobId) return next(new AppError('Missing job id', 400));

  const job = await prisma.repairJob.findUnique({
    where: { id: jobId },
    include: {
      Request: { select: { brand: true, model: true, device: true } },
      Customer: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
          shippingAddresses: true,
        },
      },
    },
  });

  if (!job) return next(new AppError('Repair job not found', 404));
  if (job.paymentStatus === 'PAID')
    return next(new AppError('Job already paid', 400));

  const customer = job.Customer;
  if (!customer) return next(new AppError('Customer not found', 404));

  const defaultAddress = customer.shippingAddresses?.find((a) => a.isDefault);

  const base = Number(job.amount || 0);
  const received = Number(totalAmount || 0);
  const amountToPay = received > 0 ? received : base;

  if (!amountToPay || amountToPay <= 0) {
    return next(new AppError('Invalid payment amount', 400));
  }

  const orderId = `REPAIR_${job.id}`;

  const hash = generatePayHereHash(
    process.env.PAYHERE_MID,
    orderId,
    amountToPay.toFixed(2),
    'LKR',
    '',
    process.env.PAYHERE_SECRET,
  );

  const payhereParams = {
    sandbox: true,
    merchant_id: process.env.PAYHERE_MID,

    return_url: `${process.env.BASE_URL}repair/payment/success?jobId=${job.id}`,
    cancel_url: `${process.env.BASE_URL}repair/payment/cancel?jobId=${job.id}`,

    notify_url:
      process.env.PAYHERE_REPAIR_NOTIFY_URL ||
      `${process.env.BASE_URL}api/v1/payhere/repair/notify`,

    order_id: orderId,
    items: `Repair Payment - ${job.Request?.brand || ''} ${
      job.Request?.model || ''
    }`,
    amount: amountToPay.toFixed(2),
    currency: 'LKR',

    first_name: customer.firstName,
    last_name: customer.lastName,
    email: customer.email,
    phone: defaultAddress?.mobileNumber || '0700000000',
    address: defaultAddress?.street || 'N/A',
    city: defaultAddress?.city || 'Colombo',
    country: 'Sri Lanka',

    hash,

    custom_1: String(job.id),
    custom_2: 'base_only',
  };

  // Fix small typo: ensure .toFixed is correct
  payhereParams.amount = amountToPay.toFixed(2);

  res.json({ payhereParams });
});

exports.notifyRepair = catchAsync(async (req, res, next) => {
  console.log('[REPAIR NOTIFY] raw body:', req.body);

  const {
    order_id: orderId,
    status_code: statusCode,
    md5sig,
    merchant_id: merchantId,
    payhere_amount: payhereAmount,
    payhere_currency: payhereCurrency,
    custom_1: customJobId,
  } = req.body;

  if (statusCode !== '2') {
    console.log('[REPAIR NOTIFY] Not successful status:', statusCode);
    return res.status(200).json({ status: 'ignored' });
  }

  const hash = generatePayHereHash(
    merchantId,
    orderId,
    Number(payhereAmount).toFixed(2),
    payhereCurrency,
    statusCode,
    process.env.PAYHERE_SECRET,
  );

  if (hash !== md5sig) {
    console.log('[REPAIR NOTIFY] Invalid signature');
    return next(new AppError('Invalid signature', 403));
  }

  const jobId = customJobId || String(orderId || '').replace('REPAIR_', '');
  const job = await prisma.repairJob.findUnique({ where: { id: jobId } });

  if (!job) return next(new AppError('Repair job not found', 404));

  const received = Number(payhereAmount || 0);

  // idempotent behavior (same as mongoose version)
  if (job.paymentStatus === 'PAID') {
    if (!job.paidAmount) {
      await prisma.repairJob.update({
        where: { id: jobId },
        data: { paidAmount: received },
      });
      console.log(
        '[REPAIR NOTIFY] Saved paidAmount for already-PAID job:',
        jobId,
      );
    } else {
      console.log('[REPAIR NOTIFY] Already PAID, noop:', jobId);
    }
    return res.status(200).json({ status: 'success' });
  }

  await prisma.repairJob.update({
    where: { id: jobId },
    data: { paymentStatus: 'PAID', paidAmount: received },
  });

  console.log(
    '[REPAIR NOTIFY] Marked PAID and saved paidAmount for job:',
    jobId,
  );

  return res.status(200).json({ status: 'success' });
});
