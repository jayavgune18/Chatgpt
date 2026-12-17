import express from "express";
import cors from "cors";
import helmet from "helmet";
import { getEnv } from "./config/env.js";
import { createAuthRouter } from "./routes/auth.js";
import { createChatRouter } from "./routes/chat.js";
import {
    createApiLimiter,
    createAuthLimiter,
    createChatLimiter,
} from "./middleware/rateLimiter.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { AppError } from "./utils/AppError.js";

export const createApp = ({
    apiLimiter = createApiLimiter(),
    authLimiter = createAuthLimiter(),
    chatLimiter = createChatLimiter(),
    streamReply,
    generateReply,
} = {}) => {
    const app = express();
    const { corsOrigins } = getEnv();

    if (getEnv().nodeEnv === "production") {
        app.set("trust proxy", 1);
    }

    app.disable("x-powered-by");
    app.use(helmet());
    app.use(
        cors({
            origin: (origin, callback) => {
                // Allow same-origin / non-browser requests (no Origin header) and configured origins
                if (!origin || corsOrigins.includes(origin) || corsOrigins.includes("*")) {
                    return callback(null, true);
                }
                return callback(
                    new AppError("CORS origin not allowed", 403, {
                        code: "CORS_FORBIDDEN",
                    })
                );
            },
            methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
            allowedHeaders: ["Content-Type", "Authorization"],
        })
    );
    app.use(express.json({ limit: "100kb" }));

    app.get("/api/health", (_req, res) => {
        res.status(200).json({ status: "ok" });
    });

    if (apiLimiter) {
        app.use("/api", apiLimiter);
    }

    app.use("/api/auth", createAuthRouter({ authLimiter }));
    app.use(
        "/api",
        createChatRouter({
            chatLimiter,
            streamReply,
            generateReply,
        })
    );

    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
};

export default createApp;
