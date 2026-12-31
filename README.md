# P2 Infinity Vault MCP (HTTP)

Remote MCP server for the P2 Infinity Vault library.

## Endpoint

After deploy: `https://p2-infinity-vault-mcp.vercel.app/api/mcp`  
(or whatever Vercel assigns)

## Tools

- `search_library` — search by name, origin, tags
- `get_by_id` — full record (e.g. CH-097)
- `list_characters` — list with optional heritage filter

## Connect

**Claude / Grok / Cursor (Streamable HTTP):**
```json
{
  "url": "https://YOUR-DEPLOYMENT.vercel.app/api/mcp"
}
```

**stdio clients (via mcp-remote):**
```json
{
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://YOUR-DEPLOYMENT.vercel.app/api/mcp"]
}
```

## CRM tools (separate endpoint)

`https://p2-infinity-vault-mcp.vercel.app/api/crm/mcp?key=<CRM key>`

Tools: `crm_list`, `crm_get`, `crm_add`, `crm_update`, `crm_archive` (archive or restore), `crm_delete`, `crm_stats`.
The key is forwarded to the password-checked Supabase RPCs (`crm_list`, `crm_upsert`, `crm_archive`, `crm_delete`);
any value accepted by `crm._ok` works. The server stores no secret. Keep the URL private.
