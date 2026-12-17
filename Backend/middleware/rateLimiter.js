import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const createRateLimitHandler = (message) => (_req, res) => {
    res.status(429).json({
        error: message,
        code: "RATE_LIMIT_EXCEEDED",
    });
};

export const createApiLimiter = (overrides = {}) =>
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 150,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        handler: createRateLimitHandler("Too many requests. Please try again later."),
        ...overrides,
    });

export const createAuthLimiter = (overrides = {}) =>
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 20,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        handler: createRateLimitHandler(
            "Too many authentication attempts. Please wait a few minutes and try again."
        ),
        ...overrides,
    });

export const createChatLimiter = (overrides = {}) =>
    rateLimit({
        windowMs: 60 * 1000,
        limit: 30,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        keyGenerator: (req) =>
            req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip || "127.0.0.1"),
        handler: createRateLimitHandler(
            "Message rate limit reached. Please slow down before sending more prompts."
        ),
        ...overrides,
    });
