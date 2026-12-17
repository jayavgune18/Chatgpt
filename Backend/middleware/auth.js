import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { getEnv } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export const signAuthToken = (user) => {
    const { jwtSecret, jwtExpiresIn } = getEnv();
    if (!jwtSecret) {
        throw new AppError("Server authentication is not configured", 500, {
            code: "CONFIG_ERROR",
        });
    }

    return jwt.sign(
        {
            sub: String(user._id),
            email: user.email,
            name: user.name,
        },
        jwtSecret,
        { expiresIn: jwtExpiresIn }
    );
};

export const requireAuth = async (req, _res, next) => {
    try {
        const authHeader = req.headers.authorization || "";
        if (!authHeader.startsWith("Bearer ")) {
            throw new AppError("Authentication required", 401, {
                code: "UNAUTHORIZED",
            });
        }

        const token = authHeader.slice(7).trim();
        if (!token) {
            throw new AppError("Authentication required", 401, {
                code: "UNAUTHORIZED",
            });
        }

        const { jwtSecret } = getEnv();
        if (!jwtSecret) {
            throw new AppError("Server authentication is not configured", 500, {
                code: "CONFIG_ERROR",
            });
        }

        const decoded = jwt.verify(token, jwtSecret);
        const user = await User.findById(decoded.sub).select("_id name email");
        if (!user) {
            throw new AppError("User account no longer exists", 401, {
                code: "UNAUTHORIZED",
            });
        }

        req.user = {
            id: String(user._id),
            name: user.name,
            email: user.email,
        };
        next();
    } catch (err) {
        if (err instanceof AppError) {
            return next(err);
        }
        if (err.name === "TokenExpiredError" || err.name === "JsonWebTokenError") {
            return next(
                new AppError("Invalid or expired authentication token", 401, {
                    code: "INVALID_TOKEN",
                })
            );
        }
        return next(err);
    }
};
