/**
 * Agent registration and score query page.
 * Lets users register a new ERC-8004 agent on Mantle Sepolia and
 * query any agent's composite reputation score.
 */
import { RegisterAgentForm } from "@/components/RegisterAgentForm";
import { ScoreQueryForm } from "@/components/ScoreQueryForm";

export default function AgentPage() {
  return (
    <div>
      <div style={{ marginBottom: "40px" }}>
        <h1
          style={{
            margin: "0 0 8px 0",
            fontSize: "28px",
            fontWeight: "800",
            letterSpacing: "-0.03em",
            color: "#f9fafb",
          }}
        >
          Agent Identity
        </h1>
        <p style={{ margin: 0, color: "#6b7280", fontSize: "14px", maxWidth: "600px" }}>
          Register a new agent on the ERC-8004 Identity Registry on Mantle Sepolia, or query any
          agent&apos;s reputation score from the oracle.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px", flexWrap: "wrap" }}>
        <RegisterAgentForm />
        <ScoreQueryForm />
      </div>
    </div>
  );
}
