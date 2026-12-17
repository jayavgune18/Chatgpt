import "dotenv/config";

const parseOrigins = (raw) => {
    if (!raw || !raw.trim()) {
        return ["http://localhost:5173"];
    }
    return raw
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);
};

export const getEnv = () => ({
    nodeEnv: process.env.NODE_ENV || "development",
    port: Number(process.env.PORT) || 8080,
    mongoUri: process.env.MONGODB_URI || process.env.MONGO_URI || "",
    jwtSecret: process.env.JWT_SECRET || "",
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
    geminiApiKey: process.env.GEMINI_API_KEY || "",
    geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
});

export const validateStartupEnv = () => {
    const env = getEnv();
    const missing = [];

    if (!env.mongoUri) missing.push("MONGODB_URI");
    if (!env.jwtSecret) missing.push("JWT_SECRET");
    if (!env.geminiApiKey) missing.push("GEMINI_API_KEY");

    if (missing.length > 0) {
        const message = `Missing required environment variable(s): ${missing.join(", ")}`;
        if (env.nodeEnv === "production") {
            throw new Error(message);
        }
        console.warn(`[Config Warning] ${message}`);
    }

    if (env.nodeEnv === "production" && env.jwtSecret.length < 32) {
        throw new Error("JWT_SECRET must be at least 32 characters in production.");
    }

    return env;
};

export const redactSecrets = (value) => {
    if (typeof value !== "string" || !value) return "";
    const { geminiApiKey, jwtSecret, mongoUri } = getEnv();
    let sanitized = value;

    for (const secret of [geminiApiKey, jwtSecret, mongoUri]) {
        if (secret && secret.length >= 6) {
            sanitized = sanitized.split(secret).join("[REDACTED]");
        }
    }

    // Redact Google AI Studio API keys if present in error messages
    sanitized = sanitized.replace(/AIza[\w-]{20,}/g, "AIza[REDACTED]");
    sanitized = sanitized.replace(/sk-[a-zA-Z0-9_-]{10,}/g, "sk-[REDACTED]");
    return sanitized;
};
