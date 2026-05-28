const express = require('express');

const {
  protect: employeeProtect,
} = require('../controllers/authEmployeeController');
const {
  createRepairJob,
  getRepairJobsByCustomerId,
  getMyRepairJobById,
  getAllRepairJobs,
  updateRepairJob,
  getRepairJobById,
  deleteRepairJob,
} = require('../controllers/repairJobController');
const {
  protect: customerProtect,
} = require('../controllers/authCustomerController');

const router = express.Router();

router.route('/my-repair-jobs').get(customerProtect, getRepairJobsByCustomerId);
router.route('/my-repair-jobs/:id').get(customerProtect, getMyRepairJobById);

router
  .route('/')
  .get(employeeProtect, getAllRepairJobs)
  .post(employeeProtect, createRepairJob);

router
  .route('/:id')
  .get(employeeProtect, getRepairJobById)
  .patch(employeeProtect, updateRepairJob)
  .delete(employeeProtect, deleteRepairJob);

module.exports = router;
