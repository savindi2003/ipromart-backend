const crypto = require('crypto');

function md5Upper(input) {
  return crypto.createHash('md5').update(input).digest('hex').toUpperCase();
}

// Shared hashing formula for both session and webhook validation
function computeHash(merchantId, orderId, amount, currency, secret) {
  const amt2 = Number(amount).toFixed(2);
  const secretHash = md5Upper(secret);
  return md5Upper(merchantId + orderId + amt2 + currency + secretHash);
}

module.exports = { computeHash };
