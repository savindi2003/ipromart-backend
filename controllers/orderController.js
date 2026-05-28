const prisma = require('../utils/prismaClient');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const Email = require('../utils/email');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');

// ---------------- helpers ----------------

const mapIdsDeep = (value) => {
  if (value === null || value === undefined) return value;

  // ✅ keep Date as-is (Express JSON will turn it into ISO string)
  if (value instanceof Date) return value;

  // (optional) keep Prisma Decimal values safe if you ever use them
  // if (value && typeof value === "object" && typeof value.toNumber === "function") {
  //   return value.toNumber();
  // }

  // (optional) BigInt cannot be JSON.stringified
  if (typeof value === 'bigint') return value.toString();

  if (Array.isArray(value)) return value.map(mapIdsDeep);

  if (typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      if (key === 'id') out._id = mapIdsDeep(v);
      else out[key] = mapIdsDeep(v);
    }
    return out;
  }

  return value;
};

// Prisma include returns relations as `Customer` / `Product`
// but your frontend expects populated fields as `customer` / `product`
const shapeOrder = (order) => {
  if (!order) return order;

  const o = mapIdsDeep(order);

  // move Customer -> customer (like populate)
  if (o.Customer) {
    o.customer = o.Customer;
    delete o.Customer;
  }

  // move Product -> product for each orderItem (like populate)
  if (Array.isArray(o.orderItems)) {
    o.orderItems = o.orderItems.map((it) => {
      if (it.Product) {
        it.product = it.Product;
        delete it.Product;
      }
      return it;
    });
  }

  return o;
};

const shapeOrders = (orders) => orders.map(shapeOrder);

// ---------------- controllers ----------------

// GET /orders/me
exports.getMyOrders = catchAsync(async (req, res) => {
  const customerId = req.user?.id || req.user?._id;

  const include = {
    orderItems: {
      include: {
        Product: {
          select: { id: true, name: true, imageCover: true },
        },
      },
    },
    orderStatusHistory: { orderBy: { changedAt: 'asc' } },
  };

  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: { customer: customerId },
    defaultOrderBy: [{ createdAt: 'desc' }],
    containsFields: ['orderId'],
  })
    .filter()
    .sort()
    .paginate();

  const total = await prisma.order.count({ where: features.args.where });

  const doc = await prisma.order.findMany({
    ...features.args,
    include,
  });
  console.log(shapeOrders(doc));

  res.status(200).json({
    status: 'success',
    total,
    results: doc.length,
    data: {
      data: shapeOrders(doc),
    },
  });
});

// GET /orders/me/:id   (also used by employee GET /orders/:id)
exports.getOrder = catchAsync(async (req, res, next) => {
  const order = await prisma.order.findUnique({
    where: { id: req.params.id },
    include: {
      Customer: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
      orderItems: {
        include: {
          Product: {
            select: { id: true, name: true, imageCover: true },
          },
        },
      },
      orderStatusHistory: { orderBy: { changedAt: 'asc' } },
    },
  });

  if (!order) return next(new AppError('No document found with that ID', 404));

  res.status(200).json({
    status: 'success',
    data: {
      data: shapeOrder(order),
    },
  });
});

// GET /orders  (employee)
exports.getAllOrders = catchAsync(async (req, res) => {
  const include = {
    Customer: {
      select: { id: true, firstName: true, lastName: true, email: true },
    },
    orderItems: {
      include: {
        Product: { select: { id: true, name: true } },
      },
    },
    orderStatusHistory: { orderBy: { changedAt: 'asc' } },
  };

  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: {},
    defaultOrderBy: [{ createdAt: 'desc' }],
    containsFields: ['orderId'],
  })
    .filter()
    .sort()
    .paginate();

  const total = await prisma.order.count({ where: features.args.where });

  const doc = await prisma.order.findMany({
    ...features.args,
    include,
  });
  res.status(200).json({
    status: 'success',
    total,
    results: doc.length,
    data: {
      data: shapeOrders(doc),
    },
  });
});

// DELETE /orders/:id (employee)
exports.deleteOrder = catchAsync(async (req, res, next) => {
  try {
    await prisma.order.delete({ where: { id: req.params.id } });

    res.status(204).json({
      status: 'success',
      data: null,
    });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});

const statusTransitions = {
  Pending: ['Processing', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

// PATCH /orders/:id/status (employee)
exports.updateOrderStatus = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  const { orderStatus: newStatus } = req.body;

  if (!newStatus) return next(new AppError('New status is required', 400));

  const existing = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      orderId: true,
      orderStatus: true,
      customer: true,
      pointsRedeemed: true,
      orderStatusHistory: {
        select: { status: true, changedAt: true },
        orderBy: { changedAt: 'asc' },
      },
    },
  });

  if (!existing) return next(new AppError('Order not found', 404));

  const currentStatus = existing.orderStatus;

  // Validate transition
  const allowed = statusTransitions[currentStatus] || [];
  if (!allowed.includes(newStatus)) {
    return next(
      new AppError(
        `Invalid status transition from ${currentStatus} to ${newStatus}`,
        400,
      ),
    );
  }

  // mimic Mongoose hook behavior
  const lastStatus = existing.orderStatusHistory?.at(-1)?.status;
  const shouldCreateHistory = !lastStatus || lastStatus !== newStatus;

  // Update + History in a transaction
  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id },
      data: { orderStatus: newStatus },
    });

    if (shouldCreateHistory) {
      await tx.orderStatusHistory.create({
        data: {
          orderId: id,
          status: newStatus,
          changedAt: new Date(),
        },
      });
    }

    // ✅ Delivered -> activate Earn(Pending) to Active
    if (newStatus === 'Delivered') {
      const earnTxns = await tx.pointsTransaction.findMany({
        where: {
          customer: existing.customer,
          orderCode: existing.orderId,
          type: 'Earn',
          status: 'Pending',
        },
        select: { id: true, points: true },
      });

      const totalEarn = earnTxns.reduce(
        (sum, t) => sum + Number(t.points || 0),
        0,
      );

      if (totalEarn > 0) {
        await tx.pointsTransaction.updateMany({
          where: {
            customer: existing.customer,
            orderCode: existing.orderId,
            type: 'Earn',
            status: 'Pending',
          },
          data: { status: 'Active', activatedAt: new Date() },
        });

        await tx.customer.update({
          where: { id: existing.customer },
          data: {
            pointsPending: { decrement: totalEarn },
            pointsBalance: { increment: totalEarn },
          },
        });
      }
    }

    // ✅ Cancelled -> return redeemed points + cancel earned points
    if (newStatus === 'Cancelled') {
      const redeemed = Number(existing.pointsRedeemed || 0);

      if (redeemed > 0) {
        const already = await tx.pointsTransaction.findFirst({
          where: {
            customer: existing.customer,
            orderCode: existing.orderId,
            type: 'ReverseRedeem',
          },
          select: { id: true },
        });

        if (!already) {
          await tx.customer.update({
            where: { id: existing.customer },
            data: { pointsBalance: { increment: redeemed } },
          });

          await tx.pointsTransaction.create({
            data: {
              customer: existing.customer,
              orderCode: existing.orderId,
              type: 'ReverseRedeem',
              status: 'Active',
              points: redeemed,
              note: 'Returned points due to cancellation',
              activatedAt: new Date(),
            },
          });
        }
      }

      // cancel any earn txns (pending or active)
      const earnTxns = await tx.pointsTransaction.findMany({
        where: {
          customer: existing.customer,
          orderCode: existing.orderId,
          type: 'Earn',
          status: { in: ['Pending', 'Active'] },
        },
        select: { id: true, points: true, status: true },
      });

      const pendingSum = earnTxns
        .filter((t) => t.status === 'Pending')
        .reduce((sum, t) => sum + Number(t.points || 0), 0);

      const activeSum = earnTxns
        .filter((t) => t.status === 'Active')
        .reduce((sum, t) => sum + Number(t.points || 0), 0);

      if (earnTxns.length) {
        await tx.pointsTransaction.updateMany({
          where: {
            customer: existing.customer,
            orderCode: existing.orderId,
            type: 'Earn',
            status: { in: ['Pending', 'Active'] },
          },
          data: { status: 'Cancelled', cancelledAt: new Date() },
        });

        if (pendingSum > 0) {
          await tx.customer.update({
            where: { id: existing.customer },
            data: { pointsPending: { decrement: pendingSum } },
          });
        }

        if (activeSum > 0) {
          await tx.customer.update({
            where: { id: existing.customer },
            data: { pointsBalance: { decrement: activeSum } },
          });
        }
      }
    }
  });

  // Fetch full updated order for email + response
  const updated = await prisma.order.findUnique({
    where: { id },
    include: {
      orderItems: {
        include: {
          Product: { select: { id: true, name: true, imageCover: true } },
        },
      },
      orderStatusHistory: { orderBy: { changedAt: 'asc' } },
      Customer: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
    },
  });

  try {
    const customer = await prisma.customer.findUnique({
      where: { id: existing.customer },
      select: { id: true, firstName: true, email: true },
    });

    // Email template expects: orderItems[].product.name
    await new Email(customer, shapeOrder(updated)).sendOrderStatus();
  } catch (err) {
    return next(new AppError('Something went very wrong!', 500));
  }

  res.status(200).json({
    status: 'success',
    message: 'Order status updated',
    data: {
      order: shapeOrder(updated),
    },
  });
});

// NOTE: not used in your current orderRoutes.js but kept (same file logic)
exports.createOrderFromCart = catchAsync(async (req, res, next) => {
  const { cart, shippingFee = 0 } = req.body;

  if (!cart || !Array.isArray(cart) || cart.length === 0) {
    return next(new AppError('Cart is empty or invalid', 400));
  }

  const customerId = req.user?.id || req.user?._id;

  // ensure we have default address (req.user in mongoose had it already)
  let customer = req.user;
  if (!customer?.shippingAddresses) {
    customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: { shippingAddresses: true },
    });
  }

  const defaultAddress = customer.shippingAddresses.find((a) => a.isDefault);
  if (!defaultAddress) {
    return next(new AppError('No default shipping address found', 400));
  }

  const orderItems = cart.map((item) => ({
    product: item._id || item.product?._id || item.productId,
    name: item.name || item.product?.name || '',
    img: item.img || item.imageCover || item.product?.imageCover || '',
    quantity: item.quantity,
    priceAtPurchase: item.finalPrice,
  }));

  const subtotal =
    orderItems.reduce((sum, it) => sum + it.quantity * it.priceAtPurchase, 0) ||
    0;

  const discount = 0;
  const shipping = Number(shippingFee || 0);
  const totalAmount = Math.max(0, subtotal - discount) + shipping;

  // Mongoose required orderId too, so generate one here
  const orderId = `ORD-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  const newOrder = await prisma.order.create({
    data: {
      customer: customerId,
      orderId,
      orderItems: { create: orderItems },
      shippingAddress: {
        street: defaultAddress.street,
        city: defaultAddress.city,
        mobileNumber: defaultAddress.mobileNumber,
      },
      paymentMethod: 'Card',
      paymentStatus: 'Paid',
      orderStatus: 'Pending',
      subtotalAmount: subtotal,
      discountAmount: 0,
      shippingFee: shipping,
      totalAmount,
      orderStatusHistory: {
        create: [{ status: 'Pending', changedAt: new Date() }],
      },
    },
    include: {
      orderItems: {
        include: {
          Product: { select: { id: true, name: true, imageCover: true } },
        },
      },
      orderStatusHistory: true,
    },
  });

  res.status(201).json({
    status: 'success',
    message: 'Order placed successfully',
    data: {
      order: shapeOrder(newOrder),
    },
  });
});
