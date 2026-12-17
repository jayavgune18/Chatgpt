import { getEnv, redactSecrets } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export const notFoundHandler = (req, _res, next) => {
    next(
        new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, {
            code: "NOT_FOUND",
        })
    );
};

const getGeminiErrorReason = (err) => {
    if (typeof err?.message !== "string") return "";
    try {
        const payload = JSON.parse(err.message);
        return (
            payload.error?.details?.find((detail) => detail?.reason)?.reason ||
            payload.error?.status ||
            ""
        );
    } catch {
        return "";
    }
};

export const normalizeError = (err) => {
    if (err instanceof AppError) {
        return {
            statusCode: err.statusCode,
            code: err.code,
            message: redactSecrets(err.message),
            details: err.details,
        };
    }

    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return {
            statusCode: 400,
            code: "INVALID_JSON",
            message: "Malformed JSON in request body",
            details: null,
        };
    }

    if (err?.name === "ZodError") {
        return {
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Validation failed",
            details: err.issues?.map((issue) => ({
                field: issue.path.join(".") || "request",
                message: issue.message,
            })),
        };
    }

    if (err?.name === "ValidationError") {
        const details = Object.values(err.errors || {}).map((e) => ({
            field: e.path,
            message: e.message,
        }));
        return {
            statusCode: 400,
            code: "VALIDATION_ERROR",
            message: "Validation failed",
            details,
        };
    }

    if (err?.name === "CastError") {
        return {
            statusCode: 400,
            code: "INVALID_ID",
            message: "Invalid identifier format",
            details: null,
        };
    }

    if (err?.code === 11000) {
        const duplicateField = Object.keys(err.keyPattern || {})[0];
        return {
            statusCode: 409,
            code: "CONFLICT",
            message: duplicateField
                ? `A record with that ${duplicateField} already exists`
                : "Resource already exists",
            details: null,
        };
    }

    if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
        return {
            statusCode: 401,
            code: "INVALID_TOKEN",
            message: "Invalid or expired authentication token",
            details: null,
        };
    }

    // Provider API error handling (avoid leaking keys or raw headers)
    if (typeof err?.status === "number" && err?.constructor?.name?.includes("Error")) {
        const providerReason = getGeminiErrorReason(err);
        if (
            err.status === 401 ||
            err.status === 403 ||
            providerReason === "API_KEY_INVALID"
        ) {
            return {
                statusCode: 502,
                code: "AI_PROVIDER_AUTH_ERROR",
                message: "Gemini API authentication failed. Check the GEMINI_API_KEY server configuration.",
                details: null,
            };
        }
        if (err.status === 400 || err.status === 404) {
            return {
                statusCode: 502,
                code: "AI_PROVIDER_REQUEST_ERROR",
                message: "Gemini rejected the request. Check the configured model and request settings.",
                details: null,
            };
        }
        if (err.status === 429) {
            if (
                err.code === "credit_balance_exhausted" ||
                err.code === "insufficient_quota" ||
                err.type === "insufficient_quota" ||
                err.code === "RESOURCE_EXHAUSTED" ||
                err.code === "QUOTA_EXCEEDED"
            ) {
                return {
                    statusCode: 402,
                    code: "AI_QUOTA_EXHAUSTED",
                    message: "Gemini API quota is exhausted. Check your Google AI project quota and billing settings.",
                    details: null,
                };
            }
            return {
                statusCode: 429,
                code: "AI_RATE_LIMIT",
                message: "AI service is currently busy. Please try again shortly.",
                details: null,
            };
        }
        if (err.status >= 500) {
            return {
                statusCode: 502,
                code: "AI_PROVIDER_ERROR",
                message: "AI service is temporarily unavailable.",
                details: null,
            };
        }
    }

    return {
        statusCode: err?.statusCode || 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred",
        details: null,
    };
};

export const errorHandler = (err, req, res, _next) => {
    const normalized = normalizeError(err);
    const { nodeEnv } = getEnv();

    if (normalized.statusCode >= 500) {
        const safeMessage = redactSecrets(err?.message || normalized.message);
        console.error(`[Error] ${req.method} ${req.originalUrl}:`, safeMessage);
        if (nodeEnv !== "production" && err?.stack) {
            console.error(redactSecrets(err.stack));
        }
    }

    if (res.headersSent) {
        if (!res.writableEnded) {
            res.end();
        }
        return;
    }

    const payload = {
        error: normalized.message,
        code: normalized.code,
    };

    if (normalized.details) {
        payload.details = normalized.details;
    }

    res.status(normalized.statusCode).json(payload);
};
