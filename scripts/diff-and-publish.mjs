import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDataset } from './validate-dataset.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function bumpPatchSemver(version) {
  const m = String(version).trim().match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return '1.0.1';
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

export function diffAndPublish({
  datasetPath = path.join(rootDir, 'data/rates-limits.v1.json'),
  reportPath = path.join(rootDir, 'data/fetch-report.json'),
  reviewQueuePath = path.join(rootDir, 'data/review-queue.json'),
  changelogJsonPath = path.join(rootDir, 'data/changelog.json'),
  changelogMdPath = path.join(rootDir, 'CHANGELOG.md'),
  historyDir = path.join(rootDir, 'data/history'),
} = {}) {
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const report = fs.existsSync(reportPath)
    ? JSON.parse(fs.readFileSync(reportPath, 'utf8'))
    : { checkedDate: new Date().toISOString().slice(0, 10), unambiguousChanges: [], reviewItems: [] };

  const reviewQueue = fs.existsSync(reviewQueuePath)
    ? JSON.parse(fs.readFileSync(reviewQueuePath, 'utf8'))
    : { schemaVersion: 1, items: [] };

  const changelog = fs.existsSync(changelogJsonPath)
    ? JSON.parse(fs.readFileSync(changelogJsonPath, 'utf8'))
    : { schemaVersion: 1, entries: [] };

  // 1. Add any newly detected ambiguous or policy-gated items into review-queue.json (deduplicated)
  const existingReviewIds = new Set(reviewQueue.items.map((x) => x.id));
  let addedToReview = 0;
  for (const item of report.reviewItems || []) {
    if (!existingReviewIds.has(item.id)) {
      reviewQueue.items.push(item);
      existingReviewIds.add(item.id);
      addedToReview += 1;
    }
  }

  // 2. Apply unambiguous auto-approved changes + any human-approved review queue items
  const approvedManualItems = reviewQueue.items.filter(
    (item) => item.decision === 'approved' && item.appliedAt == null && item.approvedPatch
  );
  const autoChanges = report.unambiguousChanges || [];

  if (autoChanges.length === 0 && approvedManualItems.length === 0) {
    if (addedToReview > 0) {
      fs.writeFileSync(reviewQueuePath, `${JSON.stringify(reviewQueue, null, 2)}\n`);
    }
    return {
      published: false,
      version: dataset.datasetVersion,
      appliedChanges: [],
      addedToReview,
    };
  }

  // Archive current active snapshot for rollback before modifying
  fs.mkdirSync(historyDir, { recursive: true });
  const archiveName = `rates-limits.v${dataset.datasetVersion}.json`;
  const archivePath = path.join(historyDir, archiveName);
  if (!fs.existsSync(archivePath)) {
    fs.writeFileSync(archivePath, `${JSON.stringify(dataset, null, 2)}\n`);
  }

  const nextDataset = structuredClone(dataset);
  const previousVersion = nextDataset.datasetVersion;
  const nextVersion = bumpPatchSemver(previousVersion);
  const todayIso = report.checkedDate || new Date().toISOString().slice(0, 10);

  const appliedChanges = [];
  const recordsMap = new Map(nextDataset.records.map((r) => [r.id, r]));

  for (const chg of autoChanges) {
    const rec = recordsMap.get(chg.recordId);
    if (!rec) continue;
    rec.valueEn = chg.newValueEn;
    rec.valueHi = chg.newValueHi;
    rec.effectiveDate = chg.effectiveDate || todayIso;
    rec.lastVerifiedDate = todayIso;
    appliedChanges.push({
      recordId: rec.id,
      type: 'auto_numeric',
      from: chg.previousValueEn,
      to: chg.newValueEn,
      source: chg.agency,
    });
  }

  for (const item of approvedManualItems) {
    const rec = recordsMap.get(item.recordId);
    if (!rec) continue;
    const prevVal = rec.valueEn;
    Object.assign(rec, item.approvedPatch, { lastVerifiedDate: todayIso });
    item.appliedAt = new Date().toISOString();
    item.appliedInVersion = nextVersion;
    appliedChanges.push({
      recordId: rec.id,
      type: 'human_approved',
      from: prevVal,
      to: rec.valueEn,
      source: item.agency,
    });
  }

  nextDataset.datasetVersion = nextVersion;
  nextDataset.publishedAt = todayIso;
  nextDataset.lastVerifiedDate = todayIso;

  const check = validateDataset(nextDataset);
  if (!check.valid) {
    throw new Error(`Refusing to publish invalid dataset update: ${check.reason}`);
  }

  fs.writeFileSync(datasetPath, `${JSON.stringify(nextDataset, null, 2)}\n`);
  fs.writeFileSync(reviewQueuePath, `${JSON.stringify(reviewQueue, null, 2)}\n`);

  const logEntry = {
    version: nextVersion,
    previousVersion,
    publishedAt: new Date().toISOString(),
    changes: appliedChanges,
  };
  changelog.entries.unshift(logEntry);
  fs.writeFileSync(changelogJsonPath, `${JSON.stringify(changelog, null, 2)}\n`);

  const mdLines = [
    `\n## v${nextVersion} (${todayIso})`,
    ...appliedChanges.map(
      (c) => `- **${c.recordId}** (${c.type}): \`${c.from}\` → \`${c.to}\` [${c.source}]`
    ),
    '',
  ].join('\n');

  const existingMd = fs.existsSync(changelogMdPath)
    ? fs.readFileSync(changelogMdPath, 'utf8')
    : '# Rates & Limits Changelog\n';
  const headerMarker = '# Rates & Limits Changelog\n';
  const updatedMd = existingMd.startsWith(headerMarker)
    ? `${headerMarker}${mdLines}${existingMd.slice(headerMarker.length)}`
    : `${headerMarker}${mdLines}${existingMd}`;
  fs.writeFileSync(changelogMdPath, updatedMd);

  return {
    published: true,
    version: nextVersion,
    previousVersion,
    appliedChanges,
    addedToReview,
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const res = diffAndPublish();
  if (res.published) {
    console.log(
      `📦 Published dataset v${res.version} (from v${res.previousVersion}) with ${res.appliedChanges.length} change(s).`
    );
  } else {
    console.log(
      `✅ No unambiguous updates to auto-publish (active v${res.version}; ${res.addedToReview} new review item(s) queued).`
    );
  }
}
