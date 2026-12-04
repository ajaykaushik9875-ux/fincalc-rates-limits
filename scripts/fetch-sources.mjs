import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function stripHtmlToText(html) {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchWithTimeout(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'FinCalcPlus-RatesMonitor/1.0 (+https://github.com)',
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, text: '' };
    }
    const html = await res.text();
    return { ok: true, status: res.status, text: stripHtmlToText(html) };
  } catch (err) {
    return { ok: false, status: 0, error: err instanceof Error ? err.message : 'FETCH_ERROR', text: '' };
  } finally {
    clearTimeout(timer);
  }
}

export async function runFetchMonitor({
  sourcesPath = path.join(rootDir, 'config/sources.json'),
  datasetPath = path.join(rootDir, 'data/rates-limits.v1.json'),
  reportPath = path.join(rootDir, 'data/fetch-report.json'),
  dryRun = false,
} = {}) {
  const sourcesConfig = JSON.parse(fs.readFileSync(sourcesPath, 'utf8'));
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
  const recordsById = new Map(dataset.records.map((r) => [r.id, r]));

  const report = {
    checkedAt: new Date().toISOString(),
    checkedDate: new Date().toISOString().slice(0, 10),
    sourcesChecked: 0,
    reachableSources: 0,
    unambiguousChanges: [],
    reviewItems: [],
    sourceStatuses: [],
  };

  for (const src of sourcesConfig.sources || []) {
    report.sourcesChecked += 1;
    const fetched = await fetchWithTimeout(src.url);

    report.sourceStatuses.push({
      id: src.id,
      agency: src.agency,
      url: src.url,
      reachable: fetched.ok,
      httpStatus: fetched.status,
      error: fetched.error || null,
    });

    if (!fetched.ok) {
      continue;
    }

    report.reachableSources += 1;

    if (src.extractionMode === 'simple_numeric' && Array.isArray(src.extractors)) {
      for (const ex of src.extractors) {
        const currentRecord = recordsById.get(ex.recordId);
        if (!currentRecord) continue;

        const re = new RegExp(ex.regex, 'gi');
        const matches = [...fetched.text.matchAll(re)]
          .map((m) => m[1])
          .filter(Boolean);
        const uniqueNums = [...new Set(matches)];

        if (uniqueNums.length === 0) {
          continue;
        }

        if (uniqueNums.length > 1) {
          report.reviewItems.push({
            id: `review-${src.id}-${ex.recordId}-${report.checkedDate}`,
            sourceId: src.id,
            agency: src.agency,
            url: src.url,
            recordId: ex.recordId,
            reason: 'Multiple conflicting numeric candidates matched on official page.',
            candidates: uniqueNums,
            currentValue: currentRecord.valueEn,
            detectedAt: report.checkedAt,
            decision: 'pending',
          });
          continue;
        }

        const candidateNum = uniqueNums[0];
        const candidateDisplay = `${candidateNum}${ex.unitSuffix || '%'}`;
        const currentNumericMatch = String(currentRecord.valueEn).match(/(\d+(?:\.\d+)?)/);
        const currentNum = currentNumericMatch ? currentNumericMatch[1] : '';

        if (Number(candidateNum) === Number(currentNum)) {
          continue;
        }

        // Sanity bounds: reject wild scraping glitches (> 4 percentage point single move)
        const delta = Math.abs(Number(candidateNum) - Number(currentNum || 0));
        if (!Number.isFinite(Number(candidateNum)) || delta > 4) {
          report.reviewItems.push({
            id: `review-${src.id}-${ex.recordId}-${report.checkedDate}`,
            sourceId: src.id,
            agency: src.agency,
            url: src.url,
            recordId: ex.recordId,
            reason: `Extracted value (${candidateDisplay}) differs substantially from current (${currentRecord.valueEn}); human confirmation required.`,
            candidates: [candidateDisplay],
            currentValue: currentRecord.valueEn,
            detectedAt: report.checkedAt,
            decision: 'pending',
          });
          continue;
        }

        if (src.autoPublishEligible) {
          report.unambiguousChanges.push({
            sourceId: src.id,
            agency: src.agency,
            url: src.url,
            recordId: ex.recordId,
            previousValueEn: currentRecord.valueEn,
            previousValueHi: currentRecord.valueHi,
            newValueEn: candidateDisplay,
            newValueHi: candidateDisplay,
            effectiveDate: report.checkedDate,
            detectedAt: report.checkedAt,
          });
        } else {
          report.reviewItems.push({
            id: `review-${src.id}-${ex.recordId}-${report.checkedDate}`,
            sourceId: src.id,
            agency: src.agency,
            url: src.url,
            recordId: ex.recordId,
            reason: 'Policy rules specify human review before publishing this source.',
            candidates: [candidateDisplay],
            currentValue: currentRecord.valueEn,
            detectedAt: report.checkedAt,
            decision: 'pending',
          });
        }
      }
    }
  }

  if (!dryRun) {
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  return report;
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  runFetchMonitor()
    .then((report) => {
      console.log(
        `🔎 Checked ${report.sourcesChecked} official sources (${report.reachableSources} reachable).`
      );
      console.log(
        `   Unambiguous changes: ${report.unambiguousChanges.length}, Review queue items: ${report.reviewItems.length}`
      );
    })
    .catch((err) => {
      console.error('❌ Fetch monitor error:', err);
      process.exit(1);
    });
}
