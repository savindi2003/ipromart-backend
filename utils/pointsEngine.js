const DEFAULTS = {
  pointsEnabled: true,
  pointsEarnUnit: 100,
  pointsEarnPoints: 1,
  pointsValueRs: 1,
  pointsRedeemCapPercent: 20,
  pointsAllowWithCoupon: false,
  pointsMinRedeemPoints: 0,
};

const normalizePointsSettings = (s) => {
  const src = s || {};
  return {
    ...DEFAULTS,
    pointsEnabled: src.pointsEnabled ?? DEFAULTS.pointsEnabled,
    pointsEarnUnit: Number(src.pointsEarnUnit ?? DEFAULTS.pointsEarnUnit),
    pointsEarnPoints: Number(src.pointsEarnPoints ?? DEFAULTS.pointsEarnPoints),
    pointsValueRs: Number(src.pointsValueRs ?? DEFAULTS.pointsValueRs),
    pointsRedeemCapPercent: Number(
      src.pointsRedeemCapPercent ?? DEFAULTS.pointsRedeemCapPercent,
    ),
    pointsAllowWithCoupon:
      src.pointsAllowWithCoupon ?? DEFAULTS.pointsAllowWithCoupon,
    pointsMinRedeemPoints: Number(
      src.pointsMinRedeemPoints ?? DEFAULTS.pointsMinRedeemPoints,
    ),
  };
};

const toSafeInt = (v, fallback = 0) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
};

const calcRedeemQuote = ({
  subtotalAmount,
  discountAmount = 0,
  pointsBalance,
  settings,
}) => {
  const s = settings;
  const base = Math.max(
    0,
    Number(subtotalAmount || 0) - Number(discountAmount || 0),
  );

  const pointValue = Math.max(1, toSafeInt(s.pointsValueRs, 1));
  const capPercent = Math.min(
    100,
    Math.max(0, toSafeInt(s.pointsRedeemCapPercent, 0)),
  );

  const maxDiscount = (base * capPercent) / 100;
  const maxPointsAllowed = Math.floor(maxDiscount / pointValue);

  const available = Math.max(0, toSafeInt(pointsBalance, 0));
  const minRedeemPoints = Math.max(0, toSafeInt(s.pointsMinRedeemPoints, 0));
  const meetsThreshold = minRedeemPoints === 0 || available >= minRedeemPoints;

  const usablePoints = meetsThreshold
    ? Math.min(available, maxPointsAllowed)
    : 0;

  return {
    baseSubtotal: Number(base.toFixed(2)),
    pointValueRs: pointValue,
    capPercent,
    maxDiscountAmount: Number(Math.min(maxDiscount, base).toFixed(2)),
    maxPointsAllowed,
    usablePoints,
    minRedeemPoints,
    meetsThreshold,
    remainingToUnlock: meetsThreshold ? 0 : minRedeemPoints - available,
  };
};

const calcEarnedPoints = ({
  subtotalAmount,
  discountAmount = 0,
  pointsDiscountAmount = 0,
  settings,
}) => {
  const s = settings;
  const base = Math.max(
    0,
    Number(subtotalAmount || 0) -
      Number(discountAmount || 0) -
      Number(pointsDiscountAmount || 0),
  );

  const unit = Math.max(1, toSafeInt(s.pointsEarnUnit, 100));
  const earn = Math.max(0, toSafeInt(s.pointsEarnPoints, 1));

  const earned = Math.floor(base / unit) * earn;
  return earned;
};

module.exports = {
  normalizePointsSettings,
  toSafeInt,
  calcRedeemQuote,
  calcEarnedPoints,
};
