const prisma = require('../utils/prismaClient');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const { toMongo } = require('../utils/toMongo');
const { resolvePromo, applyPromoToTotals } = require('../utils/promoEngine');

const CART_SELECT = {
  id: true,
  customer: true,
  updatedAt: true,
  cartItems: {
    select: {
      id: true,
      quantity: true,
      priceAtAddTime: true,
      product: true,
      Product: {
        select: {
          id: true,
          name: true,
          finalPrice: true,
          price: true,
          imageCover: true,
          priceDiscount: true,
          slug: true,
          availability: true,
          category: true,
        },
      },
    },
  },
};

function shapeCart(cart) {
  return {
    ...cart,
    cartItems: (cart.cartItems || []).map((item) => ({
      _id: item.id, // optional; toMongo will also add _id from id
      quantity: item.quantity,
      priceAtAddTime: item.priceAtAddTime,
      product: item.Product, // mimic mongoose populate
    })),
  };
}

exports.createOrUpdateCart = catchAsync(async (req, res, next) => {
  const customerId = req.user._id;
  const { productId, quantity, mode = 'replace' } = req.body;

  // Validate
  const qty = Number(quantity);
  if (!productId || !Number.isFinite(qty) || qty < 1) {
    return next(
      new AppError('Valid productId and quantity (≥ 1) are required', 400),
    );
  }

  // Ensure product exists
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, finalPrice: true, availability: true },
  });
  if (!product) return next(new AppError('Product not found', 404));

  // Update cart (atomic)
  const updatedCart = await prisma.$transaction(async (tx) => {
    // Ensure cart exists
    const cart = await tx.cart.upsert({
      where: { customer: customerId },
      create: { customer: customerId },
      update: {},
      select: { id: true },
    });

    // Read existing item quantity (if any)
    const existingItem = await tx.cartItem.findUnique({
      where: { cartId_product: { cartId: cart.id, product: productId } },
      select: { id: true, quantity: true },
    });

    const currentQty = Number(existingItem?.quantity || 0);

    // Calculate intended final quantity
    const intendedQty = mode === 'increment' ? currentQty + qty : qty;

    // ✅ Enforce stock / availability
    const stock = Number(product.availability || 0);
    if (intendedQty > stock) {
      throw new AppError(
        `Only ${stock} items available for this product. You requested ${intendedQty}.`,
        400,
      );
    }

    // Upsert with safe final quantity
    await tx.cartItem.upsert({
      where: { cartId_product: { cartId: cart.id, product: productId } },
      create: {
        cartId: cart.id,
        product: productId,
        quantity: intendedQty,
        priceAtAddTime: product.finalPrice,
      },
      update: {
        quantity: intendedQty,
        priceAtAddTime: product.finalPrice,
      },
    });

    // touch updatedAt
    await tx.cart.update({
      where: { id: cart.id },
      data: { updatedAt: new Date() },
    });

    // Return full cart
    return tx.cart.findUnique({
      where: { id: cart.id },
      select: CART_SELECT,
    });
  });

  // Promo totals (optional, safe)
  const promoToken = req.query.promo || req.cookies?.promo_token || null;
  const promo = await resolvePromo(promoToken);

  const subtotalAmount = (updatedCart.cartItems || []).reduce((acc, it) => {
    const p = it.Product;
    return acc + Number(p.finalPrice) * Number(it.quantity);
  }, 0);

  const targetProductSubtotal = promo
    ? (updatedCart.cartItems || []).reduce((acc, it) => {
        const p = it.Product;
        if (String(p.id) !== String(promo.product)) return acc;
        return acc + Number(p.finalPrice) * Number(it.quantity);
      }, 0)
    : 0;

  const promoResult = promo
    ? await applyPromoToTotals({
        token: promoToken,
        subtotalAmount,
        targetProductSubtotal,
      })
    : { discountAmount: 0, couponCode: null };

  const discountAmount = Number(promoResult.discountAmount || 0);

  res.status(200).json({
    status: 'success',
    message: 'Cart updated successfully',
    cart: toMongo(shapeCart(updatedCart)),
    totals: {
      subtotalAmount: Number(subtotalAmount.toFixed(2)),
      discountAmount: Number(discountAmount.toFixed(2)),
      total: Number(Math.max(0, subtotalAmount - discountAmount).toFixed(2)),
      promoApplied: discountAmount > 0,
      promoCode: promoResult.couponCode || null,
    },
  });
});

exports.getCustomerCart = catchAsync(async (req, res, next) => {
  const customerId = req.user._id;

  const cart = await prisma.cart.findUnique({
    where: { customer: customerId },
    select: {
      id: true,
      customer: true,
      updatedAt: true,
      cartItems: {
        select: {
          id: true,
          quantity: true,
          priceAtAddTime: true,
          Product: {
            select: {
              id: true,
              name: true,
              finalPrice: true,
              price: true,
              imageCover: true,
              priceDiscount: true,
              slug: true,
              availability: true,
              category: true,
            },
          },
        },
      },
    },
  });

  if (!cart || cart.cartItems.length === 0) {
    return res.status(200).json({
      status: 'success',
      message: 'Cart is empty',
      cart: { cartItems: [] },
    });
  }

  // mimic Mongoose populate: cartItems.product = populated product doc
  const shapedCart = {
    ...cart,
    cartItems: cart.cartItems.map((item) => ({
      _id: item.id, // will be overwritten by toMongo anyway, but keep clean
      quantity: item.quantity,
      priceAtAddTime: item.priceAtAddTime,
      product: item.Product,
    })),
  };

  res.status(200).json({
    status: 'success',
    cart: toMongo(shapedCart),
  });
});

// DELETE /api/cart/:productId
exports.removeFromCart = catchAsync(async (req, res, next) => {
  const customerId = req.user._id;
  const { productId } = req.params;

  if (!productId) {
    return next(
      new AppError('Product ID is required to remove from cart', 400),
    );
  }

  const cart = await prisma.cart.findUnique({
    where: { customer: customerId },
    select: {
      id: true,
      customer: true,
      updatedAt: true,
      cartItems: {
        select: {
          id: true,
          product: true,
          quantity: true,
          priceAtAddTime: true,
        },
      },
    },
  });

  if (!cart) {
    return next(new AppError('No cart found for this customer', 404));
  }

  const itemExists = cart.cartItems.some((item) => item.product === productId);
  if (!itemExists) {
    return next(new AppError('Product not found in cart', 404));
  }

  await prisma.cartItem.delete({
    where: {
      cartId_product: {
        cartId: cart.id,
        product: productId,
      },
    },
  });

  // keep "save()" style updatedAt behavior
  await prisma.cart.update({
    where: { id: cart.id },
    data: { updatedAt: new Date() },
  });

  const updatedCart = await prisma.cart.findUnique({
    where: { id: cart.id },
    select: {
      id: true,
      customer: true,
      updatedAt: true,
      cartItems: {
        select: {
          id: true,
          product: true,
          quantity: true,
          priceAtAddTime: true,
        },
      },
    },
  });

  res.status(200).json({
    status: 'success',
    message: 'Product removed from cart',
    cart: toMongo(updatedCart),
  });
});
