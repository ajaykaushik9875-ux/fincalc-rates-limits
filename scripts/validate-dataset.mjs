import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_CATEGORIES = [
  'govt_savings_rates',
  'rbi_policy_rates',
  'income_tax_tds',
  'banking_transaction_limits',
  'pension_retirement',
  'govt_scheme_benefits',
  'investment_insurance',
  'customer_rights_compensation',
];

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function isNonEmptyStringArray(val) {
  return Array.isArray(val) && val.length > 0 && val.every((x) => isNonEmptyString(x));
}

function isValidHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidIsoDate(raw, nowMs = Date.now()) {
  if (!isNonEmptyString(raw) || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return false;
  }
  const [y, m, d] = raw.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return false;
  }
  return dt.getTime() <= nowMs + 3 * 24 * 60 * 60 * 1000;
}

export function validateDataset(dataset, nowMs = Date.now()) {
  if (!dataset || typeof dataset !== 'object') {
    return { valid: false, reason: 'Dataset must be a JSON object.' };
  }
  if (dataset.schemaVersion !== 1) {
    return { valid: false, reason: 'Unsupported schemaVersion (expected 1).' };
  }
  if (!isNonEmptyString(dataset.datasetVersion) || !/^\d+\.\d+\.\d+$/.test(dataset.datasetVersion)) {
    return { valid: false, reason: 'datasetVersion must be valid semver (x.y.z).' };
  }
  if (!isValidIsoDate(dataset.publishedAt, nowMs)) {
    return { valid: false, reason: 'Invalid or future publishedAt date.' };
  }
  if (!isValidIsoDate(dataset.lastVerifiedDate, nowMs)) {
    return { valid: false, reason: 'Invalid or future lastVerifiedDate.' };
  }
  if (!isNonEmptyString(dataset.effectiveQuarterEn) || !isNonEmptyString(dataset.effectiveQuarterHi)) {
    return { valid: false, reason: 'Missing bilingual effectiveQuarter labels.' };
  }
  if (!Array.isArray(dataset.categories) || dataset.categories.length !== REQUIRED_CATEGORIES.length) {
    return { valid: false, reason: 'Dataset must contain all 8 categories.' };
  }

  const seenCats = new Set();
  for (const cat of dataset.categories) {
    if (
      !cat ||
      !REQUIRED_CATEGORIES.includes(cat.id) ||
      !isNonEmptyString(cat.titleEn) ||
      !isNonEmptyString(cat.titleHi) ||
      !isNonEmptyString(cat.subtitleEn) ||
      !isNonEmptyString(cat.subtitleHi)
    ) {
      return { valid: false, reason: `Invalid category metadata: ${cat?.id || 'unknown'}` };
    }
    seenCats.add(cat.id);
  }
  for (const required of REQUIRED_CATEGORIES) {
    if (!seenCats.has(required)) {
      return { valid: false, reason: `Missing required category: ${required}` };
    }
  }

  if (!Array.isArray(dataset.records) || dataset.records.length < 40) {
    return { valid: false, reason: 'Completeness check failed (expected at least 40 records).' };
  }

  const seenIds = new Set();
  const counts = new Map();
  for (const rec of dataset.records) {
    if (
      !rec ||
      !isNonEmptyString(rec.id) ||
      !REQUIRED_CATEGORIES.includes(rec.categoryId) ||
      !isNonEmptyString(rec.sectionId) ||
      !isNonEmptyString(rec.sectionTitleEn) ||
      !isNonEmptyString(rec.sectionTitleHi) ||
      !isNonEmptyString(rec.iconName) ||
      !isNonEmptyString(rec.titleEn) ||
      !isNonEmptyString(rec.titleHi) ||
      !isNonEmptyString(rec.valueEn) ||
      !isNonEmptyString(rec.valueHi) ||
      !isNonEmptyString(rec.unitEn) ||
      !isNonEmptyString(rec.unitHi) ||
      !isNonEmptyString(rec.summaryEn) ||
      !isNonEmptyString(rec.summaryHi) ||
      !isNonEmptyStringArray(rec.conditionsEn) ||
      !isNonEmptyStringArray(rec.conditionsHi) ||
      !Array.isArray(rec.exceptionsEn) ||
      !Array.isArray(rec.exceptionsHi) ||
      !isValidIsoDate(rec.effectiveDate, nowMs) ||
      !isNonEmptyString(rec.periodLabelEn) ||
      !isNonEmptyString(rec.periodLabelHi) ||
      !['active', 'expired', 'superseded'].includes(rec.status) ||
      !isNonEmptyString(rec.sourceLabelEn) ||
      !isNonEmptyString(rec.sourceLabelHi) ||
      !isValidHttpsUrl(rec.sourceUrl) ||
      !isValidIsoDate(rec.lastVerifiedDate, nowMs) ||
      !Array.isArray(rec.keywords)
    ) {
      return { valid: false, reason: `Invalid record fields in ${rec?.id || 'unknown'}.` };
    }

    if (rec.table !== undefined) {
      if (
        !rec.table ||
        !isNonEmptyStringArray(rec.table.headersEn) ||
        !isNonEmptyStringArray(rec.table.headersHi) ||
        !Array.isArray(rec.table.rowsEn) ||
        !Array.isArray(rec.table.rowsHi) ||
        rec.table.rowsEn.length === 0
      ) {
        return { valid: false, reason: `Invalid table data in ${rec.id}.` };
      }
    }

    if (seenIds.has(rec.id)) {
      return { valid: false, reason: `Duplicate record ID: ${rec.id}` };
    }
    seenIds.add(rec.id);
    counts.set(rec.categoryId, (counts.get(rec.categoryId) || 0) + 1);
  }

  for (const required of REQUIRED_CATEGORIES) {
    if ((counts.get(required) || 0) < 3) {
      return { valid: false, reason: `Category ${required} has fewer than 3 records.` };
    }
  }

  return { valid: true, recordCount: dataset.records.length, categoryCounts: Object.fromEntries(counts) };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const targetPath = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(__dirname, '../data/rates-limits.v1.json');

  const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
  const result = validateDataset(raw);
  if (!result.valid) {
    console.error(`❌ Validation failed: ${result.reason}`);
    process.exit(1);
  }
  console.log(
    `✅ Dataset valid (v${raw.datasetVersion}, ${result.recordCount} records across 8 categories).`
  );
}
