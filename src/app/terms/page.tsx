import type { Metadata } from 'next';
import Link from 'next/link';
import { AppChrome } from '@/components/chrome/AppChrome';

export const metadata: Metadata = { title: 'Terms of Service — Gorilla MM' };

type Block = ['h1' | 'h2' | 'p', string] | ['pstrong', [string, string]] | ['ul', Array<[string, string]>];

const BLOCKS: Block[] = [
  [
    "h1",
    "Terms of Service"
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
    "1. Acceptance of Terms"
  ],
  [
    "p",
    "By accessing and using Gorilla MM, you agree to be bound by these Terms of Service. If you do not agree, do not use the Platform."
  ],
  [
    "h2",
    "2. Platform Description"
  ],
  [
    "p",
    "Gorilla MM is a peer-to-peer escrow and notarization platform. It facilitates agreement signing, payment verification, and dispute resolution between parties on a trust-minimized basis. The Platform uses smart contracts and blockchain recording to provide cryptographic proof of transactions."
  ],
  [
    "h2",
    "3. Eligibility"
  ],
  [
    "p",
    "You must be at least 18 years old and comply with all applicable laws in your jurisdiction. You are responsible for determining whether you may legally use the Platform in your location."
  ],
  [
    "h2",
    "4. User Responsibilities"
  ],
  [
    "p",
    "You agree to:"
  ],
  [
    "ul",
    [
      [
        "",
        "Provide accurate, truthful information"
      ],
      [
        "",
        "Maintain the confidentiality of your private keys and credentials"
      ],
      [
        "",
        "Comply with all applicable laws and regulations"
      ],
      [
        "",
        "Not engage in fraud, money laundering, or illegal activity"
      ],
      [
        "",
        "Not harass, threaten, or defame other users"
      ],
      [
        "",
        "Not interfere with Platform operations or security"
      ],
      [
        "",
        "Not use the Platform to facilitate illegal transactions"
      ]
    ]
  ],
  [
    "h2",
    "5. No Warranty"
  ],
  [
    "p",
    "Gorilla MM is provided \"as is\" without warranties. We do not guarantee the Platform will be uninterrupted, error-free, or secure. Smart contract bugs, blockchain failures, or network issues may result in loss of funds. You assume full risk."
  ],
  [
    "h2",
    "6. Platform Fees"
  ],
  [
    "p",
    "Gorilla MM charges a 2% fee on deal settlement. Fees are deducted from the seller's payment. Users are responsible for cryptocurrency network fees (gas, miner fees) incurred during transactions."
  ],
  [
    "h2",
    "7. Limitation of Liability"
  ],
  [
    "p",
    "To the fullest extent permitted by law, Gorilla MM and its operators are not liable for:"
  ],
  [
    "ul",
    [
      [
        "",
        "Loss of cryptocurrency or funds"
      ],
      [
        "",
        "Smart contract failures or bugs"
      ],
      [
        "",
        "Blockchain network failures"
      ],
      [
        "",
        "Third-party service provider failures"
      ],
      [
        "",
        "User error in handling private keys"
      ],
      [
        "",
        "Unauthorized access due to compromised credentials"
      ]
    ]
  ],
  [
    "h2",
    "8. Dispute Resolution"
  ],
  [
    "p",
    "Disputes are resolved through anchors — trusted community members who review evidence and vote on outcomes. Anchor decisions are binding. If both parties are unsatisfied, disputes may escalate to formal arbitration (costs borne by the parties)."
  ],
  [
    "h2",
    "9. Account Termination"
  ],
  [
    "p",
    "We may suspend or terminate your account for:"
  ],
  [
    "ul",
    [
      [
        "",
        "Violation of these Terms"
      ],
      [
        "",
        "Suspected fraud or illegal activity"
      ],
      [
        "",
        "Security compromise"
      ],
      [
        "",
        "Legal requirements"
      ]
    ]
  ],
  [
    "p",
    "Termination does not relieve you of obligations for deals already initiated."
  ],
  [
    "h2",
    "10. Cryptocurrency Transactions"
  ],
  [
    "p",
    "Cryptocurrency transactions are irreversible. Once a transaction is confirmed on-chain, it cannot be undone. Gorilla MM has no ability to reverse blockchain transactions. Users accept this risk fully."
  ],
  [
    "h2",
    "11. Intellectual Property"
  ],
  [
    "p",
    "Gorilla MM and all content therein (logos, code, designs, documentation) are the property of Gorilla MM. You may not copy, modify, or distribute without permission."
  ],
  [
    "h2",
    "12. Governing Law"
  ],
  [
    "p",
    "These Terms are governed by applicable international law. Any legal action arising from these Terms shall be subject to binding arbitration."
  ],
  [
    "h2",
    "13. Severability"
  ],
  [
    "p",
    "If any provision of these Terms is found unenforceable, the remaining provisions remain in effect."
  ],
  [
    "h2",
    "14. Changes to Terms"
  ],
  [
    "p",
    "We may update these Terms. Continued use of the Platform after updates constitutes acceptance of the new Terms."
  ],
  [
    "h2",
    "15. Contact"
  ],
  [
    "p",
    "For questions about these Terms, contact: legal@gorillammm.io"
  ]
];

export default function TermsPage() {
  return (
    <AppChrome active="terms">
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
