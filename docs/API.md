# API Reference

Base URL: `http://localhost:8000`. Interactive docs, where you can try every endpoint
from the browser, are at <http://localhost:8000/docs>.

| Method | Path         | Purpose                                   |
|--------|--------------|-------------------------------------------|
| POST   | `/upload`    | Upload a document for processing          |
| GET    | `/documents` | List documents and their processing status |
| POST   | `/ask`       | Ask a question about the ready documents  |
| POST   | `/ask/stream`| Same, but the answer streams in as it's generated |

---

## POST /upload

Upload one file as `multipart/form-data`, in a field named `file`.

- Allowed types: `.txt`, `.md`, `.pdf` (case doesn't matter, so `.PDF` works)
- Text files must be UTF-8 (a byte-order mark is fine)
- PDFs must contain real text. Scanned, image-only PDFs are rejected.

The file is checked and its text extracted during the request. Chunking, embedding
and storage happen in the background after the response is sent.

**Response 200**

```json
{ "message": "Document uploaded", "document_id": 1, "status": "processing" }
```

**Errors (400)**

| Message | Cause |
|---------|-------|
| `File type not supported. Use: [...]` | Extension isn't `.txt`, `.md` or `.pdf` |
| `The file is empty.` | Zero-byte upload |
| `Text files must be UTF-8 encoded.` | `.txt`/`.md` in another encoding |
| `Could not read this PDF. It may be damaged or encrypted.` | pdfplumber couldn't open it |
| `No text could be extracted from this file. ...` | Scanned PDF or whitespace-only file |

## GET /documents

Lists all documents, newest first.

**Response 200**

```json
[
  { "id": 1, "filename": "handbook.md", "status": "ready", "created_at": "2026-12-11T13:30:17.882000" }
]
```

`status` is one of:

- `processing`: still being chunked and embedded
- `ready`: searchable
- `failed`: processing hit an error. The details are in the server log, and none of
  its chunks were stored.

Only `ready` documents are used to answer questions.

## POST /ask

**Request body**

```json
{
  "question": "What is the refund policy?",
  "chat_history": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ]
}
```

| Field | Rules |
|-------|-------|
| `question` | Required. Leading/trailing spaces are trimmed; must then be 1–2000 characters. |
| `chat_history` | Optional (omit or `null`). Up to 50 messages, oldest first. |
| `chat_history[].role` | `"user"` or `"assistant"` only. `"system"` is rejected. |
| `chat_history[].content` | Required, up to 8000 characters. |

Only the most recent `CHAT_HISTORY_MESSAGES` (default 4, so the last 2 exchanges)
are sent to the model. The client keeps the history: the server doesn't store
conversations.

**Response 200**

```json
{
  "answer": "Annual plans can be refunded in full within 14 days of purchase... (Source: handbook.md)",
  "sources": ["handbook.md"]
}
```

If no chunk is similar enough to the question, `answer` is
`"I couldn't find relevant information in the uploaded documents to answer your question."`
and `sources` is empty.

**Errors**

- `422`: the body failed validation (blank question, unknown role, too long, etc.).
  The response explains which field.
- `500`: usually an OpenAI or database error. Check the server log.

## POST /ask/stream

Same request body and validation as `/ask`, but the answer is sent piece by piece
as Server-Sent Events (`Content-Type: text/event-stream`) while the model writes
it. Use this endpoint for chat interfaces.

Each event is an `event:` line and a `data:` line holding JSON, followed by a
blank line:

```text
event: sources
data: {"sources": ["handbook.md"]}

event: token
data: {"text": "Annual plans can be "}

event: token
data: {"text": "refunded within 14 days..."}

event: done
data: {}
```

| Event | Data | When |
|-------|------|------|
| `sources` | `{"sources": [...]}` | Once, first, before any text. Most relevant first. Empty if nothing matched. |
| `token` | `{"text": "..."}` | Repeatedly. Append each `text` to build the answer. |
| `done` | `{}` | Last event of a successful answer. |
| `error` | `{"message": "..."}` | The answer failed partway. No `done` follows. Keep or discard the partial text. |

- When no chunk passes the similarity threshold, the stream is `sources` (empty),
  one `token` with the "couldn't find relevant information" message, then `done`.
- Validation errors (`422`) and failures before streaming starts, such as the
  database being down (`500`), are returned as normal HTTP errors, not events.
- The browser `EventSource` API only supports GET, so read this endpoint with
  `fetch()` and a stream reader (example below).
- If the client disconnects, the server stops generating and closes the OpenAI
  request.

---

## Example calls

### bash / macOS / Linux (curl)

```bash
# Upload a document
curl -X POST "http://localhost:8000/upload" \
  -F "file=@samples/handbook.md"

# Check document status
curl "http://localhost:8000/documents"

# Ask a question
curl -X POST "http://localhost:8000/ask" \
  -H "Content-Type: application/json" \
  -d '{"question": "What is the refund policy?"}'

# Follow-up question with history
curl -X POST "http://localhost:8000/ask" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "What about for monthly plans?",
    "chat_history": [
      {"role": "user", "content": "What is the refund policy?"},
      {"role": "assistant", "content": "Annual plans have a 14-day refund policy..."}
    ]
  }'

# Streamed answer (-N turns off curl's buffering so events print as they arrive)
curl -N -X POST "http://localhost:8000/ask/stream" \
  -H "Content-Type: application/json" \
  -d '{"question": "What is the refund policy?"}'
```

### Windows PowerShell

Use `curl.exe` (not `curl`, which is an alias for `Invoke-WebRequest`) for uploads,
and `Invoke-RestMethod` for JSON requests. This avoids quoting problems.

```powershell
# Upload a document
curl.exe -X POST "http://localhost:8000/upload" -F "file=@samples/handbook.md"

# Check document status
Invoke-RestMethod "http://localhost:8000/documents"

# Ask a question
$body = @{ question = "What is the refund policy?" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:8000/ask" -ContentType "application/json" -Body $body

# Follow-up question with history
$body = @{
  question     = "What about for monthly plans?"
  chat_history = @(
    @{ role = "user";      content = "What is the refund policy?" }
    @{ role = "assistant"; content = "Annual plans have a 14-day refund policy..." }
  )
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "http://localhost:8000/ask" -ContentType "application/json" -Body $body

# Streamed answer (curl.exe prints events as they arrive; the JSON goes in a file to avoid quoting issues)
@{ question = "What is the refund policy?" } | ConvertTo-Json | Set-Content -Encoding ascii question.json
curl.exe -N -X POST "http://localhost:8000/ask/stream" -H "Content-Type: application/json" --data-binary "@question.json"
```

### Python

```python
import requests

BASE = "http://localhost:8000"

with open("samples/handbook.md", "rb") as f:
    print(requests.post(f"{BASE}/upload", files={"file": f}).json())

print(requests.get(f"{BASE}/documents").json())

history = []
for question in ["What is the refund policy?", "What about for monthly plans?"]:
    reply = requests.post(f"{BASE}/ask", json={"question": question, "chat_history": history}).json()
    print(reply["answer"], reply["sources"])
    history += [{"role": "user", "content": question},
                {"role": "assistant", "content": reply["answer"]}]
```

Streaming with `requests`:

```python
import json, requests

with requests.post(f"{BASE}/ask/stream", json={"question": "What is the refund policy?"}, stream=True) as r:
    r.raise_for_status()
    event = None
    for line in r.iter_lines(decode_unicode=True):
        if line.startswith("event: "):
            event = line[7:]
        elif line.startswith("data: "):
            data = json.loads(line[6:])
            if event == "sources":
                print("Sources:", data["sources"])
            elif event == "token":
                print(data["text"], end="", flush=True)
            elif event == "error":
                print("\n[error]", data["message"])
```

(`requests` isn't in `requirements.txt`; `pip install requests` to run these.)

### Browser JavaScript (fetch)

```js
async function askStream(question, chatHistory, onToken, onSources) {
  const res = await fetch("http://localhost:8000/ask/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, chat_history: chatHistory }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const events = buffer.split("\n\n");
    buffer = events.pop(); // keep the incomplete last event
    for (const block of events) {
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? "{}");
      if (event === "sources") onSources(data.sources);
      else if (event === "token") onToken(data.text);
      else if (event === "error") throw new Error(data.message);
    }
  }
}
```

Calling the API from a web page on another origin needs CORS, which the server
doesn't enable yet. It's planned with the frontend (see [ROADMAP.md](ROADMAP.md)).
