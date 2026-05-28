const express = require('express');
const {
  getAllCustomers,
  createCustomer,
  updateMe,
  uploadCustomerPhoto,
  processCustomerPhoto,
  getMe,
  getCustomer,
  createShippingAddress,
  getShippingAddresses,
  getShippingAddress,
  deleteShippingAddress,
  updateShippingAddress,
  deleteCustomer,
  updateCustomer,
  getShippingAddressById,
  updateShippingAddressById,
} = require('../controllers/customerController');

const {
  signup,
  verifyEmail,
  resendEmailVerificationCode,
  forgotPassword,
  resetPassword,
  login,
  logout,
  protect: customerProtect,
  updateCustomerPassword,
} = require('../controllers/authCustomerController');
const {
  protect: employeeProtect,
} = require('../controllers/authEmployeeController');

const router = express.Router();

router.post('/signup', signup);
router.post('/login', login);
router.get('/logout', logout);
router.post('/verify-email', verifyEmail);
router.post('/verify-email-resend', resendEmailVerificationCode);
router.post('/forgot-password', forgotPassword);
router.patch('/reset-password/:token', resetPassword);

router.get('/me', customerProtect, getMe, getCustomer);
router.patch(
  '/me/update-me',
  customerProtect,
  uploadCustomerPhoto,
  processCustomerPhoto,
  updateMe,
);

router.patch('/me/update-my-password', customerProtect, updateCustomerPassword);

router
  .route('/me/shipping-addresses')
  .get(customerProtect, getShippingAddresses)
  .post(customerProtect, createShippingAddress);
router
  .route('/me/shipping-addresses/:addressId')
  .get(customerProtect, getShippingAddress)
  .patch(customerProtect, updateShippingAddress)
  .delete(customerProtect, deleteShippingAddress);

router
  .route('/')
  .get(employeeProtect, getAllCustomers)
  .post(employeeProtect, createCustomer);

router
  .route('/id/:id')
  .get(employeeProtect, getCustomer)
  .patch(employeeProtect, updateCustomer)
  .delete(employeeProtect, deleteCustomer);

router
  .route('/id/:id/addressId/:addressId')
  .get(employeeProtect, getShippingAddressById)
  .patch(employeeProtect, updateShippingAddressById);
module.exports = router;
