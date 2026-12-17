import { useState } from "react";
import { apiFetch } from "./api.js";
import blackLogo from "./assets/blacklogo.png";
import "./AuthPage.css";

function AuthPage({ onAuthSuccess }) {
    const [mode, setMode] = useState("login");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const isRegister = mode === "register";

    const switchMode = (nextMode) => {
        setMode(nextMode);
        setError("");
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError("");

        if (isRegister && name.trim().length < 2) {
            setError("Name must be at least 2 characters.");
            return;
        }
        if (!email.trim()) {
            setError("Please enter your email address.");
            return;
        }
        if (isRegister && password.length < 8) {
            setError("Password must be at least 8 characters.");
            return;
        }
        if (!password) {
            setError("Please enter your password.");
            return;
        }

        setLoading(true);
        try {
            const endpoint = isRegister ? "/auth/register" : "/auth/login";
            const payload = isRegister
                ? { name: name.trim(), email: email.trim(), password }
                : { email: email.trim(), password };

            const data = await apiFetch(endpoint, {
                method: "POST",
                body: payload,
            });
            onAuthSuccess(data);
        } catch (err) {
            setError(err.message || "Authentication failed. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="authContainer">
            <div className="authCard">
                <div className="authHeader">
                    <img src={blackLogo} alt="SigmaGPT logo" className="authLogo" />
                    <h1>SigmaGPT</h1>
                    <p>
                        {isRegister
                            ? "Create an account to save and manage your AI conversations"
                            : "Sign in to access your AI chat history"}
                    </p>
                </div>

                <div className="authTabs" role="tablist">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={!isRegister}
                        className={`authTab ${!isRegister ? "active" : ""}`}
                        onClick={() => switchMode("login")}
                    >
                        Sign In
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={isRegister}
                        className={`authTab ${isRegister ? "active" : ""}`}
                        onClick={() => switchMode("register")}
                    >
                        Create Account
                    </button>
                </div>

                {error && (
                    <div className="authError" role="alert">
                        <i className="fa-solid fa-circle-exclamation"></i>
                        <span>{error}</span>
                    </div>
                )}

                <form className="authForm" onSubmit={handleSubmit} noValidate>
                    {isRegister && (
                        <div className="authField">
                            <label htmlFor="auth-name">Name</label>
                            <input
                                id="auth-name"
                                type="text"
                                placeholder="Your name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                autoComplete="name"
                                disabled={loading}
                                required
                            />
                        </div>
                    )}

                    <div className="authField">
                        <label htmlFor="auth-email">Email</label>
                        <input
                            id="auth-email"
                            type="email"
                            placeholder="you@example.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            autoComplete="email"
                            disabled={loading}
                            required
                        />
                    </div>

                    <div className="authField">
                        <label htmlFor="auth-password">Password</label>
                        <div className="passwordInputWrap">
                            <input
                                id="auth-password"
                                type={showPassword ? "text" : "password"}
                                placeholder={
                                    isRegister ? "At least 8 characters" : "Enter your password"
                                }
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                autoComplete={
                                    isRegister ? "new-password" : "current-password"
                                }
                                disabled={loading}
                                required
                            />
                            <button
                                type="button"
                                className="passwordToggle"
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? "Hide password" : "Show password"}
                            >
                                <i
                                    className={`fa-regular ${
                                        showPassword ? "fa-eye-slash" : "fa-eye"
                                    }`}
                                ></i>
                            </button>
                        </div>
                    </div>

                    <button type="submit" className="authSubmit" disabled={loading}>
                        {loading
                            ? isRegister
                                ? "Creating account..."
                                : "Signing in..."
                            : isRegister
                            ? "Create Account"
                            : "Sign In"}
                    </button>
                </form>
            </div>
        </div>
    );
}

export default AuthPage;
