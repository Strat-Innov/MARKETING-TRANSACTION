import { runAllGates } from './gates.js';

const results = runAllGates();
let failed = 0;

for (const r of results) {
  if (r.failures.length === 0) {
    console.log(`  PASS  ${r.name}`);
  } else {
    failed += r.failures.length;
    console.error(`  FAIL  ${r.name}`);
    for (const f of r.failures) console.error(`        ${f}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed} gate failure(s).`);
  process.exit(1);
}
console.log('\nAll gates passed.');
