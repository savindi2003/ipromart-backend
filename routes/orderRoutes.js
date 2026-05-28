const express = require('express');
const {
  protect: customerProtect,
} = require('../controllers/authCustomerController');
const {
  getMyOrders,
  getOrder,
  getAllOrders,
  deleteOrder,
  updateOrderStatus,
} = require('../controllers/orderController');
const {
  protect: employeeProtect,
} = require('../controllers/authEmployeeController');

const router = express.Router();

router.route('/me').get(customerProtect, getMyOrders);
router.route('/me/:id').get(customerProtect, getOrder);
router
  .route('/:id')
  .get(employeeProtect, getOrder)
  .delete(employeeProtect, deleteOrder);
router.route('/').get(employeeProtect, getAllOrders);
router.route('/:id/status').patch(employeeProtect, updateOrderStatus);

module.exports = router;
