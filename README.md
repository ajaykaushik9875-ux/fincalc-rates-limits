# Financial Calculator Plus — Public Rates & Limits Data Repository

Zero-cost, signed static data repository for the **Rates & Limits** module inside **Financial Calculator Plus**.

- **100% Free Architecture**: Uses only standard free GitHub-hosted Actions (`ubuntu-latest`) + public GitHub static file hosting (`raw.githubusercontent.com` or GitHub Pages). Requires **no** paid APIs, AI keys, cloud servers, Firebase paid plans, or billing cards.
- **Public Reference Data Only**: Contains only publicly verifiable Indian regulatory rates, thresholds, limits, and customer compensation rules. Never store app source code, signing private keys, Android keystores, Play Billing credentials, or user data here.
- **Cryptographic Safety**: Published envelopes (`data/rates-limits.sig.json`) are signed with ECDSA P-256 (`SHA-256`, IEEE P1363) so the Android/Web app rejects tampered, downgraded, malformed, or incomplete payloads and always falls back safely to the last valid dataset.
- **Human Review Queue**: Only simple, unambiguous numeric updates verified by official pattern rules auto-publish. Complex legislative, tax, or conflicting regulatory changes go into `data/review-queue.json` for human sign-off.

See **[SETUP_GUIDE.md](./SETUP_GUIDE.md)** for simple step-by-step setup instructions for non-technical owners.
