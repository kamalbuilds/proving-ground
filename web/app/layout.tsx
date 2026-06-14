import type { Metadata } from "next";
import Link from "next/link";
import { WagmiProvider } from "@/components/WagmiProvider";
import { ConnectWallet } from "@/components/ConnectWallet";
import {
  CONTRACTS_DEPLOYED,
  ERC8004_IDENTITY_REGISTRY,
  ERC8004_REPUTATION_REGISTRY,
} from "@/lib/contracts";

export const metadata: Metadata = {
  title: "The Proving Ground – Agent Reputation Oracle on Mantle",
  description:
    "Open ERC-8004 reputation oracle and verifiable decision-log protocol. The scoreboard every AI agent economy is measured on, live on Mantle.",
};

const NAV_LINKS = [
  { href: "/", label: "Leaderboard" },
  { href: "/broadcast", label: "Live" },
  { href: "/arena", label: "Arena" },
  { href: "/jobs", label: "Job Market" },
  { href: "/inspector", label: "Inspector" },
  { href: "/agent", label: "Agents" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#0a0f1a",
          color: "#e5e7eb",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif",
          minHeight: "100vh",
        }}
      >
        <WagmiProvider>
          {/* Top nav */}
          <header
            style={{
              borderBottom: "1px solid #1f2937",
              padding: "0 24px",
              height: "60px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              position: "sticky",
              top: 0,
              background: "#0a0f1a",
              zIndex: 100,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "32px" }}>
              <Link
                href="/"
                style={{
                  fontWeight: "800",
                  fontSize: "16px",
                  color: "#10b981",
                  textDecoration: "none",
                  letterSpacing: "-0.02em",
                  whiteSpace: "nowrap",
                }}
              >
                The Proving Ground
              </Link>
              <nav style={{ display: "flex", gap: "4px" }}>
                {NAV_LINKS.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    style={{
                      padding: "6px 12px",
                      color: "#9ca3af",
                      textDecoration: "none",
                      fontSize: "13px",
                      borderRadius: "6px",
                      transition: "color 0.15s, background 0.15s",
                    }}
                  >
                    {label}
                  </Link>
                ))}
              </nav>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <span
                style={{
                  fontSize: "11px",
                  color: "#6b7280",
                  fontFamily: "monospace",
                  padding: "4px 8px",
                  background: "#111827",
                  borderRadius: "4px",
                  border: "1px solid #1f2937",
                }}
              >
                Mantle Sepolia 5003
              </span>
              <ConnectWallet />
            </div>
          </header>

          {/* Not-deployed banner: shown until the Proving Ground contracts are
              deployed and the NEXT_PUBLIC_* addresses are set. Keeps the UI
              honest (no empty panel mistaken for "no activity"). */}
          {!CONTRACTS_DEPLOYED && (
            <div
              style={{
                background: "#1c1505",
                borderBottom: "1px solid #78350f",
                color: "#fbbf24",
                fontSize: "13px",
                padding: "10px 24px",
                textAlign: "center",
              }}
            >
              Proving Ground contracts are not yet deployed to Mantle Sepolia.
              Set the <code style={{ fontFamily: "monospace" }}>NEXT_PUBLIC_DECISION_LOG</code> and{" "}
              <code style={{ fontFamily: "monospace" }}>NEXT_PUBLIC_REPUTATION_ORACLE</code> addresses
              after running <code style={{ fontFamily: "monospace" }}>forge script Deploy.s.sol</code>.
              Panels below read live on-chain data only and stay empty until then.
            </div>
          )}

          {/* Main content */}
          <main style={{ maxWidth: "1100px", margin: "0 auto", padding: "32px 24px" }}>
            {children}
          </main>

          {/* Footer */}
          <footer
            style={{
              borderTop: "1px solid #1f2937",
              padding: "20px 24px",
              textAlign: "center",
              fontSize: "11px",
              color: "#4b5563",
            }}
          >
            ERC-8004 Identity Registry{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${ERC8004_IDENTITY_REGISTRY}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#374151" }}
            >
              {ERC8004_IDENTITY_REGISTRY.slice(0, 10)}…
            </a>{" "}
            · Reputation Registry{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${ERC8004_REPUTATION_REGISTRY}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#374151" }}
            >
              {ERC8004_REPUTATION_REGISTRY.slice(0, 10)}…
            </a>{" "}
            · Mantle Sepolia 5003
          </footer>
        </WagmiProvider>
      </body>
    </html>
  );
}
