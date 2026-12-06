# TASK-00 — STEP 0 (BLOCKING discovery only)

We are building VeriGate on top of the imported MandateFleet base.
Concordium = identity/accountability plane, Sepolia = execution plane. NO Rust contracts.
Do NOT modify existing `src/` or `tests/` yet. All 161 existing tests must stay green.

Execute ONLY STEP 0 against the hosted Concordium MCP endpoint:

- MCP endpoint: `https://agent-registry-mcp.concordium.com/mcp`
- Transport: JSON-RPC 2.0

## Required steps

1. Commit `specs/TASK-00.md` first (save the full TASK-00 spec).
2. Call `tools/list` on the MCP endpoint and dump every tool + its `inputSchema` to
   `specs/concordium-tools.json`.
3. Call `tools/call` for:
   - `contract_info` with `{ "network": "testnet" }`
   - `network_status` with `{ "network": "testnet" }`
   - `agent_registry_capabilities` with `{ "network": "testnet" }`
4. Record the exact returned CIS-8004 and CIS-8 index/subindex, module refs, gRPC
   endpoint, finalised block, and any unavailable tools in `specs/DECISIONS.md` with a
   UTC timestamp.
5. Do NOT guess any addresses or schemas. If `contract_info` fails or testnet is not
   configured, STOP and report the exact error.

STOP after STEP 0. Do NOT write wallet or broadcast code yet. Print the full outputs of
`contract_info`, `network_status`, and `agent_registry_capabilities`.

## Constraints

- No Rust contracts.
- Concordium is the identity/accountability plane.
- Sepolia is the execution plane.
- Do not modify existing `src/` or `tests/` during STEP 0.
- All 161 existing tests must remain green.
