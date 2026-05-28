const express = require('express');
const couponLinkController = require('../controllers/couponLinkController');
const {
  protectEmployee,
  restrictTo,
} = require('../controllers/authEmployeeController');

const router = express.Router();

router.use(protectEmployee, restrictTo('admin'));

router
  .route('/')
  .get(couponLinkController.getAllCouponLinks)
  .post(couponLinkController.createCouponLink);

router.post('/:id/rotate', couponLinkController.rotateCouponLink);

router
  .route('/:id')
  .patch(couponLinkController.updateCouponLink)
  .delete(couponLinkController.deleteCouponLink);

module.exports = router;
