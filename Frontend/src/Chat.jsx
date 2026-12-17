import "./Chat.css";
import { useContext, useEffect, useRef } from "react";
import { MyContext } from "./MyContext.jsx";
import ReactMarkdown from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import { ScaleLoader } from "react-spinners";
import "highlight.js/styles/github-dark.css";

function Chat() {
    const { newChat, prevChats, isStreaming } = useContext(MyContext);
    const endRef = useRef(null);

    useEffect(() => {
        endRef.current?.scrollIntoView({
            behavior: isStreaming ? "auto" : "smooth",
        });
    }, [prevChats, isStreaming]);

    return (
        <div className="chatsContainer">
            {newChat && prevChats.length === 0 ? (
                <div className="welcomeHero">
                    <h1>Start a New Chat!</h1>
                    <p>Ask a question, debug code, or continue a saved conversation from the sidebar.</p>
                </div>
            ) : (
                <div className="chats">
                    {prevChats.map((chat, idx) => {
                        const isLastMessage = idx === prevChats.length - 1;
                        const isWaitingFirstToken =
                            isLastMessage &&
                            isStreaming &&
                            chat.role === "assistant" &&
                            !chat.content;

                        return (
                            <div
                                className={chat.role === "user" ? "userDiv" : "gptDiv"}
                                key={chat._id || idx}
                            >
                                {chat.role === "user" ? (
                                    <p className="userMessage">{chat.content}</p>
                                ) : isWaitingFirstToken ? (
                                    <div className="streamingLoader">
                                        <ScaleLoader color="#ececec" height={16} />
                                    </div>
                                ) : (
                                    <div
                                        className={`assistantMarkdown ${
                                            isLastMessage && isStreaming ? "streamingActive" : ""
                                        }`}
                                    >
                                        <ReactMarkdown rehypePlugins={[rehypeHighlight]}>
                                            {chat.content}
                                        </ReactMarkdown>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    <div ref={endRef} />
                </div>
            )}
        </div>
    );
}

export default Chat;
