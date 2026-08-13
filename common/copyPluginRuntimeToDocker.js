// Copies the runtime dependency closure that plugin backends require at load time
// (lodash, mongodb, dbgate-tools, ...) from the root node_modules into
// <target>/node_modules, dereferencing workspace symlinks (dbgate-*) so the packaged
// image is self-contained. Runs against the already-installed root node_modules, so it
// needs no network. Native optional deps that are absent are simply skipped.

const fs = require('fs');
const path = require('path');

const target = process.argv[2] || 'docker';
const root = process.cwd();
const rootNM = path.join(root, 'node_modules');
const destNM = path.join(root, target, 'node_modules');

// Entry points: what the plugin backends `require()` as externals. Their transitive
// dependencies are resolved from the (flat, hoisted) root node_modules below.
const ENTRIES = [
  'lodash',
  'mongodb',
  'bson',
  'is-promise',
  'dbgate-tools',
  'dbgate-sqltree',
  'dbgate-datalib',
  'dbgate-query-splitter',
];

function realPkgDir(name) {
  const p = path.join(rootNM, name);
  if (!fs.existsSync(p)) return null;
  return fs.realpathSync(p);
}

const copied = new Set();
const missing = new Set();

function copyPkg(name) {
  if (copied.has(name) || missing.has(name)) return;
  const src = realPkgDir(name);
  if (!src) {
    missing.add(name);
    return;
  }
  copied.add(name);

  const dest = path.join(destNM, name);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    dereference: true,
    // exclude nested node_modules inside the package (everything is hoisted flat)
    filter: from => {
      const rel = path.relative(src, from);
      return !rel.split(path.sep).includes('node_modules');
    },
  });

  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf-8'));
    for (const dep of Object.keys(pkg.dependencies || {})) copyPkg(dep);
    for (const dep of Object.keys(pkg.optionalDependencies || {})) copyPkg(dep);
  } catch (err) {
    // ignore unreadable package.json
  }
}

for (const entry of ENTRIES) copyPkg(entry);

console.log(`Copied ${copied.size} packages into ${target}/node_modules`);
if (missing.size > 0) {
  console.log(`Skipped ${missing.size} missing (optional) packages: ${[...missing].slice(0, 20).join(', ')}`);
}
