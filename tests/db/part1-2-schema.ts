import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

interface StepResult {
  name: string;
  status: 'PASS' | 'FAIL' | 'WARN';
  durationMs: number;
  summary: string;
  output?: string;
}

interface MissingIndexItem {
  model: string;
  field: string;
  reason: 'foreign_key' | 'filter_field';
}

function assertTestEnv() {
  const dbUrl = process.env.DATABASE_URL || '';
  const directUrl = process.env.DIRECT_URL || '';
  if (!dbUrl.includes('ipdlrfenyofhievppkfv') || !directUrl.includes('ipdlrfenyofhievppkfv')) {
    throw new Error('SAFETY ABORT: DATABASE_URL or DIRECT_URL does not point to test project ipdlrfenyofhievppkfv');
  }
}

function runCmd(
  name: string,
  command: string,
  extraEnv: Record<string, string> = {}
): StepResult {
  const start = Date.now();
  try {
    const stdout = execSync(command, {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ...extraEnv,
      },
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120_000,
    });
    return {
      name,
      status: 'PASS',
      durationMs: Date.now() - start,
      summary: 'Command succeeded',
      output: stdout.trim().slice(0, 3000),
    };
  } catch (err: any) {
    const stdout = err?.stdout ? String(err.stdout) : '';
    const stderr = err?.stderr ? String(err.stderr) : '';
    const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
    return {
      name,
      status: 'FAIL',
      durationMs: Date.now() - start,
      summary: err?.message?.split('\n')[0] || 'Command failed',
      output: combined.slice(0, 4000),
    };
  }
}

function scanSchemaForMissingIndexes(schemaPath: string) {
  const content = fs.readFileSync(schemaPath, 'utf-8');
  const lines = content.split(/\r?\n/);

  const models: Array<{
    name: string;
    fields: Array<{ name: string; type: string; isUnique: boolean; isId: boolean; relationFields: string[] }>;
    indexedFieldSets: string[][];
    uniqueFieldSets: string[][];
  }> = [];

  let current: (typeof models)[number] | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;

    const modelMatch = line.match(/^model\s+(\w+)\s*\{/);
    if (modelMatch) {
      current = {
        name: modelMatch[1],
        fields: [],
        indexedFieldSets: [],
        uniqueFieldSets: [],
      };
      continue;
    }

    if (current && line === '}') {
      models.push(current);
      current = null;
      continue;
    }

    if (!current) continue;

    const idxMatch = line.match(/^@@index\(\[([^\]]+)\]/);
    if (idxMatch) {
      const cols = idxMatch[1].split(',').map((s) => s.trim().replace(/\(.*\)$/, ''));
      current.indexedFieldSets.push(cols);
      continue;
    }

    const uniqMatch = line.match(/^@@unique\(\[([^\]]+)\]/);
    if (uniqMatch) {
      const cols = uniqMatch[1].split(',').map((s) => s.trim().replace(/\(.*\)$/, ''));
      current.uniqueFieldSets.push(cols);
      continue;
    }

    const idMatch = line.match(/^@@id\(\[([^\]]+)\]/);
    if (idMatch) {
      const cols = idMatch[1].split(',').map((s) => s.trim());
      current.uniqueFieldSets.push(cols);
      continue;
    }

    if (line.startsWith('@@')) continue;

    const fieldMatch = line.match(/^(\w+)\s+([^\s]+)(.*)$/);
    if (fieldMatch) {
      const [, fieldName, fieldType, rest] = fieldMatch;
      const isUnique = rest.includes('@unique');
      const isId = rest.includes('@id');
      const relMatch = rest.match(/@relation\([^)]*fields:\s*\[([^\]]+)\]/);
      const relationFields = relMatch
        ? relMatch[1].split(',').map((s) => s.trim())
        : [];
      current.fields.push({
        name: fieldName,
        type: fieldType,
        isUnique,
        isId,
        relationFields,
      });
    }
  }

  const missing: MissingIndexItem[] = [];
  const filterNames = new Set(['status', 'isActive', 'active', 'role', 'type', 'state']);

  for (const m of models) {
    const coveredLeadingCols = new Set<string>();
    for (const f of m.fields) {
      if (f.isId || f.isUnique) coveredLeadingCols.add(f.name);
    }
    for (const cols of [...m.indexedFieldSets, ...m.uniqueFieldSets]) {
      if (cols.length > 0) coveredLeadingCols.add(cols[0]);
    }

    const fkSet = new Set<string>();
    for (const f of m.fields) {
      for (const rf of f.relationFields) {
        fkSet.add(rf);
      }
      if (f.name.endsWith('Id') && (f.type.startsWith('String') || f.type.startsWith('Int'))) {
        fkSet.add(f.name);
      }
    }

    for (const fk of fkSet) {
      if (!coveredLeadingCols.has(fk)) {
        missing.push({ model: m.name, field: fk, reason: 'foreign_key' });
      }
    }

    for (const f of m.fields) {
      if (filterNames.has(f.name) && !coveredLeadingCols.has(f.name) && !fkSet.has(f.name)) {
        missing.push({ model: m.name, field: f.name, reason: 'filter_field' });
      }
    }
  }

  return {
    totalModels: models.length,
    missingCount: missing.length,
    missingForeignKeyIndexes: missing.filter((x) => x.reason === 'foreign_key'),
    missingFilterFieldIndexes: missing.filter((x) => x.reason === 'filter_field'),
  };
}

async function main() {
  assertTestEnv();
  const results: StepResult[] = [];

  // 1. prisma validate
  results.push(runCmd('prisma validate', 'npx prisma validate'));

  // 2. prisma migrate status (initial)
  results.push(runCmd('prisma migrate status (initial)', 'npx prisma migrate status'));

  // 3. prisma migrate deploy (expected to hit 20261130000000_session_hubs on empty DB)
  results.push(runCmd('prisma migrate deploy', 'npx prisma migrate deploy'));

  // 4. prisma db push --accept-data-loss (syncs full schema.prisma onto test DB)
  // Note: uses DIRECT_URL for schema ops, but we also pass DATABASE_URL=DIRECT_URL fallback if 6543 is blocked
  let pushRes = runCmd('prisma db push --accept-data-loss', 'npx prisma db push --accept-data-loss --skip-generate');
  if (pushRes.status === 'FAIL' && (pushRes.output || '').includes(':6543')) {
    results.push(pushRes);
    pushRes = runCmd(
      'prisma db push --accept-data-loss (via 5432 session pooler)',
      'npx prisma db push --accept-data-loss --skip-generate',
      { DATABASE_URL: process.env.DIRECT_URL! }
    );
  }
  results.push(pushRes);

  // 5. prisma migrate diff (schema datasource vs datamodel)
  let diffRes = runCmd(
    'prisma migrate diff (drift check)',
    'npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code'
  );
  if (diffRes.status === 'FAIL' && (diffRes.output || '').includes(':6543')) {
    results.push(diffRes);
    diffRes = runCmd(
      'prisma migrate diff (drift check via 5432)',
      'npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code',
      { DATABASE_URL: process.env.DIRECT_URL! }
    );
  }
  results.push(diffRes);

  // 6. prisma db seed (with NODE_ENV=test)
  let seedRes = runCmd('prisma db seed (NODE_ENV=test)', 'npx prisma db seed', { NODE_ENV: 'test' });
  if (seedRes.status === 'FAIL' && (seedRes.output || '').includes(':6543')) {
    results.push(seedRes);
    seedRes = runCmd(
      'prisma db seed (NODE_ENV=test via 5432)',
      'npx prisma db seed',
      { NODE_ENV: 'test', DATABASE_URL: process.env.DIRECT_URL! }
    );
  }
  results.push(seedRes);

  // 7. Static index audit on prisma/schema.prisma
  const startAudit = Date.now();
  const indexAudit = scanSchemaForMissingIndexes(path.join(process.cwd(), 'prisma', 'schema.prisma'));
  results.push({
    name: 'Static schema index audit',
    status: indexAudit.missingCount > 0 ? 'WARN' : 'PASS',
    durationMs: Date.now() - startAudit,
    summary: `Scanned ${indexAudit.totalModels} models: ${indexAudit.missingForeignKeyIndexes.length} FK fields and ${indexAudit.missingFilterFieldIndexes.length} filter fields without leading index`,
  });

  const report = {
    generatedAt: new Date().toISOString(),
    targetProjectRef: 'ipdlrfenyofhievppkfv',
    results,
    indexAudit,
  };

  const outDir = path.join(process.cwd(), 'qa-reports', 'db-r2');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'part1-2-schema.json'), JSON.stringify(report, null, 2));

  for (const r of results) {
    console.log(`[${r.status}] ${r.name} (${r.durationMs}ms): ${r.summary}`);
  }
  console.log(`Index audit: ${indexAudit.totalModels} models, ${indexAudit.missingForeignKeyIndexes.length} unindexed FK fields, ${indexAudit.missingFilterFieldIndexes.length} unindexed filter fields.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
