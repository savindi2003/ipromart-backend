const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const { normalizePointsSettings } = require('../utils/pointsEngine');

exports.getMyPoints = catchAsync(async (req, res) => {
  const customerId = req.user?.id || req.user?._id;

  const settingId = process.env.SETTING_DOC_ID || 'singleton';
  const settingsDoc = await prisma.setting.findUnique({
    where: { id: settingId },
  });
  const pointsSettings = normalizePointsSettings(settingsDoc);

  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      pointsBalance: true,
      pointsPending: true,
      pointsReserved: true,
    },
  });

  const txns = await prisma.pointsTransaction.findMany({
    where: { customer: customerId },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });

  const minRedeem = Number(pointsSettings.pointsMinRedeemPoints || 0);
  const available = customer?.pointsBalance ?? 0;

  const earnedAgg = await prisma.pointsTransaction.aggregate({
    where: {
      customer: customerId,
      type: 'Earn',
      status: { in: ['Pending', 'Active'] },
    },
    _sum: { points: true },
  });

  const lifetimeEarnedPoints = Number(earnedAgg._sum.points || 0);

  const threshold = {
    minRedeemPoints: minRedeem,
    unlocked: minRedeem === 0 || available >= minRedeem,
    remainingToUnlock:
      minRedeem === 0 ? 0 : Math.max(0, minRedeem - available),
  };

  res.status(200).json({
    status: 'success',
    data: {
      settings: pointsSettings,
      summary: { lifetimeEarnedPoints },
      threshold,
      balance: {
        pointsBalance: available,
        pointsPending: customer?.pointsPending ?? 0,
        pointsReserved: customer?.pointsReserved ?? 0,
      },
      recent: txns.map((t) => ({ ...t, _id: t.id })),
    },
  });
});
