# Known Mantle RPC Issues and Mitigations

This document tracks RPC indexer quirks and provides retry/retry-with-backoff patterns for production Mantle Sepolia (5003) and Mantle mainnet (5000) use.

## Mantle Sepolia (5003)

### Issue 1: Indexer Lag on `waitForTransactionReceipt`

**Symptom**: `waitForTransactionReceipt` times out or returns `null` even after a transaction is mined.

**Root Cause**: The RPC indexer may lag 1-5 blocks behind the head before updating receipt availability.

**Mitigation** (implemented as `waitForReceiptWithRetry` in `web/lib/rpcRetry.ts`
and `agent/src/client.ts`):
```typescript
async function waitForReceiptWithRetry(txHash: string, maxRetries = 10) {
  for (let i = 0; i < maxRetries; i++) {
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
    });
    if (receipt) return receipt;
    await new Promise(resolve => setTimeout(resolve, 1000 * (i + 1))); // exponential backoff
  }
  throw new Error(`Receipt not found after ${maxRetries} retries`);
}
```

### Issue 2: `getLogs` Hangs on Full-Range Queries

**Symptom**: `getLogs` from block 0 (genesis) hangs or returns `"connection reset"` from the RPC.

**Root Cause**: The RPC has connection limits on large log ranges; browser contexts are especially prone to timeouts.

**Mitigation** (implemented as `getLogsWithRetry` in `web/lib/rpcRetry.ts` and
`getBoundedLogs` in `agent/src/client.ts`; `DEPLOY_BLOCK` is sourced from
`NEXT_PUBLIC_DEPLOY_BLOCK`, never hardcoded):
```typescript
const DEPLOY_BLOCK = BigInt(process.env.NEXT_PUBLIC_DEPLOY_BLOCK ?? "0"); // set to the real deploy block

async function getLogsBounded(eventName: string, maxPages = 10) {
  const pageSize = 1000n;
  const toBlock = await publicClient.getBlockNumber();
  const fromBlock = DEPLOY_BLOCK > toBlock - pageSize * BigInt(maxPages)
    ? DEPLOY_BLOCK
    : toBlock - pageSize * BigInt(maxPages);

  return publicClient.getLogs({
    address: DECISION_LOG_ADDRESS,
    events: parseAbi([`event ${eventName}(...)`]),
    fromBlock,
    toBlock,
  });
}
```

### Issue 3: State Lag on `readContract` Calls

**Symptom**: `readContract` returns stale state after a transaction; the updated state appears 1-3 blocks later.

**Root Cause**: Indexer does not immediately reflect state changes; reads are from a slightly delayed snapshot.

**Mitigation**: Add a small delay after broadcasts before reading:
```typescript
await broadcastTransaction(...);
await new Promise(resolve => setTimeout(resolve, 3000)); // 3s grace period
const updatedState = await readContract(...);
```

## Mantle Mainnet (5000)

Same patterns apply; adjust retry counts based on network congestion (typically more stable than Sepolia).

## Frontend Verification Checklist

- [ ] All `waitForTransactionReceipt` calls wrapped in retry helper
- [ ] All `getLogs` calls bounded by `DEPLOY_BLOCK` and page limit
- [ ] No `getLogs` from block 0 in browser context
- [ ] Post-broadcast read-state calls include 2-3s delay
- [ ] Console logs captured for failed RPC calls (for QA agents)
- [ ] Timeout values set conservatively (30s for Sepolia, 10s for mainnet)

## Reporting New Issues

If you encounter an RPC issue not listed here:

1. Note the symptom (timeout, null return, connection reset, etc.)
2. Record the block range and contract address
3. Check if it's transient (try again in 30s) or persistent
4. Add to this file with mitigation steps
5. Link the commit that added the mitigation

---

**Last verified**: 2026-06-13 (Mantle Sepolia RPC https://rpc.sepolia.mantle.xyz operational)
