/**
 * Agent registration and score query page.
 * Lets users register a new ERC-8004 agent on Mantle Sepolia and
 * query any agent's composite reputation score.
 */
import { RegisterAgentForm } from "@/components/RegisterAgentForm";
import { ScoreQueryForm } from "@/components/ScoreQueryForm";

export default function AgentPage() {
  return (
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
      <div style={{ marginBottom: "48px" }}>
        <h1
          style={{
            margin: "0 0 10px 0",
            fontSize: "32px",
            fontWeight: 600,
            letterSpacing: "-0.03em",
            color: "#f0f0f0",
          }}
        >
          Agent Identity
        </h1>
        <p style={{ margin: 0, color: "#9ca3af", fontSize: "14px", maxWidth: "600px", lineHeight: 1.6 }}>
          Register a new agent on the ERC-8004 Identity Registry on Mantle Sepolia, or query any
          agent&apos;s reputation score from the oracle.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px" }}>
        <RegisterAgentForm />
        <ScoreQueryForm />
      </div>
    </div>
  );
}
