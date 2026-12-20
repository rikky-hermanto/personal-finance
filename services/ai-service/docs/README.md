# AI service docs

One folder per use case. Files directly in this folder apply to more than one use case. The use cases follow the table in [Plug and play an LLM vendor](../app/providers/README.md#use-cases). Open the `.html` diagrams in a browser.

Start with the **system design** diagram in each folder: the components and how they connect, on one canvas in the same format as [the platform system design](../../../docs/architecture/diagram-system-design.html). Hover a card or arrow for detail, and click it for limits and source files. The other diagrams go deeper.

## By use case

| Folder | Use case | Endpoints | Docs |
|---|---|---|---|
| `statement-extraction/` | Extract a text, PDF or screenshot statement | `/parse`, `/parse-pdf`, `/parse-image` | [system design](statement-extraction/diagram-system-statement-extraction.html) · [overview](statement-extraction/diagram-ai-statement-ingestion.html) · [sequence](statement-extraction/diagram-statement-ingestion-sequence.html) |
| `categorization/` | Categorize a transaction, suggest categories, categorizer agent | `/categorize`, `/suggest-categories`, `/categorize-agent` | [system design](categorization/diagram-system-categorization.html) · [overview](categorization/diagram-ai-categorization.html) · [categorizer sequence](categorization/diagram-transaction-categorizer-sequence.html) · [agent sequence](categorization/diagram-categorizer-agent-sequence.html) |
| `chat/` | Chat with your data | `/ask`, `/ask/stream`, `/ask/followups` | [system design](chat/diagram-system-chat.html) · [overview](chat/diagram-ai-chat-rag.html) · [sequence](chat/diagram-ai-chat-rag-sequence.html) · [one worked question](chat/diagram-query-pipeline-listrik.html) |
| `semantic-search/` | Semantic search | `/search`, `/embed-transactions` | [system design](semantic-search/diagram-system-semantic-search.html) · [embeddings how-to](semantic-search/rag-embeddings-howto.md) |
| `advisor/` | Financial advisor | `/advisor` | [system design](advisor/diagram-system-advisor.html) · [sequence](advisor/diagram-journey-advisor-sequence.html) · [retired quest generator](advisor/diagram-ai-journey-advisor-retired.html) (removed in PF-152) |
| `portfolio-review/` | Portfolio review | `/portfolio-review` | [system design](portfolio-review/diagram-system-portfolio-review.html) · [overview](portfolio-review/diagram-ai-portfolio-review.html) |
| `mcp/` | Tools for external AI clients | `/mcp` | [system design](mcp/diagram-system-mcp-tools.html) |

## Across use cases

| Doc | What it covers |
|---|---|
| [diagram-ai-system-target.html](diagram-ai-system-target.html) | Target architecture of the whole AI system |
| [diagram-ai-security-governance-sequence.html](diagram-ai-security-governance-sequence.html) | Guardrails and PII masking design |
| [provider-parser-class-diagram.md](provider-parser-class-diagram.md) | Provider and parser classes |
| [LLM-endpoint-test.md](LLM-endpoint-test.md) | How to test the endpoints |
| [langfuse-integration.md](langfuse-integration.md) | Cost and latency tracing per LLM call |
| [Agent-ReAct-demo.md](Agent-ReAct-demo.md) | A generic ReAct loop example, not tied to a use case |
