# SADRA AI — Render edition

A Persian-first AI chat website with a cute animated robot face and optional local-in-browser face tracking.

## Features
- Node.js/Express app served as one Render web service.
- Text chat routed through OpenRouter's free-model auto-router (`openrouter/free`).
- Each visitor enters their own API key. It is kept in page memory only, not localStorage, cookies, source code, or server environment variables.
- Conversation exists only in the current browser page and is cleared by reload or the new-chat button. No database or chat-history endpoint.
- Camera is requested only after the user taps **روشن‌کردن دوربین**. MediaPipe face landmarks and blendshape scores are processed in the browser; camera frames are never sent to the server or AI model.
- Face reactions are visual cues (face position, smile-like movement, mouth-open movement), not identity recognition or a reliable reading of emotion.

## Deploy on Render
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check: `/healthz`
- Root directory: `sadra-ai`
- Free plan is suitable for testing this lightweight app; Render free services can spin down when idle.

## AI setup
OpenRouter requires an API key, including for its free models. A user enters their own key in the settings panel. The page sends it to this app over HTTPS in a request header; the server forwards it to OpenRouter and does not store or log it. Do not paste API keys into public chats or commit them to Git.

The `openrouter/free` router chooses an available free model. Free usage limits and provider availability can change. If the key is missing or the provider reaches a limit, the app explains that rather than pretending to generate an answer.

## Privacy
The app has no user accounts, database, persistent chat history, or camera upload route. Chat text is forwarded to OpenRouter for model inference. The website loads MediaPipe's browser code and face-landmarker model from public CDNs when camera tracking is started. Camera frames remain in the browser and are not submitted to the application server.