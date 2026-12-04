# Step-by-Step Setup Guide (Free Automatic Rates & Limits Updates)

Follow these simple steps whenever you are ready to turn on free automatic updates. Until you complete these steps, **Financial Calculator Plus** works 100% offline using its built-in verified dataset and honestly displays automatic updates as **Not deployed**.

---

## What You Need (All Free — No Credit Card Needed)
- A free **GitHub** account (public repository — free unlimited standard GitHub Actions minutes and free raw HTTPS hosting).
- Node.js 20+ on your computer (only needed once to generate your signing keys).

---

## Step 1: Create a Separate Public GitHub Repository
1. Log in to GitHub and click **+ → New repository**.
2. Name it something clear, such as `fincalc-rates-limits-data`.
3. Select **Public** (free unlimited Actions + public HTTPS endpoint).
4. **Important Security Rule**: Upload **ONLY** the contents of the `rates-limits-updater/` folder to this repository. Never upload app source code, Android keystores, Play Billing secrets, or private keys.

---

## Step 2: Generate Your Free ECDSA P-256 Signing Keys (Once)
On your computer, open a terminal inside your uploaded `rates-limits-updater` folder and run:

```bash
npm run keygen
```

This creates two files inside `.keys/` (which is automatically excluded from Git by `.gitignore`):
1. `.keys/rates-signing-private.pem` — **SECRET!** Never share or commit this file.
2. `.keys/rates-signing-public.pem` — Safe to embed inside your app build.

The script will also print a single-line **Public Key** value to copy for Step 4.

---

## Step 3: Add the Private Signing Key to GitHub Actions Secrets
1. Open your new public GitHub repository in a browser.
2. Go to **Settings → Secrets and variables → Actions**.
3. Click **New repository secret**.
4. Name: `RATES_SIGNING_PRIVATE_KEY`
5. Secret value: Paste the **entire contents** of `.keys/rates-signing-private.pem` (including `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----`).
6. Click **Add secret**.

---

## Step 4: Test the GitHub Actions Workflow & Copy Your Public HTTPS URL
1. In your GitHub repository, click the **Actions** tab.
2. Enable workflows if prompted, select **Update Financial Rates & Limits Data**, and click **Run workflow**.
3. Once it finishes green, your signed JSON file is live at:
   ```
   https://raw.githubusercontent.com/<YOUR-GITHUB-USERNAME>/<YOUR-REPO-NAME>/main/data/rates-limits.sig.json
   ```
4. Open that URL in your browser to confirm it shows valid JSON with `"algorithm": "ECDSA-P256-SHA256"`.

---

## Step 5: Connect Financial Calculator Plus to Your Endpoint
When building **Financial Calculator Plus**, set these two build-time environment variables (for example in `.env.local` or your APK/AAB GitHub Actions secrets):

```env
VITE_RATES_LIMITS_UPDATE_URL="https://raw.githubusercontent.com/<YOUR-GITHUB-USERNAME>/<YOUR-REPO-NAME>/main/data/rates-limits.sig.json"
VITE_RATES_LIMITS_PUBLIC_KEY="<SINGLE-LINE-PUBLIC-KEY-FROM-STEP-2>"
```

Rebuild the web assets / APK (`npm run build` / Capacitor sync). Your app will now automatically check for signed updates at most once every 24 hours and allow manual refresh inside **Rates & Limits**.

---

## Managing Complex Changes & Rollbacks

### Approving Items in the Review Queue (`data/review-queue.json`)
If an official website changes rules in a complex way (for example, new Income Tax slabs or NPCI exemptions), the script pauses auto-publish and adds an entry to `data/review-queue.json`.
1. Verify the change directly on the official `.gov.in` / `.org.in` PDF circular.
2. Edit that item in `data/review-queue.json`: change `"decision": "pending"` to `"decision": "approved"` and add `"approvedPatch": { "valueEn": "...", "valueHi": "...", "effectiveDate": "YYYY-MM-DD", "summaryEn": "...", "summaryHi": "..." }`.
3. Run `npm run diff-publish && npm run validate && npm run sign` (or trigger the GitHub Action).

### Rolling Back an Update
If an update ever needs to be reverted:
```bash
npm run rollback
npm run sign
```
This restores the previous snapshot from `data/history/`, increments the dataset version so phones accept the rollback cleanly, updates `CHANGELOG.md`, and re-signs `data/rates-limits.sig.json`. Users can also tap **Undo Update** inside the app to revert locally immediately.
