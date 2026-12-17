import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret-key-at-least-32-chars-long";
process.env.GEMINI_API_KEY = "test-gemini-secret-key-1234567890";
process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
process.env.CORS_ORIGIN = "http://localhost:5173";

const { createApp } = await import("../app.js");
const { default: User } = await import("../models/User.js");
const { default: Thread } = await import("../models/Thread.js");
const { createAuthLimiter, createChatLimiter } = await import("../middleware/rateLimiter.js");
const { redactSecrets } = await import("../config/env.js");
const { normalizeError } = await import("../middleware/errorHandler.js");
const {
    getGeminiAPIResponse,
    streamGeminiAPIResponse,
} = await import("../utils/gemini.js");

const startTestServer = async (app) => {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    return {
        server,
        baseUrl: `http://127.0.0.1:${port}`,
    };
};

describe("SigmaGPT Backend API", () => {
    let usersStore;
    let threadsStore;
    let originals;

    beforeEach(() => {
        usersStore = [];
        threadsStore = [];

        originals = {
            userFindOne: User.findOne,
            userCreate: User.create,
            userFindById: User.findById,
            threadFind: Thread.find,
            threadFindOne: Thread.findOne,
            threadFindOneAndUpdate: Thread.findOneAndUpdate,
            threadFindOneAndDelete: Thread.findOneAndDelete,
            threadProtoSave: Thread.prototype.save,
        };

        User.findOne = (query) => ({
            select: async (projection = "") => {
                const found = usersStore.find((u) => u.email === query.email);
                if (!found) return null;
                const result = { ...found };
                if (!projection.includes("+password")) {
                    delete result.password;
                }
                result.comparePassword = (candidate) =>
                    bcrypt.compare(candidate, found.password);
                return result;
            },
        });

        User.create = async ({ name, email, password }) => {
            const hashedPassword = await bcrypt.hash(password, 4);
            const doc = {
                _id: new mongoose.Types.ObjectId(),
                name,
                email: email.toLowerCase(),
                password: hashedPassword,
            };
            usersStore.push(doc);
            return {
                _id: doc._id,
                name: doc.name,
                email: doc.email,
            };
        };

        User.findById = (id) => ({
            select: async () => {
                const found = usersStore.find((u) => String(u._id) === String(id));
                if (!found) return null;
                return { _id: found._id, name: found.name, email: found.email };
            },
        });

        const matchThreadFilter = (thread, filter) => {
            if (filter.userId && String(thread.userId) !== String(filter.userId)) {
                return false;
            }
            if (filter.threadId && thread.threadId !== filter.threadId) {
                return false;
            }
            if (filter.$or) {
                return filter.$or.some((cond) => {
                    if (cond.title instanceof RegExp) {
                        return cond.title.test(thread.title);
                    }
                    if (cond["messages.content"] instanceof RegExp) {
                        return thread.messages.some((m) =>
                            cond["messages.content"].test(m.content)
                        );
                    }
                    return false;
                });
            }
            return true;
        };

        Thread.find = (filter) => ({
            select() {
                return this;
            },
            sort() {
                return this;
            },
            lean: async () =>
                threadsStore
                    .filter((t) => matchThreadFilter(t, filter))
                    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
                    .map((t) => ({ ...t })),
        });

        Thread.findOne = (filter) => {
            const match = threadsStore.find((t) => matchThreadFilter(t, filter));
            const makeResult = (doc) => {
                if (!doc) return null;
                return {
                    ...doc,
                    messages: [...doc.messages],
                    save: async function saveMock() {
                        doc.messages = [...this.messages];
                        doc.title = this.title;
                        doc.updatedAt = new Date();
                        return doc;
                    },
                };
            };
            const promise = Promise.resolve(makeResult(match));
            promise.lean = async () => (match ? { ...match } : null);
            return promise;
        };

        Thread.findOneAndUpdate = (filter, update) => ({
            lean: async () => {
                const idx = threadsStore.findIndex((t) => matchThreadFilter(t, filter));
                if (idx === -1) return null;
                threadsStore[idx] = {
                    ...threadsStore[idx],
                    ...update.$set,
                    updatedAt: new Date(),
                };
                return { ...threadsStore[idx] };
            },
        });

        Thread.findOneAndDelete = async (filter) => {
            const idx = threadsStore.findIndex((t) => matchThreadFilter(t, filter));
            if (idx === -1) return null;
            const [removed] = threadsStore.splice(idx, 1);
            return removed;
        };

        Thread.prototype.save = async function saveNewThread() {
            const existingIdx = threadsStore.findIndex(
                (t) =>
                    String(t.userId) === String(this.userId) &&
                    t.threadId === this.threadId
            );
            const now = new Date();
            const record = {
                _id: this._id || new mongoose.Types.ObjectId(),
                userId: this.userId,
                threadId: this.threadId,
                title: this.title,
                messages: this.messages.map((m) => ({
                    role: m.role,
                    content: m.content,
                    timestamp: m.timestamp || now,
                })),
                createdAt: this.createdAt || now,
                updatedAt: now,
            };
            if (existingIdx >= 0) {
                threadsStore[existingIdx] = record;
            } else {
                threadsStore.push(record);
            }
            return record;
        };
    });

    afterEach(() => {
        User.findOne = originals.userFindOne;
        User.create = originals.userCreate;
        User.findById = originals.userFindById;
        Thread.find = originals.threadFind;
        Thread.findOne = originals.threadFindOne;
        Thread.findOneAndUpdate = originals.threadFindOneAndUpdate;
        Thread.findOneAndDelete = originals.threadFindOneAndDelete;
        Thread.prototype.save = originals.threadProtoSave;
    });

    it("formats conversation history for Gemini and handles generated and streamed text", async () => {
        const requests = [];
        const client = {
            models: {
                generateContent: async (request) => {
                    requests.push(request);
                    return { text: "Gemini response" };
                },
                generateContentStream: async function* (request) {
                    requests.push(request);
                    yield { text: "Gemini " };
                    yield { text: "stream" };
                },
            },
        };
        const messages = [
            { role: "user", content: "Hi" },
            { role: "assistant", content: "Hello" },
            { role: "user", content: "Continue" },
        ];

        const response = await getGeminiAPIResponse(messages, client);
        assert.equal(response, "Gemini response");
        assert.equal(requests[0].model, "gemini-3.5-flash-lite");
        assert.deepEqual(
            requests[0].contents.map(({ role }) => role),
            ["user", "model", "user"]
        );
        assert.ok(requests[0].config.systemInstruction);

        const tokens = [];
        const streamedResponse = await streamGeminiAPIResponse({
            messages,
            client,
            onToken: (token) => tokens.push(token),
        });
        assert.deepEqual(tokens, ["Gemini ", "stream"]);
        assert.equal(streamedResponse, "Gemini stream");
    });

    it("registers, logs in, validates JWT, and isolates user conversations", async () => {
        const app = createApp({ apiLimiter: null, authLimiter: null, chatLimiter: null });
        const { server, baseUrl } = await startTestServer(app);

        try {
            // Unauthenticated access should be blocked
            const unauthRes = await fetch(`${baseUrl}/api/thread`);
            assert.equal(unauthRes.status, 401);

            // Register Alice
            const regRes = await fetch(`${baseUrl}/api/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "Alice",
                    email: "alice@example.com",
                    password: "StrongPassword123",
                }),
            });
            assert.equal(regRes.status, 201);
            const regData = await regRes.json();
            assert.ok(regData.token);
            assert.equal(regData.user.email, "alice@example.com");
            assert.equal(regData.user.password, undefined);

            // Duplicate email rejected with 409
            const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "Alice Two",
                    email: "alice@example.com",
                    password: "StrongPassword123",
                }),
            });
            assert.equal(dupRes.status, 409);

            // Wrong password rejected with 401
            const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "alice@example.com",
                    password: "WrongPassword",
                }),
            });
            assert.equal(badLoginRes.status, 401);

            // Valid login succeeds
            const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "alice@example.com",
                    password: "StrongPassword123",
                }),
            });
            assert.equal(loginRes.status, 200);
            const loginData = await loginRes.json();

            // Register Bob
            const bobRes = await fetch(`${baseUrl}/api/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "Bob",
                    email: "bob@example.com",
                    password: "StrongPassword123",
                }),
            });
            const bobData = await bobRes.json();

            // Seed Alice's thread
            threadsStore.push({
                _id: new mongoose.Types.ObjectId(),
                userId: regData.user.id,
                threadId: "alice-thread-1",
                title: "JWT Auth Notes",
                messages: [{ role: "user", content: "Explain JWT tokens" }],
                createdAt: new Date(),
                updatedAt: new Date(),
            });

            // Bob cannot read, rename, or delete Alice's thread
            const bobList = await fetch(`${baseUrl}/api/thread`, {
                headers: { Authorization: `Bearer ${bobData.token}` },
            });
            assert.deepEqual(await bobList.json(), []);

            const bobGet = await fetch(`${baseUrl}/api/thread/alice-thread-1`, {
                headers: { Authorization: `Bearer ${bobData.token}` },
            });
            assert.equal(bobGet.status, 404);

            const bobPatch = await fetch(`${baseUrl}/api/thread/alice-thread-1`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${bobData.token}`,
                },
                body: JSON.stringify({ title: "Hacked" }),
            });
            assert.equal(bobPatch.status, 404);

            // Alice can search, rename, and delete her thread
            const searchRes = await fetch(`${baseUrl}/api/thread?q=JWT`, {
                headers: { Authorization: `Bearer ${loginData.token}` },
            });
            assert.equal(searchRes.status, 200);
            const searchList = await searchRes.json();
            assert.equal(searchList.length, 1);
            assert.equal(searchList[0].threadId, "alice-thread-1");

            const renameRes = await fetch(`${baseUrl}/api/thread/alice-thread-1`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${loginData.token}`,
                },
                body: JSON.stringify({ title: "Renamed Chat" }),
            });
            assert.equal(renameRes.status, 200);
            const renamed = await renameRes.json();
            assert.equal(renamed.title, "Renamed Chat");

            const deleteRes = await fetch(`${baseUrl}/api/thread/alice-thread-1`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${loginData.token}` },
            });
            assert.equal(deleteRes.status, 200);
            assert.equal(threadsStore.length, 0);
        } finally {
            server.close();
        }
    });

    it("streams AI responses via SSE and persists conversation history", async () => {
        const mockStreamReply = async ({ messages, onToken }) => {
            assert.equal(messages[messages.length - 1].content, "Say hello word by word");
            const tokens = ["Hello", " ", "world", "!"];
            for (const token of tokens) {
                await onToken(token);
            }
            return tokens.join("");
        };

        const app = createApp({
            apiLimiter: null,
            authLimiter: null,
            chatLimiter: null,
            streamReply: mockStreamReply,
        });
        const { server, baseUrl } = await startTestServer(app);

        try {
            const regRes = await fetch(`${baseUrl}/api/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "Streamer",
                    email: "stream@example.com",
                    password: "StrongPassword123",
                }),
            });
            const { token } = await regRes.json();

            const streamRes = await fetch(`${baseUrl}/api/chat/stream`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    threadId: "stream-thread-1",
                    message: "Say hello word by word",
                }),
            });

            assert.equal(streamRes.status, 200);
            assert.match(streamRes.headers.get("content-type"), /text\/event-stream/);

            const bodyText = await streamRes.text();
            assert.match(bodyText, /event: meta/);
            assert.match(bodyText, /event: token[\s\S]*"token":"Hello"/);
            assert.match(bodyText, /event: token[\s\S]*"token":"world"/);
            assert.match(bodyText, /event: done[\s\S]*"reply":"Hello world!"/);

            // Verify persisted in store
            const threadRes = await fetch(`${baseUrl}/api/thread/stream-thread-1`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            assert.equal(threadRes.status, 200);
            const threadData = await threadRes.json();
            assert.equal(threadData.messages.length, 2);
            assert.equal(threadData.messages[0].content, "Say hello word by word");
            assert.equal(threadData.messages[1].content, "Hello world!");
        } finally {
            server.close();
        }
    });

    it("enforces input validation, security headers, rate limiting, and safe error handling", async () => {
        const app = createApp({
            apiLimiter: null,
            authLimiter: createAuthLimiter({ limit: 3, windowMs: 60_000 }),
            chatLimiter: createChatLimiter({ limit: 2, windowMs: 60_000 }),
        });
        const { server, baseUrl } = await startTestServer(app);

        try {
            // Security headers from helmet & disabled x-powered-by
            const healthRes = await fetch(`${baseUrl}/api/health`);
            assert.equal(healthRes.status, 200);
            assert.equal(healthRes.headers.get("x-powered-by"), null);
            assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");

            // Input validation rejects invalid registration payload
            const invalidReg = await fetch(`${baseUrl}/api/auth/register`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "A",
                    email: "not-an-email",
                    password: "short",
                }),
            });
            assert.equal(invalidReg.status, 400);
            const invalidData = await invalidReg.json();
            assert.equal(invalidData.code, "VALIDATION_ERROR");
            assert.ok(Array.isArray(invalidData.details));

            // Rate limiter triggers 429 on repeated auth attempts
            const attempt1 = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "user@example.com",
                    password: "password123",
                }),
            });
            assert.equal(attempt1.status, 401);

            const attempt2 = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "user@example.com",
                    password: "password123",
                }),
            });
            assert.equal(attempt2.status, 401);

            const attempt3 = await fetch(`${baseUrl}/api/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    email: "user@example.com",
                    password: "password123",
                }),
            });
            assert.equal(attempt3.status, 429);
            const rateLimitData = await attempt3.json();
            assert.equal(rateLimitData.code, "RATE_LIMIT_EXCEEDED");

            // Secret redaction & provider error normalization
            const redacted = redactSecrets(
                `Failed with key ${process.env.GEMINI_API_KEY} and ${process.env.JWT_SECRET}`
            );
            assert.ok(!redacted.includes(process.env.GEMINI_API_KEY));
            assert.ok(!redacted.includes(process.env.JWT_SECRET));

            const providerErr = Object.assign(new Error("Invalid API key sk-secret"), {
                status: 401,
            });
            const normalized = normalizeError(providerErr);
            assert.equal(normalized.statusCode, 502);
            assert.equal(normalized.code, "AI_PROVIDER_AUTH_ERROR");
            assert.ok(!normalized.message.includes("sk-"));

            const invalidGeminiKeyErr = Object.assign(
                new Error(
                    JSON.stringify({
                        error: {
                            code: 400,
                            status: "INVALID_ARGUMENT",
                            details: [{ reason: "API_KEY_INVALID" }],
                        },
                    })
                ),
                { status: 400 }
            );
            const invalidGeminiKey = normalizeError(invalidGeminiKeyErr);
            assert.equal(invalidGeminiKey.statusCode, 502);
            assert.equal(invalidGeminiKey.code, "AI_PROVIDER_AUTH_ERROR");

            const invalidGeminiRequest = normalizeError(
                Object.assign(new Error("Model not found"), { status: 404 })
            );
            assert.equal(invalidGeminiRequest.statusCode, 502);
            assert.equal(invalidGeminiRequest.code, "AI_PROVIDER_REQUEST_ERROR");

            const quotaErr = Object.assign(new Error("Insufficient API credits"), {
                status: 429,
                code: "credit_balance_exhausted",
                type: "insufficient_quota",
            });
            const quotaNormalized = normalizeError(quotaErr);
            assert.equal(quotaNormalized.statusCode, 402);
            assert.equal(quotaNormalized.code, "AI_QUOTA_EXHAUSTED");

            const rateLimitErr = Object.assign(new Error("Rate limit exceeded"), {
                status: 429,
                code: "rate_limit_exceeded",
            });
            const rateLimitNormalized = normalizeError(rateLimitErr);
            assert.equal(rateLimitNormalized.statusCode, 429);
            assert.equal(rateLimitNormalized.code, "AI_RATE_LIMIT");
        } finally {
            server.close();
        }
    });
});
