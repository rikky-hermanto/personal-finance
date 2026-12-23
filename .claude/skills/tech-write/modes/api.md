# Mode: API Reference

*Triggered by: `api [target]`*

An API reference is used by developers mid-implementation. Every second they spend re-reading it is a second they're not writing code. Structure it so they can scan to the exact answer they need.

### Step 1 — Load the target and detect its type

If a controller, route file, or endpoint file is specified, read it. Also read:
- The corresponding DTO/request model
- The validation layer for the endpoint
- Any handler or service the endpoint calls (for accurate description of behavior)

**Detect the target type — each gets a different documentation shape:**

| Target type | How to recognize | What to document |
|-------------|-----------------|------------------|
| (a) .NET REST endpoint | `[ApiController]` controller in `apps/api/src/PersonalFinance.Api/Controllers/` | Method/path, request, response, error cases, curl example (default structure below) |
| (b) Supabase PostgREST table or Storage bucket | Entity inheriting `BaseModel` with `[Table]` attributes, `supabase.From<T>()` access, or a Storage bucket like `bank-statements/` | Table schema (columns, types, constraints), RLS policies, example `supabase-js` and `supabase-csharp` queries (Storage: bucket name, path convention, upload/download examples) |
| (c) Python AI service endpoint | FastAPI route in `services/ai-service/app/main.py` | Endpoint method/path, Pydantic request/response models (field names, types, defaults), provider notes (Gemini/Anthropic behavior differences, structured-output mode) |

For (b), also read the relevant migration in `supabase/migrations/` for the authoritative schema and RLS policies. For (c), also read `services/ai-service/app/models.py` and the TransactionDto contract in `.claude/rules/ai-service.md`.

### Template variant for (b) — Supabase PostgREST / Storage target

---

### Table: `[table_name]`

**Description:** One sentence — what this table stores and which feature owns it.

**Schema**

| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| `id` | bigint | PK | |

**RLS policies**

| Policy | Operation | Rule |
|--------|-----------|------|
| | SELECT/INSERT/... | e.g. `USING (true)` (placeholder — note if permissive) |

**Query examples**

```csharp
// supabase-csharp (.NET)
var rows = await supabase.From<Entity>().Filter("col", Operator.Equals, value).Get();
```

```ts
// supabase-js (frontend)
const { data, error } = await supabase.from('table_name').select('*').eq('col', value);
```

---

### Step 2 — Determine what to document

List every public endpoint in scope. For each, extract:
- Method + path
- Auth requirement
- Request body / query params / path params
- Response shape (success and all error cases)
- Side effects (what else changes when this is called)

### Output structure for each endpoint:

---

### `[METHOD] [/path]`

**Description:** One sentence. The action this endpoint performs, from the caller's perspective. Active voice. (`Creates a new transaction from a CSV upload` not `This endpoint is used to...`)

**Authentication:** Required / Not required — [mechanism if required]

**Request**

| Parameter | In | Type | Required | Description |
|-----------|----|------|----------|-------------|
| `fieldName` | body/query/path | string/number/boolean | Yes/No | What it is and valid values |

Request body example (only if body is not trivially described by the table):
```json
{
  "field": "value"
}
```

**Response**

`200 OK` — [what the response represents in one phrase]

```json
{
  "field": "value"
}
```

**Error responses**

| Status | When | Response |
|--------|------|----------|
| 400 | Validation failed | `{ "errors": [...] }` |
| 404 | Entity not found | `{ "message": "..." }` |
| 500 | Unexpected server error | `{ "message": "..." }` |

**Notes:** (only if there is a meaningful behavioral nuance, constraint, or gotcha — omit if empty)

**curl example:**
```bash
curl -X METHOD http://localhost:7208/path \
  -H "Content-Type: application/json" \
  -d '{"field": "value"}'
```

---

### Writing rules for API Reference mode

- One endpoint = one section. Never merge two endpoints into one section.
- Every parameter must have a description — `fieldName: string` with no description is useless.
- Always document the error cases. Happy path only is not documentation.
- Examples must be real (matching the actual schema) — not `"foo": "bar"` placeholders.
- If the endpoint has async behavior (returns 202 and does work later), say so explicitly and describe the follow-up mechanism.
