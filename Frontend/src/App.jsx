import "./App.css";
import Sidebar from "./Sidebar.jsx";
import ChatWindow from "./ChatWindow.jsx";
import AuthPage from "./AuthPage.jsx";
import { MyContext } from "./MyContext.jsx";
import { useState, useEffect, useCallback, useRef } from "react";
import { v1 as uuidv1 } from "uuid";
import {
    apiFetch,
    clearStoredAuth,
    getStoredToken,
    getStoredUser,
    setStoredAuth,
} from "./api.js";

function App() {
    const [token, setToken] = useState(() => getStoredToken());
    const [user, setUser] = useState(() => getStoredUser());
    const [authChecking, setAuthChecking] = useState(() => Boolean(getStoredToken()));

    const [prompt, setPrompt] = useState("");
    const [currThreadId, setCurrThreadId] = useState(() => uuidv1());
    const [prevChats, setPrevChats] = useState([]);
    const [newChat, setNewChat] = useState(true);
    const [allThreads, setAllThreads] = useState([]);
    const [isStreaming, setIsStreaming] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [sidebarOpen, setSidebarOpen] = useState(false);

    const streamAbortRef = useRef(null);

    const logout = useCallback(() => {
        streamAbortRef.current?.abort();
        clearStoredAuth();
        setToken("");
        setUser(null);
        setAllThreads([]);
        setPrevChats([]);
        setPrompt("");
        setNewChat(true);
        setCurrThreadId(uuidv1());
        setSearchQuery("");
        setIsStreaming(false);
        setSidebarOpen(false);
    }, []);

    useEffect(() => {
        if (!token) {
            setAuthChecking(false);
            return;
        }

        let cancelled = false;
        const verifySession = async () => {
            try {
                const data = await apiFetch("/auth/me", { token });
                if (!cancelled) {
                    setUser(data.user);
                    setStoredAuth(token, data.user);
                }
            } catch {
                if (!cancelled) {
                    logout();
                }
            } finally {
                if (!cancelled) {
                    setAuthChecking(false);
                }
            }
        };

        verifySession();
        return () => {
            cancelled = true;
        };
    }, [token, logout]);

    const handleAuthSuccess = useCallback(({ token: nextToken, user: nextUser }) => {
        setStoredAuth(nextToken, nextUser);
        setToken(nextToken);
        setUser(nextUser);
        setCurrThreadId(uuidv1());
        setPrevChats([]);
        setNewChat(true);
        setAllThreads([]);
        setSearchQuery("");
    }, []);

    const refreshThreads = useCallback(
        async (queryOverride) => {
            if (!token) return;
            const query = queryOverride !== undefined ? queryOverride : searchQuery;
            const trimmed = query.trim();
            const path = trimmed
                ? `/thread?q=${encodeURIComponent(trimmed)}`
                : "/thread";

            try {
                const threads = await apiFetch(path, { token });
                setAllThreads(Array.isArray(threads) ? threads : []);
            } catch (err) {
                if (err.status === 401) {
                    logout();
                }
            }
        },
        [token, searchQuery, logout]
    );

    if (authChecking) {
        return (
            <div className="authCheckingScreen">
                <div className="authCheckingSpinner"></div>
                <p>Restoring your session...</p>
            </div>
        );
    }

    if (!token || !user) {
        return <AuthPage onAuthSuccess={handleAuthSuccess} />;
    }

    const providerValues = {
        prompt,
        setPrompt,
        currThreadId,
        setCurrThreadId,
        newChat,
        setNewChat,
        prevChats,
        setPrevChats,
        allThreads,
        setAllThreads,
        isStreaming,
        setIsStreaming,
        searchQuery,
        setSearchQuery,
        sidebarOpen,
        setSidebarOpen,
        streamAbortRef,
        token,
        user,
        logout,
        refreshThreads,
    };

    return (
        <div className="app">
            <MyContext.Provider value={providerValues}>
                <Sidebar />
                <ChatWindow />
            </MyContext.Provider>
        </div>
    );
}

export default App;
