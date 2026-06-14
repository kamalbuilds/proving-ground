import type { Metadata } from "next";
import Link from "next/link";
import { WagmiProvider } from "@/components/WagmiProvider";
import { ConnectWallet } from "@/components/ConnectWallet";
import {
  CONTRACTS_DEPLOYED,
  ERC8004_IDENTITY_REGISTRY,
  ERC8004_REPUTATION_REGISTRY,
} from "@/lib/contracts";
import "./globals.css";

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
      <body>
        <WagmiProvider>
          {/* Top nav */}
          <header
            style={{
              borderBottom: "1px solid #1a2235",
              padding: "0 24px",
              height: "56px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              position: "sticky",
              top: 0,
              background: "rgba(10, 10, 20, 0.92)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              zIndex: 100,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "32px" }}>
              <Link
                href="/"
                style={{
                  fontWeight: 600,
                  fontSize: "13px",
                  color: "#f59e0b",
                  textDecoration: "none",
                  letterSpacing: "0.12em",
                  textTransform: "uppercase",
                  fontVariant: "small-caps",
                  whiteSpace: "nowrap",
                  fontFamily: "'Space Grotesk', -apple-system, sans-serif",
                }}
              >
                The Proving Ground
              </Link>
              <nav style={{ display: "flex", gap: "2px" }}>
                {NAV_LINKS.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    style={{
                      padding: "6px 12px",
                      color: "#6b7280",
                      textDecoration: "none",
                      fontSize: "13px",
                      borderRadius: "6px",
                      transition: "color 0.15s, background 0.15s",
                      fontFamily: "'Space Grotesk', -apple-system, sans-serif",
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
                  color: "#4b5563",
                  fontFamily: "'Space Mono', monospace",
                  padding: "3px 8px",
                  background: "#0f1117",
                  borderRadius: "4px",
                  border: "1px solid #1a2235",
                }}
              >
                Mantle Sepolia
              </span>
              <ConnectWallet />
            </div>
          </header>

          {/* Not-deployed banner */}
          {!CONTRACTS_DEPLOYED && (
            <div
              style={{
                background: "#1a1200",
                borderBottom: "1px solid #78350f",
                color: "#f59e0b",
                fontSize: "13px",
                padding: "10px 24px",
                textAlign: "center",
                fontFamily: "'Space Grotesk', -apple-system, sans-serif",
              }}
            >
              Proving Ground contracts are not yet deployed to Mantle Sepolia.
              Set the <code>NEXT_PUBLIC_DECISION_LOG</code> and{" "}
              <code>NEXT_PUBLIC_REPUTATION_ORACLE</code> addresses
              after running <code>forge script Deploy.s.sol</code>.
              Panels below read live on-chain data only and stay empty until then.
            </div>
          )}

          {/* Main content */}
          <main style={{ maxWidth: "1200px", margin: "0 auto", padding: "48px 24px" }}>
            {children}
          </main>

          {/* Footer */}
          <footer
            style={{
              borderTop: "1px solid #1a2235",
              padding: "20px 24px",
              textAlign: "center",
              fontSize: "11px",
              color: "#4b5563",
              fontFamily: "'Space Mono', monospace",
            }}
          >
            ERC-8004 Identity Registry{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${ERC8004_IDENTITY_REGISTRY}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#374151", textDecoration: "none" }}
            >
              {ERC8004_IDENTITY_REGISTRY.slice(0, 10)}...
            </a>{" "}
            · Reputation Registry{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${ERC8004_REPUTATION_REGISTRY}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#374151", textDecoration: "none" }}
            >
              {ERC8004_REPUTATION_REGISTRY.slice(0, 10)}...
            </a>{" "}
            · Mantle Sepolia 5003
          </footer>
        </WagmiProvider>
      </body>
    </html>
  );
}
