const express = require('express');
const {
  protect: customerProtect,
} = require('../controllers/authCustomerController');
const {
  protect: employeeProtect,
} = require('../controllers/authEmployeeController');
const {
  quote,
  getAllCoupons,
  updateCoupon,
  deleteCoupon,
  createCoupon,
} = require('../controllers/couponController');

const router = express.Router();

router.post('/quote', customerProtect, quote);
router.use(employeeProtect);
router.route('/').get(getAllCoupons).post(createCoupon);
router.patch('/:id', updateCoupon);
router.delete('/:id', deleteCoupon);

module.exports = router;
