const express = require('express');
const { protect } = require('../controllers/authCustomerController');
const {
  createOrUpdateCart,
  getCustomerCart,
  removeFromCart,
} = require('../controllers/cartController');

const router = express.Router();

router.use(protect);
router.route('/my-cart').get(getCustomerCart).post(createOrUpdateCart);
router.route('/my-cart/:productId').delete(removeFromCart);

module.exports = router;
