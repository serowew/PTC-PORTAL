import express from "express";

import enrollmentRoutes from "./enrollments.js";
import academicRoutes from "./academicRecords.js";
import profileRoutes from "./profile.js";
import documentRequestRoutes from "./documentRequests.js";
import transactionRoutes from "./transactions.js";
import assessmentRoutes from "./assessments.js";
import unifastRoutes from "./unifast.js";
import tuitionRoutes from "./tuition.js";

console.log("✅ STUDENT INDEX ROUTER LOADED");
console.log("✅ STUDENT ACADEMIC RECORD ROUTER REGISTERED");
console.log("✅ STUDENT PROFILE ROUTER REGISTERED");
console.log("✅ STUDENT DOCUMENT REQUEST ROUTER REGISTERED");

const router = express.Router();

router.use("/enrollments", enrollmentRoutes);
router.use("/academic-records", academicRoutes);
router.use("/profile", profileRoutes);
router.use("/document-requests", documentRequestRoutes);
router.use("/transactions", transactionRoutes);

// UniFAST applications
router.use("/unifast", unifastRoutes);

router.use("/tuition", tuitionRoutes);
router.use("/assessments", assessmentRoutes);

export default router;
