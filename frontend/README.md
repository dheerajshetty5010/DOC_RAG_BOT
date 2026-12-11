# Doc Q&A - RAG Agent: frontend

A Next.js chat interface for the Doc Q&A - RAG Agent API. Add documents, watch them get
processed, and ask questions. Answers stream in as they're written, with the
source documents marked underneath.

## Run it

The backend must be running first (see [../docs/SETUP.md](../docs/SETUP.md)).

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:3000>.

The API address defaults to `http://localhost:8000`. To use another one, copy
`.env.example` to `.env.local` and change `NEXT_PUBLIC_API_URL`. The backend's
`CORS_ORIGINS` must include the address the frontend is served from.

## Scripts

| Command | What it does |
|---------|--------------|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run lint` | ESLint |

## Structure

```text
frontend/
├── app/
│   ├── layout.tsx        # Fonts (Literata, Public Sans) and page metadata
│   ├── page.tsx          # Renders ChatApp
│   └── globals.css       # Palette, answer typography, source highlight, cursor
├── components/
│   ├── ChatApp.tsx       # Layout, conversation state, composer, streaming
│   ├── Answer.tsx        # One answer: Markdown text plus its sources
│   └── DocumentPanel.tsx # Upload area and document status list
└── lib/
    ├── api.ts            # API client, including the /ask/stream event reader
    └── useDocuments.ts   # Loads documents; polls while any are processing
```

## How it behaves

- **Uploading:** drop files or choose them. Files other than PDF, Markdown and
  text are refused in the browser, and server errors (empty file, unreadable PDF,
  wrong encoding) appear under the upload area. The list polls every 2 seconds
  while anything is processing.
- **Asking:** the question box is enabled once at least one document is Ready.
  Press Enter to send and Shift+Enter for a new line. Stop cancels a streaming
  answer, which also stops generation on the server.
- **Conversation:** the last 5 completed exchanges are sent as `chat_history` so
  follow-up questions work. Stopped or failed answers are left out. New chat
  clears everything. Nothing is stored. Reloading the page starts a new chat.
- **Errors:** a failed answer shows the reason and a Try again button. If the API
  can't be reached, the documents panel says so and keeps retrying.
- **Small screens:** the documents panel becomes a full-screen drawer, opened
  from the header. Escape or Close dismisses it.
