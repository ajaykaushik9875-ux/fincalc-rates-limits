import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const keysDir = path.join(rootDir, '.keys');

const { publicKey, privateKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1', // NIST P-256
  publicKeyEncoding: {
    type: 'spki',
    format: 'pem',
  },
  privateKeyEncoding: {
    type: 'pkcs8',
    format: 'pem',
  },
});

fs.mkdirSync(keysDir, { recursive: true });
const privPath = path.join(keysDir, 'rates-signing-private.pem');
const pubPath = path.join(keysDir, 'rates-signing-public.pem');
fs.writeFileSync(privPath, privateKey, { mode: 0o600 });
fs.writeFileSync(pubPath, publicKey, { mode: 0o644 });

const singleLinePublicBase64 = publicKey
  .replace(/-----BEGIN PUBLIC KEY-----/g, '')
  .replace(/-----END PUBLIC KEY-----/g, '')
  .replace(/\s+/g, '');

console.log('✅ Generated ECDSA P-256 signing keypair locally in .keys/ (git-ignored):');
console.log(`   Private key (KEEP SECRET): ${privPath}`);
console.log(`   Public key (safe to embed): ${pubPath}\n`);
console.log('1) Copy the ENTIRE contents of rates-signing-private.pem into your GitHub repository secret:');
console.log('   Repository -> Settings -> Secrets and variables -> Actions -> New repository secret');
console.log('   Name: RATES_SIGNING_PRIVATE_KEY\n');
console.log('2) Put the single-line public key into Financial Calculator Plus .env build variable:');
console.log(`   VITE_RATES_LIMITS_PUBLIC_KEY="${singleLinePublicBase64}"\n`);
console.log('⚠️  NEVER commit rates-signing-private.pem to any Git repository!');
