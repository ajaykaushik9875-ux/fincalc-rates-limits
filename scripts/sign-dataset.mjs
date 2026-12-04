import { sign as cryptoSign } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalizeRatesPayload } from './canonicalize.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function normalizePrivateKeyPem(rawKey) {
  const trimmed = String(rawKey || '').trim().replace(/\\n/g, '\n');
  if (!trimmed) return '';
  if (trimmed.includes('BEGIN PRIVATE KEY') || trimmed.includes('BEGIN EC PRIVATE KEY')) {
    return trimmed;
  }
  return `-----BEGIN PRIVATE KEY-----\n${trimmed}\n-----END PRIVATE KEY-----`;
}

export function signDatasetObject(dataset, privateKeyPem, keyId = 'fincalc-rates-p256-v1') {
  const canonical = canonicalizeRatesPayload(dataset);
  const sigBytes = cryptoSign('sha256', Buffer.from(canonical, 'utf8'), {
    key: normalizePrivateKeyPem(privateKeyPem),
    dsaEncoding: 'ieee-p1363', // Exact 64-byte format expected by SubtleCrypto ECDSA verify
  });

  return {
    schemaVersion: 1,
    algorithm: 'ECDSA-P256-SHA256',
    keyId,
    signedAt: new Date().toISOString(),
    payload: dataset,
    signatureBase64: sigBytes.toString('base64'),
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const requireKey = process.argv.includes('--require-key');
  const datasetPath = path.join(rootDir, 'data/rates-limits.v1.json');
  const outPath = path.join(rootDir, 'data/rates-limits.sig.json');
  const localPrivKeyPath = path.join(rootDir, '.keys/rates-signing-private.pem');

  const rawPrivKey =
    process.env.RATES_SIGNING_PRIVATE_KEY ||
    (fs.existsSync(localPrivKeyPath) ? fs.readFileSync(localPrivKeyPath, 'utf8') : '');

  if (!rawPrivKey.trim()) {
    const msg =
      'ℹ️ RATES_SIGNING_PRIVATE_KEY is not configured; skipping signature generation (run npm run keygen or configure GitHub Secret first).';
    if (requireKey) {
      console.error(`❌ ${msg}`);
      process.exit(1);
    }
    console.log(msg);
    process.exit(0);
  }

  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const envelope = signDatasetObject(dataset, rawPrivKey);
  fs.writeFileSync(outPath, `${JSON.stringify(envelope, null, 2)}\n`);
  console.log(`🔐 Signed dataset v${dataset.datasetVersion} -> data/rates-limits.sig.json`);
}
