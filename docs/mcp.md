# AI queries (MCP)

Read-only access for AI clients, included in **Negocio Pro**, for admins only.

## Use

1. Admin → Configuraciones → "Consultas con IA (MCP)" → create a key. It is shown once.
2. In the AI client add a remote MCP server (Streamable HTTP) with URL `https://<your domain>/api/mcp` and the header
   `Authorization: Bearer <key>`.

Claude Code: `claude mcp add --transport http biller https://<your domain>/api/mcp --header "Authorization: Bearer <key>"`

Clients that only accept OAuth for remote servers cannot connect: this endpoint authenticates with keys.

## Tools

| Tool | Answers |
|---|---|
| `sales_summary` | count, total, VAT, discounts, by day |
| `top_products` | best sellers by amount |
| `sales_by_cashier` | sales per cashier |
| `low_stock` | products about to run out |

Days are Paraguayan days (UTC-3). Only completed sales count; partial credit notes are not subtracted.

## Rules (`src/lib/mcp`)

- Company and user come from the stored key; nothing sent by the client selects them.
- Every call re-checks the key (not revoked), its owner (active admin) and the plan. A cancelled subscription can
  still query (data stays readable) but cannot create keys.
- Keys are stored as SHA-256 hashes. Every tool call is logged (`McpQueryLog`) with its arguments and result.
- Requests with a foreign `Origin` are refused.

## Pending

- Rate limit per key.
- The log screen shows the last 20 queries; nothing deletes old rows.
