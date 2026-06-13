# Known RPC Issues – Mantle Sepolia (5003)

Document any Mantle Sepolia RPC quirks here as they are discovered.
Agents and frontend code should consult this file before wiring new chain interactions.

## Indexer lag on receipts

**Observed:** `waitForTransactionReceipt` may throw errors including:
- `no matching receipts found`
- `could not be found`
- `Transaction receipt with hash … not found`
- `missing trie node` (state propagation lag)

**Mitigation:** Use `waitForReceiptWithRetry` from `lib/rpcRetry.ts` for all receipt waits.
Default: 15 attempts, 2s base delay with 1.5x back-off.

## getLogs with large block ranges

**Observed:** Requests spanning more than ~1000 blocks may time out or return empty.

**Mitigation:** `getLogsWithRetry` in `lib/rpcRetry.ts` paginates with 1000-block pages and
retries each page up to 4 times. All getLogs calls MUST start from `DEPLOY_BLOCK` (set in
`NEXT_PUBLIC_DEPLOY_BLOCK`) and never from genesis block 0.

## eth_getLogs filter limits

**Observed:** Very large `topics` arrays may be rejected.

**Mitigation:** Filter by indexed event args individually; avoid compound multi-topic filters
that are not natively supported by the endpoint.

## RPC endpoint

Primary: `https://rpc.sepolia.mantle.xyz`
Explorer: `https://explorer.sepolia.mantle.xyz`
Chain ID: 5003
Gas token: MNT

No alternative public RPC is currently confirmed for Mantle Sepolia.
If the primary endpoint is unreachable, check https://chainlist.org/?search=mantle for updates.
