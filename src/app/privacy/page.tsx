import type { Metadata } from 'next';
import Link from 'next/link';
import { AppChrome } from '@/components/chrome/AppChrome';

export const metadata: Metadata = { title: 'Privacy Policy — Gorilla MM' };

type Block = ['h1' | 'h2' | 'p', string] | ['pstrong', [string, string]] | ['ul', Array<[string, string]>];

const BLOCKS: Block[] = [
  [
    "h1",
    "Privacy Policy"
  ],
  [
    "pstrong",
    [
      "Effective Date:",
      "January 2025"
    ]
  ],
  [
    "h2",
    "1. Introduction"
  ],
  [
    "p",
    "Gorilla MM (\"we,\" \"us,\" \"our,\" or \"Platform\") is committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our platform."
  ],
  [
    "h2",
    "2. Information We Collect"
  ],
  [
    "p",
    "We collect information you provide directly:"
  ],
  [
    "ul",
    [
      [
        "Account Information:",
        "Username, email, avatar, wallet addresses"
      ],
      [
        "Deal Information:",
        "Transaction amounts, counterparty identifiers, descriptions, and metadata"
      ],
      [
        "Communication Data:",
        "Messages sent through the Platform, encrypted with your public keys"
      ],
      [
        "Login Activity:",
        "Timestamps, IP addresses, device information"
      ]
    ]
  ],
  [
    "p",
    "We also collect information automatically:"
  ],
  [
    "ul",
    [
      [
        "",
        "Browser and device type"
      ],
      [
        "",
        "IP address and approximate location"
      ],
      [
        "",
        "Usage patterns and interaction logs"
      ],
      [
        "",
        "Cryptocurrency transaction hashes (for verification purposes)"
      ]
    ]
  ],
  [
    "h2",
    "3. How We Use Your Information"
  ],
  [
    "p",
    "We use collected information to:"
  ],
  [
    "ul",
    [
      [
        "",
        "Provide and operate the Platform"
      ],
      [
        "",
        "Process and settle deals through smart contracts"
      ],
      [
        "",
        "Verify on-chain transactions"
      ],
      [
        "",
        "Maintain security and prevent fraud"
      ],
      [
        "",
        "Comply with legal obligations"
      ],
      [
        "",
        "Communicate with you about your account and deals"
      ],
      [
        "",
        "Improve the Platform based on usage patterns"
      ]
    ]
  ],
  [
    "h2",
    "4. End-to-End Encryption"
  ],
  [
    "p",
    "All direct messages between parties are encrypted with RSA-OAEP-2048 + AES-GCM-256. Gorilla MM cannot decrypt message content. Only the parties involved in a conversation can read messages."
  ],
  [
    "h2",
    "5. Cryptocurrency and On-Chain Data"
  ],
  [
    "p",
    "Deal information including amounts, parties, and status is permanently recorded on the blockchain. This data is public and immutable. Gorilla MM does not control or manage this data once it is committed on-chain."
  ],
  [
    "h2",
    "6. Data Sharing"
  ],
  [
    "p",
    "We do not sell your personal data. We may share information:"
  ],
  [
    "ul",
    [
      [
        "",
        "With your counterparty in a deal (only information relevant to that deal)"
      ],
      [
        "",
        "With law enforcement when legally required"
      ],
      [
        "",
        "With service providers who assist in Platform operations (under confidentiality agreements)"
      ],
      [
        "",
        "In aggregated, anonymized form for analytics and research"
      ]
    ]
  ],
  [
    "h2",
    "7. Data Retention"
  ],
  [
    "p",
    "We retain account and transaction data as long as your account is active, and for a minimum of 7 years thereafter for legal and regulatory compliance. Encrypted messages are retained per your chat history settings. On-chain records cannot be deleted."
  ],
  [
    "h2",
    "8. Your Rights"
  ],
  [
    "p",
    "You have the right to:"
  ],
  [
    "ul",
    [
      [
        "",
        "Access your personal data"
      ],
      [
        "",
        "Correct inaccurate information"
      ],
      [
        "",
        "Request deletion of your account (subject to legal hold periods)"
      ],
      [
        "",
        "Opt out of non-essential communications"
      ]
    ]
  ],
  [
    "h2",
    "9. Security"
  ],
  [
    "p",
    "We employ industry-standard security measures including encryption, secure authentication, and regular security audits. However, no method is 100% secure. You are responsible for protecting your private keys and account credentials."
  ],
  [
    "h2",
    "10. Third-Party Links"
  ],
  [
    "p",
    "Gorilla MM may link to external services (blockchain explorers, wallet providers, exchanges). We are not responsible for their privacy practices. Review their policies before sharing information."
  ],
  [
    "h2",
    "11. Changes to This Policy"
  ],
  [
    "p",
    "We may update this Privacy Policy. Significant changes will be announced via the Platform. Your continued use constitutes acceptance of updates."
  ],
  [
    "h2",
    "12. Contact Us"
  ],
  [
    "p",
    "For privacy inquiries, contact us at: privacy@gorillammm.io"
  ]
];

export default function PrivacyPage() {
  return (
    <AppChrome active="privacy">
      <div className="legal-page" style={{ maxWidth: 800, margin: '0 auto', padding: '40px 20px' }}>
        <Link href="/dashboard" style={{ textAlign: 'center', display: 'block' }}>Home</Link>
        {BLOCKS.map((block, i) => {
          if (block[0] === 'h1') return <h1 key={i} style={{ fontSize: 28, margin: '40px 0 20px' }}>{block[1]}</h1>;
          if (block[0] === 'h2') return <h2 key={i} style={{ fontSize: 18, fontWeight: 600, margin: '30px 0 12px', color: 'var(--ink)' }}>{block[1]}</h2>;
          if (block[0] === 'ul') return (
            <ul key={i} style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--ink-2)', margin: '0 0 14px 20px' }}>
              {(block[1] as Array<[string, string]>).map(([strong, rest], j) => (
                <li key={j} style={{ margin: '8px 0' }}>
                  {strong ? <><strong>{strong}</strong>{rest ? ' ' + rest : ''}</> : rest}
                </li>
              ))}
            </ul>
          );
          if (block[0] === 'pstrong') {
            const [strong, rest] = block[1] as [string, string];
            return <p key={i} style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--ink-2)', margin: '0 0 14px' }}><strong>{strong}</strong>{rest ? ' ' + rest : ''}</p>;
          }
          return <p key={i} style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--ink-2)', margin: '0 0 14px' }}>{block[1] as string}</p>;
        })}
      </div>
    </AppChrome>
  );
}
