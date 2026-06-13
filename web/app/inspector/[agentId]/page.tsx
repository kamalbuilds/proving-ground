/**
 * Decision Inspector detail page for a specific agent.
 * Server component: fetches all decisions from chain and renders inline.
 *
 * Route: /inspector/[agentId]
 */
import { notFound } from "next/navigation";
import Link from "next/link";
import { fetchAgentDecisionEvents } from "@/lib/decisions";
import { fetchAgentScore } from "@/lib/leaderboard";
import { publicClient } from "@/lib/viemClient";
import { ERC8004_IDENTITY_REGISTRY, DECISION_LOG_ADDRESS, REPUTATION_ORACLE_ADDRESS } from "@/lib/contracts";
import { IDENTITY_REGISTRY_ABI } from "@/lib/abis";
import { DecisionEventRow } from "@/components/DecisionEventRow";
import { ScoreBadge } from "@/components/ScoreBadge";
import { shortenHex, explorerAddrUrl, formatDecisionScore } from "@/lib/format";
import type { DecisionEvent } from "@/lib/decisions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface PageParams {
  params: Promise<{ agentId: string }>;
}

async function loadAgentData(agentId: bigint) {
  const [owner, agentWallet, tokenURI] = await Promise.all([
    publicClient.readContract({
      address: ERC8004_IDENTITY_REGISTRY,
      abi: IDENTITY_REGISTRY_ABI,
      functionName: "ownerOf",
      args: [agentId],
    }),
    publicClient.readContract({
      address: ERC8004_IDENTITY_REGISTRY,
      abi: IDENTITY_REGISTRY_ABI,
      functionName: "getAgentWallet",
      args: [agentId],
    }),
    publicClient.readContract({
      address: ERC8004_IDENTITY_REGISTRY,
      abi: IDENTITY_REGISTRY_ABI,
      functionName: "tokenURI",
      args: [agentId],
    }),
  ]);
  return {
    owner: owner as `0x${string}`,
    agentWallet: agentWallet as `0x${string}`,
    tokenURI: tokenURI as string,
  };
}

export default async function InspectorDetailPage({ params }: PageParams) {
  const { agentId: agentIdStr } = await params;
  let agentId: bigint;
  try {
    agentId = BigInt(agentIdStr);
    if (agentId <= 0n) notFound();
  } catch {
    notFound();
  }

  // Load identity, score, and decision events in parallel.
  const [identity, scoreDetail, events] = await Promise.allSettled([
    loadAgentData(agentId),
    fetchAgentScore(agentId),
    fetchAgentDecisionEvents(agentId),
  ]);

  // If identity load fails, the agent probably doesn't exist.
  if (identity.status === "rejected") {
    notFound();
  }

  const id = identity.value;
  const score = scoreDetail.status === "fulfilled" ? scoreDetail.value : null;
  const decisionEvents: DecisionEvent[] =
    events.status === "fulfilled" ? events.value : [];

  const committedCount = decisionEvents.filter((e) => e.type === "committed").length;
  const revealedCount = decisionEvents.filter((e) => e.type === "revealed").length;
  const scoredCount = decisionEvents.filter((e) => e.type === "scored").length;

  return (
    <div>
      {/* Back link */}
      <Link
        href="/"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          color: "#6b7280",
          textDecoration: "none",
          fontSize: "13px",
          marginBottom: "24px",
        }}
      >
        ← Leaderboard
      </Link>

      {/* Agent header */}
      <div
        style={{
          background: "#111827",
          border: "1px solid #1f2937",
          borderRadius: "12px",
          padding: "24px 28px",
          marginBottom: "32px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: "24px", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: "200px" }}>
            <div
              style={{
                fontSize: "12px",
                color: "#6b7280",
                fontWeight: "600",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                marginBottom: "6px",
              }}
            >
              Agent Identity
            </div>
            <div
              style={{
                fontSize: "24px",
                fontWeight: "800",
                color: "#10b981",
                fontFamily: "monospace",
                marginBottom: "12px",
              }}
            >
              Agent #{agentIdStr}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ fontSize: "12px", color: "#6b7280" }}>
                <span style={{ color: "#4b5563", marginRight: "8px" }}>Owner</span>
                <a
                  href={explorerAddrUrl(id.owner)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "#60a5fa", fontFamily: "monospace", textDecoration: "none" }}
                >
                  {id.owner}
                </a>
              </div>
              <div style={{ fontSize: "12px", color: "#6b7280" }}>
                <span style={{ color: "#4b5563", marginRight: "8px" }}>agentWallet</span>
                {id.agentWallet === "0x0000000000000000000000000000000000000000" ? (
                  <span style={{ color: "#4b5563" }}>not set</span>
                ) : (
                  <a
                    href={explorerAddrUrl(id.agentWallet)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#6ee7b7", fontFamily: "monospace", textDecoration: "none" }}
                  >
                    {id.agentWallet}
                  </a>
                )}
              </div>
              {id.tokenURI && (
                <div style={{ fontSize: "12px", color: "#6b7280" }}>
                  <span style={{ color: "#4b5563", marginRight: "8px" }}>Registration URI</span>
                  <a
                    href={id.tokenURI.startsWith("ipfs://")
                      ? `https://ipfs.io/ipfs/${id.tokenURI.slice(7)}`
                      : id.tokenURI}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#60a5fa", textDecoration: "none", wordBreak: "break-all" }}
                  >
                    {id.tokenURI.length > 60 ? `${id.tokenURI.slice(0, 60)}…` : id.tokenURI}
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Score panel */}
          {score && (
            <div
              style={{
                background: "#0a0f1a",
                border: "1px solid #1f2937",
                borderRadius: "10px",
                padding: "18px 22px",
                minWidth: "200px",
              }}
            >
              <div
                style={{
                  fontSize: "11px",
                  color: "#6b7280",
                  fontWeight: "600",
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  marginBottom: "10px",
                }}
              >
                Reputation Score
              </div>
              <div style={{ marginBottom: "12px" }}>
                <ScoreBadge score={score.compositeScore} size="lg" />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {[
                  ["Feedback count", score.rawFeedbackCount.toString()],
                  ["Scored decisions", score.scoredDecisions.toString()],
                  ["Mean decision score", formatDecisionScore(score.meanDecisionScore)],
                ].map(([label, value]) => (
                  <div key={label} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
                    <span style={{ color: "#6b7280" }}>{label}</span>
                    <span style={{ color: "#e5e7eb", fontFamily: "monospace" }}>{value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Stats row */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "12px",
          marginBottom: "32px",
        }}
      >
        {[
          { label: "Commits", value: committedCount, color: "#38bdf8" },
          { label: "Reveals", value: revealedCount, color: "#a78bfa" },
          { label: "Scored", value: scoredCount, color: "#34d399" },
        ].map(({ label, value, color }) => (
          <div
            key={label}
            style={{
              background: "#111827",
              border: "1px solid #1f2937",
              borderRadius: "8px",
              padding: "16px 20px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "28px", fontWeight: "800", color, fontFamily: "monospace" }}>
              {value}
            </div>
            <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "4px" }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Contract addresses */}
      <div
        style={{
          background: "#111827",
          border: "1px solid #1f2937",
          borderRadius: "8px",
          padding: "16px 20px",
          marginBottom: "32px",
          display: "flex",
          flexWrap: "wrap",
          gap: "20px",
        }}
      >
        {[
          { label: "DecisionLog", addr: DECISION_LOG_ADDRESS },
          { label: "ReputationOracle", addr: REPUTATION_ORACLE_ADDRESS },
          { label: "IdentityRegistry (ERC-8004)", addr: ERC8004_IDENTITY_REGISTRY },
        ].map(({ label, addr }) => (
          <div key={label} style={{ fontSize: "11px" }}>
            <span style={{ color: "#6b7280", marginRight: "6px" }}>{label}</span>
            <a
              href={explorerAddrUrl(addr)}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#4b5563", fontFamily: "monospace", textDecoration: "none" }}
            >
              {shortenHex(addr)}
            </a>
          </div>
        ))}
      </div>

      {/* Decision events table */}
      <section>
        <h2 style={{ margin: "0 0 16px 0", fontSize: "16px", fontWeight: "700", color: "#f9fafb" }}>
          Decision Events
        </h2>

        {decisionEvents.length === 0 ? (
          <div
            style={{
              padding: "40px",
              textAlign: "center",
              color: "#4b5563",
              border: "1px dashed #1f2937",
              borderRadius: "8px",
              fontSize: "13px",
            }}
          >
            No decisions found for Agent #{agentIdStr}. Events appear as the agent commits actions.
          </div>
        ) : (
          <div
            style={{
              background: "#111827",
              border: "1px solid #1f2937",
              borderRadius: "8px",
              overflow: "hidden",
            }}
          >
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #1f2937" }}>
                  {["Type", "Decision ID", "Agent", "Detail", "Tx"].map((h) => (
                    <th
                      key={h}
                      style={{
                        padding: "10px 12px",
                        textAlign: "left",
                        fontSize: "11px",
                        fontWeight: "600",
                        color: "#6b7280",
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {decisionEvents.map((event, idx) => (
                  <DecisionEventRow key={`${event.txHash}-${idx}`} event={event} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Verification guide */}
      <div
        style={{
          marginTop: "40px",
          padding: "20px 24px",
          background: "#0d1117",
          border: "1px solid #1f2937",
          borderRadius: "8px",
        }}
      >
        <div
          style={{
            fontSize: "11px",
            fontWeight: "700",
            color: "#6b7280",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: "12px",
          }}
        >
          How to verify a decision on-chain
        </div>
        <ol style={{ margin: 0, paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px" }}>
          {[
            "Find the COMMIT tx on the explorer — the commitHash was stored before execution.",
            "Find the REVEAL tx — the contract verified keccak256(decision, salt) == commitHash and the EIP-712 signature recovered to the agent's registered agentWallet.",
            "Find the SCORED tx — an authorised resolver recorded the outcome score. Both records are now permanently joined on Mantle.",
          ].map((step, i) => (
            <li key={i} style={{ fontSize: "12px", color: "#9ca3af" }}>
              {step}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
