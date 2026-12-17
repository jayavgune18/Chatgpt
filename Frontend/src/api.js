const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim();
const API_BASE_URL = (configuredApiBase || "/api").replace(/\/+$/, "");

const TOKEN_KEY = "sigmagpt_token";
const USER_KEY = "sigmagpt_user";

export const getStoredToken = () => {
    try {
        return localStorage.getItem(TOKEN_KEY) || "";
    } catch {
        return "";
    }
};

export const setStoredAuth = (token, user) => {
    try {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
        // Ignore storage errors in restricted environments
    }
};

export const getStoredUser = () => {
    try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

export const clearStoredAuth = () => {
    try {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    } catch {
        // Ignore storage errors
    }
};

export class ApiError extends Error {
    constructor(message, status, code, details = null) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

export const apiFetch = async (path, { method = "GET", body, token, signal } = {}) => {
    const headers = {};
    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
    }
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const firstDetail = Array.isArray(data.details) && data.details[0]?.message;
        throw new ApiError(
            firstDetail || data.error || "Request failed",
            response.status,
            data.code || "REQUEST_FAILED",
            data.details || null
        );
    }

    return data;
};

const parseSseBlock = (block) => {
    const lines = block.split(/\r?\n/);
    let event = "message";
    const dataLines = [];

    for (const line of lines) {
        if (!line || line.startsWith(":")) continue;
        if (line.startsWith("event:")) {
            event = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trimStart());
        }
    }

    if (dataLines.length === 0) return null;

    const rawData = dataLines.join("\n");
    try {
        return { event, data: JSON.parse(rawData) };
    } catch {
        return { event, data: rawData };
    }
};

export const streamChatMessage = async ({
    threadId,
    message,
    token,
    signal,
    onMeta,
    onToken,
    onDone,
}) => {
    const response = await fetch(`${API_BASE_URL}/chat/stream`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ threadId, message }),
        signal,
    });

    if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        const firstDetail = Array.isArray(errData.details) && errData.details[0]?.message;
        throw new ApiError(
            firstDetail || errData.error || "Failed to stream response",
            response.status,
            errData.code || "STREAM_ERROR",
            errData.details || null
        );
    }

    if (!response.body) {
        throw new ApiError("Streaming is not supported in this browser", 500, "NO_STREAM");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    const processBuffer = () => {
        const normalized = buffer.replace(/\r\n/g, "\n");
        const parts = normalized.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
            if (!part.trim()) continue;
            const parsed = parseSseBlock(part);
            if (!parsed) continue;

            if (parsed.event === "meta") {
                onMeta?.(parsed.data);
            } else if (parsed.event === "token") {
                if (typeof parsed.data?.token === "string") {
                    onToken?.(parsed.data.token);
                }
            } else if (parsed.event === "done") {
                onDone?.(parsed.data);
            } else if (parsed.event === "error") {
                throw new ApiError(
                    parsed.data?.error || "Streaming error occurred",
                    500,
                    parsed.data?.code || "STREAM_ERROR"
                );
            }
        }
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        processBuffer();
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
        buffer += "\n\n";
        processBuffer();
    }
};
