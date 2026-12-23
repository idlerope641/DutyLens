// Probe 25 (last): concatenations in the struct's declaration order.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const canon = (o) => {
  if (Array.isArray(o)) return `[${o.map(canon).join(',')}]`;
  if (o && typeof o === 'object') {
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(o);
};

const B = {
  operation: 'build_command_run',
  authority: 'our-run',
  confidence: 'observed',
  subject: { kind: 'folder', name: 'app' },
  environment: { clean_room: true, engine: 'node', host: 'local' },
  params: { command: 'npm run build' },
  result: { exit_code: 0 },
};

// declaration order revealed by the validator: subject, kind?, params, confidence, authority, environment
const orderedValues = (id, b) => [
  b.subject && canon(b.subject),
  b.params && canon(b.params),
  b.confidence,
  b.authority,
  b.environment && canon(b.environment),
  canon(b.result),
];

const variants = {
  concatPipe: (id, b) => sha(orderedValues(id, b).join('|')),
  concatNl: (id, b) => sha(orderedValues(id, b).join('\n')),
  concatPlain: (id, b) => sha(orderedValues(id, b).join('')),
  concatPipeWithId: (id, b) => sha([id, ...orderedValues(id, b)].join('|')),
};

const records = [];
const map = {};
Object.entries(variants).forEach(([name, f], i) => {
  const b = { ...B, params: { command: `npm run build decl ${i}` } };
  const id = `ev_${sha(canon(b)).slice(0, 12)}`;
  map[id] = name;
  records.push({ id, ...b, hash: f(id, b) });
});

writeFileSync('/tmp/probe25.json', JSON.stringify({ format: 'craft-anything-evidence-bundle', version: 1, records, unknowns: [] }));
console.log(JSON.stringify(map, null, 2));
