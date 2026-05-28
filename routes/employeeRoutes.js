const express = require('express');

const {
  login,
  logout,
  forgotPassword,
  resetPassword,
  protect,
  restrictTo,
  updateEmployeePassword,
} = require('../controllers/authEmployeeController');
const {
  createEmployee,
  getMe,
  getEmployee,
  getAllEmployees,
  deleteEmployee,
  updateEmployee,
  uploadEmployeePhoto,
  processEmployeePhoto,
  updateMe,
} = require('../controllers/employeeController');

const router = express.Router();

router.post('/login', login);
router.get('/logout', logout);
router.post('/forgot-password', forgotPassword);
router.patch('/reset-password/:token', resetPassword);

router
  .route('/')
  .get(protect, restrictTo('admin'), getAllEmployees)
  .post(protect, restrictTo('admin'), createEmployee);
router.route('/me').get(protect, getMe, getEmployee);
router.patch(
  '/me/update-me',
  protect,
  uploadEmployeePhoto,
  processEmployeePhoto,
  updateMe,
);
router.patch('/me/update-my-password', protect, updateEmployeePassword);

router
  .route('/id/:id')
  .get(protect, getEmployee)
  .patch(protect, updateEmployee)
  .delete(protect, deleteEmployee);

module.exports = router;
