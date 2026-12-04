import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDataset } from './validate-dataset.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function compareSemver(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function bumpPatchSemver(version) {
  const [maj, min, patch] = version.split('.').map(Number);
  return `${maj}.${min}.${patch + 1}`;
}

/**
 * @param {{ targetVersion?: string; datasetPath?: string; historyDir?: string; changelogJsonPath?: string; changelogMdPath?: string }} [options]
 */
export function rollbackToSnapshot({
  targetVersion,
  datasetPath = path.join(rootDir, 'data/rates-limits.v1.json'),
  historyDir = path.join(rootDir, 'data/history'),
  changelogJsonPath = path.join(rootDir, 'data/changelog.json'),
  changelogMdPath = path.join(rootDir, 'CHANGELOG.md'),
} = {}) {
  const files = fs
    .readdirSync(historyDir)
    .filter((f) => /^rates-limits\.v\d+\.\d+\.\d+\.json$/.test(f))
    .sort((a, b) => {
      const va = a.match(/v(\d+\.\d+\.\d+)/)[1];
      const vb = b.match(/v(\d+\.\d+\.\d+)/)[1];
      return compareSemver(vb, va);
    });

  if (files.length === 0) {
    throw new Error('No historical snapshots found in data/history/.');
  }

  const chosenFile = targetVersion
    ? `rates-limits.v${targetVersion.replace(/^v/, '')}.json`
    : files[0];
  const snapshotPath = path.join(historyDir, chosenFile);
  if (!fs.existsSync(snapshotPath)) {
    throw new Error(`Snapshot ${chosenFile} not found in data/history/.`);
  }

  const currentDataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const snapshotDataset = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));

  // Monotonic semver bump so existing mobile app clients accept the rollback update cleanly
  const newVersion = bumpPatchSemver(currentDataset.datasetVersion);
  const todayIso = new Date().toISOString().slice(0, 10);
  const rolledBack = {
    ...snapshotDataset,
    datasetVersion: newVersion,
    publishedAt: todayIso,
  };

  const valid = validateDataset(rolledBack);
  if (!valid.valid) {
    throw new Error(`Snapshot failed validation: ${valid.reason}`);
  }

  fs.writeFileSync(datasetPath, `${JSON.stringify(rolledBack, null, 2)}\n`);

  const changelog = fs.existsSync(changelogJsonPath)
    ? JSON.parse(fs.readFileSync(changelogJsonPath, 'utf8'))
    : { schemaVersion: 1, entries: [] };
  changelog.entries.unshift({
    version: newVersion,
    previousVersion: currentDataset.datasetVersion,
    publishedAt: new Date().toISOString(),
    rollbackFromSnapshot: snapshotDataset.datasetVersion,
    changes: [
      {
        recordId: '*',
        type: 'rollback',
        from: currentDataset.datasetVersion,
        to: `${newVersion} (content restored from v${snapshotDataset.datasetVersion})`,
        source: 'Maintainer Rollback',
      },
    ],
  });
  fs.writeFileSync(changelogJsonPath, `${JSON.stringify(changelog, null, 2)}\n`);

  const mdNote = `\n## v${newVersion} (${todayIso}) — Rollback\n- Rolled back dataset content from v${currentDataset.datasetVersion} to snapshot v${snapshotDataset.datasetVersion}.\n`;
  const existingMd = fs.existsSync(changelogMdPath)
    ? fs.readFileSync(changelogMdPath, 'utf8')
    : '# Rates & Limits Changelog\n';
  fs.writeFileSync(changelogMdPath, `${existingMd}\n${mdNote}`);

  return { newVersion, restoredFrom: snapshotDataset.datasetVersion };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const argVersion = process.argv.find((a) => !a.startsWith('--') && /^\d+\.\d+\.\d+$/.test(a));
  const res = rollbackToSnapshot({ targetVersion: argVersion });
  console.log(
    `⏪ Rolled back dataset content to snapshot v${res.restoredFrom}, published as monotonic v${res.newVersion}. Run "npm run sign" next.`
  );
}
