const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const { toMongo } = require('../utils/toMongo');

function parseDateRange(query) {
  const now = new Date();

  // ✅ Presets: ?days=7|30|90
  const days = Number(query.days);
  const allowed = new Set([7, 30, 90]);

  if (allowed.has(days)) {
    const start = new Date(now);
    start.setDate(start.getDate() - days);
    return { mode: 'preset', days, start, end: now };
  }

  //  Custom: ?from=YYYY-MM-DD&to=YYYY-MM-DD
  const TZ = process.env.APP_TZ_OFFSET || '+05:30';

  const fromStr = typeof query.from === 'string' ? query.from : '';
  const toStr = typeof query.to === 'string' ? query.to : '';

  if (fromStr && toStr) {
    const start = new Date(`${fromStr}T00:00:00.000${TZ}`);
    const end = new Date(`${toStr}T23:59:59.999${TZ}`);

    const startValid = !Number.isNaN(start.getTime());
    const endValid = !Number.isNaN(end.getTime());

    if (startValid && endValid) {
      if (start > end) return { mode: 'custom', start: end, end: start };
      return { mode: 'custom', start, end };
    }
  }

  //  Default = last 7 days
  const start = new Date(now);
  start.setDate(start.getDate() - 7);
  return { mode: 'preset', days: 7, start, end: now };
}

function tzOffsetToMinutes(tz) {
  // "+05:30" or "-04:00"
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz || '');
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  return sign * (hh * 60 + mm);
}

function dateKeyWithOffset(date, offsetMinutes) {
  const d = new Date(date.getTime() + offsetMinutes * 60 * 1000);
  return d.toISOString().slice(0, 10); // "YYYY-MM-DD"
}

exports.getAdminDashboard = catchAsync(async (req, res) => {
  const { start, end, mode, days } = parseDateRange(req.query);

  const rangeWhere = { createdAt: { gte: start, lte: end } };

  const TZ = process.env.APP_TZ_OFFSET || '+05:30';
  const offsetMinutes = tzOffsetToMinutes(TZ);

  const [
    // all-time
    totalProducts,
    totalCategories,
    totalCoupons,
    totalOrders,

    // all-time orders status
    ordersByStatusAgg,

    // all-time sales
    totalSalesAgg,

    // recent orders
    recentOrdersRaw,

    // range-based stats
    rangeOrders,
    rangeOrdersByStatusAgg,
    rangeSalesAgg,
    rangeNewProducts,
    rangeNewCategories,
    rangeNewCoupons,

    // range trend base data
    rangeOrdersForTrend,
  ] = await Promise.all([
    prisma.product.count(),
    prisma.category.count(),
    prisma.coupon.count(),
    prisma.order.count(),

    prisma.order.groupBy({
      by: ['orderStatus'],
      _count: { _all: true },
    }),

    prisma.order.aggregate({
      where: {
        paymentStatus: 'Paid',
        orderStatus: { not: 'Cancelled' },
      },
      _sum: { totalAmount: true },
    }),

    prisma.order.findMany({
      orderBy: { createdAt: 'desc' },
      take: 8,
      select: {
        id: true,
        orderId: true,
        orderStatus: true,
        paymentStatus: true,
        totalAmount: true,
        createdAt: true,
        Customer: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
      },
    }),

    prisma.order.count({ where: rangeWhere }),

    prisma.order.groupBy({
      by: ['orderStatus'],
      where: rangeWhere,
      _count: { _all: true },
    }),

    prisma.order.aggregate({
      where: {
        ...rangeWhere,
        paymentStatus: 'Paid',
        orderStatus: { not: 'Cancelled' },
      },
      _sum: { totalAmount: true },
    }),

    prisma.product.count({ where: rangeWhere }),
    prisma.category.count({ where: rangeWhere }),
    prisma.coupon.count({ where: rangeWhere }),

    prisma.order.findMany({
      where: rangeWhere,
      select: {
        createdAt: true,
        paymentStatus: true,
        orderStatus: true,
        totalAmount: true,
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const ORDER_STATUSES = [
    'Pending',
    'Processing',
    'Shipped',
    'Delivered',
    'Cancelled',
  ];

  //  map status counts (all-time + range)
  const baseStatusMap = ORDER_STATUSES.reduce(
    (acc, s) => ({ ...acc, [s]: 0 }),
    {},
  );

  const ordersByStatus = { ...baseStatusMap };
  (ordersByStatusAgg || []).forEach((row) => {
    const k = row.orderStatus;
    const count = row._count?._all ?? 0;
    if (k && Object.prototype.hasOwnProperty.call(ordersByStatus, k)) {
      ordersByStatus[k] = count;
    }
  });

  const rangeOrdersByStatus = { ...baseStatusMap };
  (rangeOrdersByStatusAgg || []).forEach((row) => {
    const k = row.orderStatus;
    const count = row._count?._all ?? 0;
    if (k && Object.prototype.hasOwnProperty.call(rangeOrdersByStatus, k)) {
      rangeOrdersByStatus[k] = count;
    }
  });

  //  sales totals
  const totalSales = totalSalesAgg?._sum?.totalAmount || 0;
  const rangeSales = rangeSalesAgg?._sum?.totalAmount || 0;

  // range trend (group in JS with business TZ offset)
  const trendMap = new Map(); // date -> { orders, sales }
  for (const o of rangeOrdersForTrend || []) {
    const key = dateKeyWithOffset(o.createdAt, offsetMinutes);
    if (!trendMap.has(key)) trendMap.set(key, { orders: 0, sales: 0 });

    const curr = trendMap.get(key);
    curr.orders += 1;

    const isPaid = o.paymentStatus === 'Paid';
    const isCancelled = o.orderStatus === 'Cancelled';
    if (isPaid && !isCancelled) curr.sales += Number(o.totalAmount || 0);
  }

  const rangeTrend = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      orders: v.orders || 0,
      sales: v.sales || 0,
    }));

  //  recent orders: Customer -> customer (like mongoose populate)
  const recentOrders = (recentOrdersRaw || []).map((o) => {
    const m = toMongo(o);
    if (m.Customer) {
      m.customer = m.Customer;
      delete m.Customer;
    }
    return m;
  });

  res.status(200).json({
    status: 'success',
    data: {
      totals: {
        products: totalProducts,
        categories: totalCategories,
        coupons: totalCoupons,
        orders: totalOrders,
        sales: totalSales,
      },
      ordersByStatus,

      //  range block
      range: {
        mode,
        days: mode === 'preset' ? days : null,
        start,
        end,
      },
      rangeTotals: {
        orders: rangeOrders,
        sales: rangeSales,
        newProducts: rangeNewProducts,
        newCategories: rangeNewCategories,
        newCoupons: rangeNewCoupons,
      },
      rangeOrdersByStatus,
      rangeTrend,
      recentOrders,
    },
  });
});
