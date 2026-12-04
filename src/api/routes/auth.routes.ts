import { Router } from "express";
import { checkSignup, signup, login, googleLogin, getCurrentUser, updateDisplayName, refreshGoogleSession, closeGoogleSession, verifyEmail, resendEmailVerification } from "../controllers/auth.controller.ts";
import { completePasswordReset, forgotPassword, verifyResetOtp } from "../controllers/passwordRecovery.controller.ts";
import { authenticateToken } from "../middleware/auth.ts";

const router = Router();

router.get("/signup", checkSignup);
router.post("/signup", signup);
router.post("/login", login);
router.post("/verify-email", verifyEmail);
router.post("/resend-email-verification", resendEmailVerification);
router.post("/forgot-password", forgotPassword);
router.post("/verify-reset-otp", verifyResetOtp);
router.post("/reset-password", completePasswordReset);
router.post("/google", googleLogin);
router.post("/refresh", refreshGoogleSession);
router.post("/logout", closeGoogleSession);
router.get("/me", authenticateToken, getCurrentUser);
router.patch("/me", authenticateToken, updateDisplayName);

export default router;
