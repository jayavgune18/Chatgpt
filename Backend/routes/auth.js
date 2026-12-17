import express from "express";
import { z } from "zod";
import User from "../models/User.js";
import { requireAuth, signAuthToken } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { AppError } from "../utils/AppError.js";

const registerSchema = z.object({
    name: z
        .string({ required_error: "Name is required" })
        .trim()
        .min(2, "Name must be at least 2 characters")
        .max(60, "Name cannot exceed 60 characters"),
    email: z
        .string({ required_error: "Email is required" })
        .trim()
        .toLowerCase()
        .email("Please provide a valid email address")
        .max(120, "Email cannot exceed 120 characters"),
    password: z
        .string({ required_error: "Password is required" })
        .min(8, "Password must be at least 8 characters")
        .max(128, "Password cannot exceed 128 characters"),
});

const loginSchema = z.object({
    email: z
        .string({ required_error: "Email is required" })
        .trim()
        .toLowerCase()
        .email("Please provide a valid email address"),
    password: z
        .string({ required_error: "Password is required" })
        .min(1, "Password is required")
        .max(128, "Password cannot exceed 128 characters"),
});

const formatUser = (user) => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
});

export const createAuthRouter = ({ authLimiter } = {}) => {
    const router = express.Router();
    const limitMiddleware = authLimiter ? [authLimiter] : [];

    router.post(
        "/register",
        ...limitMiddleware,
        validate({ body: registerSchema }),
        async (req, res) => {
            const { name, email, password } = req.validated.body;

            const existing = await User.findOne({ email }).select("_id");
            if (existing) {
                throw new AppError("An account with this email already exists", 409, {
                    code: "EMAIL_EXISTS",
                });
            }

            const user = await User.create({ name, email, password });
            const token = signAuthToken(user);

            res.status(201).json({
                token,
                user: formatUser(user),
            });
        }
    );

    router.post(
        "/login",
        ...limitMiddleware,
        validate({ body: loginSchema }),
        async (req, res) => {
            const { email, password } = req.validated.body;

            const user = await User.findOne({ email }).select("+password");
            if (!user) {
                throw new AppError("Invalid email or password", 401, {
                    code: "INVALID_CREDENTIALS",
                });
            }

            const isMatch = await user.comparePassword(password);
            if (!isMatch) {
                throw new AppError("Invalid email or password", 401, {
                    code: "INVALID_CREDENTIALS",
                });
            }

            const token = signAuthToken(user);
            res.status(200).json({
                token,
                user: formatUser(user),
            });
        }
    );

    router.get("/me", requireAuth, async (req, res) => {
        res.status(200).json({ user: req.user });
    });

    return router;
};

export default createAuthRouter();
