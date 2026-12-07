// Every coverage-map toggle must map to one coverage row.
// Ids use the abbreviation, never the display name, so a space in "New York" cannot miss its key.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { coverage, coverageAbbrs, coverageLabel, tile } from '../src/data/coverage.ts';

const dist = path.resolve('dist');
const expected = new Set(coverageAbbrs);

function attrs(tag) {
  const out = {};
  for (const match of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) out[match[1]] = match[2];
  return out;
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

const errors = [];
let maps = 0;

for (const file of (await walk(dist)).sort()) {
  const html = await readFile(file, 'utf8');
  const rel = path.relative(dist, file);
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]);
  const dupes = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (dupes.length) errors.push(`${rel}: duplicate id ${[...new Set(dupes)].join(', ')}`);

  for (const match of html.matchAll(/<div class="cov" id="([^"]+)"[\s\S]*?<\/svg>/g)) {
    maps += 1;
    const covId = match[1];
    const found = [];
    for (const tag of match[0].matchAll(/<g\b[^>]*>/g)) {
      const row = attrs(tag[0]);
      if (!row.class || !row.class.split(/\s+/).includes('st')) continue;
      const abbr = row['data-abbr'];
      found.push(abbr);
      if (!abbr || !expected.has(abbr) || !tile[abbr] || !coverage[abbr]) {
        errors.push(`${rel}: toggle ${abbr || '(missing abbr)'} does not map to a data entry`);
        continue;
      }
      const id = `${covId}-${abbr}`;
      if (row.id !== id) errors.push(`${rel}: ${abbr} id is ${row.id || '(missing)'}, expected ${id}`);
      if (/\s/.test(row.id || '')) errors.push(`${rel}: ${abbr} id contains a space`);
      if (row['aria-label'] !== coverageLabel(abbr)) {
        errors.push(`${rel}: ${abbr} label is ${JSON.stringify(row['aria-label'])}, expected ${JSON.stringify(coverageLabel(abbr))}`);
      }
      if (row['data-rented'] !== String(coverage[abbr].rented)) errors.push(`${rel}: ${abbr} data-rented mismatch`);
      if (row['data-contracting'] !== String(coverage[abbr].contracting)) errors.push(`${rel}: ${abbr} data-contracting mismatch`);
      if (row['data-medicaid'] !== String(coverage[abbr].medicaid)) errors.push(`${rel}: ${abbr} data-medicaid mismatch`);
      if (row['aria-pressed'] !== 'false') errors.push(`${rel}: ${abbr} is missing aria-pressed="false"`);
    }
    const missing = [...expected].filter((abbr) => !found.includes(abbr));
    const extra = found.filter((abbr) => !expected.has(abbr));
    if (found.length !== expected.size || missing.length || extra.length) {
      errors.push(`${rel}#${covId}: expected ${expected.size} toggles, found ${found.length}${missing.length ? `; missing ${missing.join(',')}` : ''}${extra.length ? `; extra ${extra.join(',')}` : ''}`);
    }
  }
}

if (!maps) errors.push('no coverage map in dist');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`coverage toggles: ${maps} map(s), ${expected.size} states each, including NV and NY`);
