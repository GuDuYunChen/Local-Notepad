// Synthetic repository contracts. These tests do not run or accept an installed
// application, replace product pins, or turn old native evidence into acceptance.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readGitSourceObjects, parseGitSourceObjects } from './full-app-ui-git-sources.mjs'
import { sourceIdentity } from './run-full-app-ui-installed.mjs'
import { FULL_APP_PRODUCT_SOURCE_FILES, FULL_APP_RUNTIME_SOURCE_FILES, FULL_APP_VERIFIER_SOURCE_FILES,
  fullAppProductPageSources } from './full-app-ui-evidence.mjs'

const blob = bytes => createHash('sha1').update('blob ' + Buffer.byteLength(bytes) + '\0').update(bytes).digest('hex')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const applicationPaths = ['src', 'electron', 'server', 'package.json', 'package-lock.json', 'vite.config.js']
const reused = {
  'scripts/native-ui-select.mjs': 'nativeUiSelectBlob',
  'scripts/desktop-save-fixture.mjs': 'shortcutManagementCanonicalFixtureBlob',
  'scripts/desktop-window-session.mjs': 'readingWindowSessionBlob',
  'scripts/desktop-window-target.mjs': 'readingWindowTargetBlob',
  'scripts/desktop-window-worker.ps1': 'readingWindowWorkerBlob',
  'scripts/local-export-directory-session.mjs': 'localExportDirectorySessionBlob',
  'scripts/local-export-directory-worker.ps1': 'localExportDirectoryWorkerBlob',
}

function repository() {
  const root = mkdtempSync(path.join(tmpdir(), 'full-app-git-contract-'))
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 10000 }).trim()
  const write = (file, bytes) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), bytes) }
  const commit = () => {
    git('add', '.')
    git('-c', 'user.name=Source contract', '-c', 'user.email=source-contract@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Synthetic source contract')
    return git('rev-parse', 'HEAD')
  }
  git('init', '--quiet'); git('config', 'core.autocrlf', 'false')
  return { root, git, write, commit, close: () => rmSync(root, { recursive: true, force: true }) }
}

test('one real Git batch preserves immutable commit/path separation, duplicate blobs and ordered requests', () => {
  const f = repository(), trace = path.join(f.root, 'git-trace.jsonl'), previous = process.env.GIT_TRACE2_EVENT
  try {
    f.write('src/a.js', 'same\n'); f.write('src/b.js', 'same\n'); const first = f.commit()
    f.write('src/a.js', 'changed\n'); const second = f.commit()
    const requests = [
      { expression: first + '^{tree}', type: 'tree' }, { expression: first + ':src', type: 'tree' },
      { expression: first + ':src/a.js', type: 'blob' }, { expression: first + ':src/b.js', type: 'blob' },
      { expression: second + ':src/a.js', type: 'blob' },
    ]
    const expected = new Map(requests.map(request => [request.expression, f.git('rev-parse', '--verify', request.expression)]))
    // Representative original source request volume, with every repeated reply
    // still checked. Only the subprocess count, never a timing ceiling, is a gate.
    const complete = Array.from({ length: 210 }, (_, index) => requests[index % requests.length])
    process.env.GIT_TRACE2_EVENT = trace
    assert.deepEqual(readGitSourceObjects(f.root, complete), expected)
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT; else process.env.GIT_TRACE2_EVENT = previous
    const starts = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(event => event.event === 'start')
    assert.equal(starts.length, 1); assert.ok(starts[0].argv.includes('cat-file'))
    assert.equal(expected.get(first + ':src/a.js'), expected.get(first + ':src/b.js'))
    assert.notEqual(expected.get(first + ':src/a.js'), expected.get(second + ':src/a.js'))
    for (const request of [
      { expression: first + ':absent.js', type: 'blob' }, { expression: '1'.repeat(40) + ':src/a.js', type: 'blob' },
      { expression: first + ':src', type: 'blob' }, { expression: first + ':src/a.js', type: 'tree' },
    ]) assert.throws(() => readGitSourceObjects(f.root, [request]))
    assert.throws(() => readGitSourceObjects(path.join(f.root, 'absent-repository'), requests))
    const executablePath = process.env.PATH
    try { process.env.PATH = ''; assert.throws(() => readGitSourceObjects(f.root, requests)) }
    finally { if (executablePath === undefined) delete process.env.PATH; else process.env.PATH = executablePath }
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE2_EVENT; else process.env.GIT_TRACE2_EVENT = previous
    f.close()
  }
})

test('batch source replies reject missing, wrong-type, shifted, partial and malformed records even with exit zero', () => {
  const requests = [{ expression: 'a'.repeat(40) + ':src/a.js', type: 'blob' }, { expression: 'b'.repeat(40) + ':src', type: 'tree' }]
  const one = 'c'.repeat(40) + ' blob 0\n', two = 'd'.repeat(40) + ' tree 1\n', valid = one + two
  assert.deepEqual([...parseGitSourceObjects(requests, valid)], [[requests[0].expression, 'c'.repeat(40)], [requests[1].expression, 'd'.repeat(40)]])
  assert.deepEqual(parseGitSourceObjects(requests, valid.replace(/\n/g, '\r\n')), parseGitSourceObjects(requests, valid))
  for (const output of ['', one, valid + one, valid.slice(0, -1), '\n' + valid, one + '\n',
    two + one, valid.replace(' tree ', ' blob '), valid.replace(' blob ', ' commit '), valid.replace(' 1\n', ' 01\n'),
    valid.replace(' 0\n', ' 1\n'), valid.replace('c'.repeat(40), 'c'.repeat(39)), valid.replace(' blob ', '  blob '),
    requests[0].expression + ' 0 missing\n' + two, valid + 'garbage\n']) assert.throws(() => parseGitSourceObjects(requests, output))
  const duplicate = [requests[0], requests[0]]
  assert.throws(() => parseGitSourceObjects(duplicate, one + 'd'.repeat(40) + ' blob 1\n'), /Repeated immutable source object changed/)
})

test('batch source inputs cannot substitute symbolic revisions or escape and alias exact paths', () => {
  const revision = 'a'.repeat(40), record = expression => ({ expression, type: 'blob' })
  for (const expression of ['HEAD:src/a.js', revision.slice(1) + ':src/a.js', revision.toUpperCase() + ':src/a.js',
    revision + ':../a.js', revision + ':/src/a.js', revision + ':src//a.js', revision + ':src/./a.js',
    revision + ':src/../a.js', revision + ':src\\a.js', revision + ':src/a.js\nHEAD', revision + ':src/a.js\0',
    revision + ':src/a.js extra', revision + '^{commit}', '--help']) {
    assert.throws(() => parseGitSourceObjects([record(expression)], 'b'.repeat(40) + ' blob 0\n'))
  }
  assert.throws(() => parseGitSourceObjects([], ''))
  assert.throws(() => parseGitSourceObjects(Array(1025).fill(record(revision + ':a.js')), ''))
  assert.throws(() => parseGitSourceObjects([record(revision + '^{tree}')], 'b'.repeat(40) + ' tree 0\n'))
})

function sourceFixture() {
  const f = repository(), files = new Map()
  const write = (file, bytes) => { files.set(file, bytes); f.write(file, bytes) }
  const ledger = JSON.parse(readFileSync(new URL('./full-app-ui-routes.json', import.meta.url), 'utf8'))
  const pages = fullAppProductPageSources(ledger)
  for (const file of new Set([...FULL_APP_PRODUCT_SOURCE_FILES, ...FULL_APP_RUNTIME_SOURCE_FILES,
    ...FULL_APP_VERIFIER_SOURCE_FILES, ...pages, ...applicationPaths.filter(file => file.includes('.'))])) write(file, '// Synthetic source: ' + file + '\n')
  write('.gitattributes', '* -text\nsrc/App.jsx text eol=crlf\n')
  const rawCRLF = pages.find(file => file !== 'src/App.jsx' && !FULL_APP_RUNTIME_SOURCE_FILES.includes(file))
  write(rawCRLF, '// Synthetic raw CRLF page\r\n// Second line\r\n')
  const product = f.commit(), productTree = f.git('rev-parse', 'HEAD^{tree}')
  const productPaths = Object.fromEntries(f.git('ls-tree', 'HEAD', '--', ...applicationPaths).split('\n').map(line => {
    const match = /^[0-9]+ (?:tree|blob) ([a-f0-9]{40})\t(.+)$/.exec(line); assert.ok(match); return [match[2], match[1]]
  }))
  const productSources = Object.fromEntries(FULL_APP_PRODUCT_SOURCE_FILES.map(file => [file, blob(files.get(file))]))
  const pin = { product, ...Object.fromEntries(Object.entries(reused).map(([file, key]) => [key, productSources[file]])) }
  ledger.productSource = { commit: product, tree: productTree, dirty: false }
  for (const entry of ledger.sourceCoverage) Object.assign(entry, { blob: blob(files.get(entry.file)), bytes: Buffer.byteLength(files.get(entry.file)), sha256: sha(files.get(entry.file)) })
  write('scripts/ui-screens-product-sources.json', JSON.stringify({ schemaVersion: 1, productCommit: product, sourceFiles: productSources }, null, 2) + '\n')
  write('scripts/full-app-ui-routes.json', JSON.stringify(ledger, null, 2) + '\n')
  const verifier = f.commit(), sourceProof = { originalCore: productSources['scripts/installer-lifecycle-core.mjs'], preparedCore: blob('// Synthetic prepared lifecycle core\n') }
  const expected = {
    productCommit: product, productTree, productPaths, product: productSources,
    actualPages: Object.fromEntries(pages.map(file => [file, blob(files.get(file))])),
    actualPageDetails: Object.fromEntries(pages.map(file => [file, { blob: blob(files.get(file)), bytes: Buffer.byteLength(files.get(file)), sha256: sha(files.get(file)) }])),
    runtime: Object.fromEntries(FULL_APP_RUNTIME_SOURCE_FILES.map(file => [file, blob(files.get(file))])),
    verifierCommit: verifier, verifier: Object.fromEntries(FULL_APP_VERIFIER_SOURCE_FILES.map(file => [file, blob(files.get(file))])),
    generatedLifecycleCore: sourceProof.preparedCore,
  }
  const prepare = () => f.write('scripts/installer-lifecycle-core.mjs', '// Synthetic prepared lifecycle core\n')
  prepare()
  return { ...f, files, ledger, pages, pin, sourceProof, verifier, expected, prepare, rawCRLF,
    read: (selectedPin = pin, selectedProof = sourceProof, selectedLedger = ledger) => sourceIdentity(selectedPin, selectedProof, selectedLedger, { root: f.root }) }
}

test('actual source identity preserves all original source maps, byte proofs and dirty-worktree refusals', async t => {
  const f = sourceFixture(), previous = process.env.GITHUB_SHA
  process.env.GITHUB_SHA = f.verifier
  const change = async (file, check, { staged = false, ignoreStatus = false } = {}) => {
    const bytes = readFileSync(path.join(f.root, file))
    try {
      if (ignoreStatus) f.git('update-index', '--assume-unchanged', '--', file)
      f.write(file, Buffer.concat([bytes, Buffer.from('// changed\n')]))
      if (staged) f.git('add', '--', file)
      check()
    } finally {
      f.write(file, bytes)
      if (ignoreStatus) f.git('update-index', '--no-assume-unchanged', '--', file)
      if (staged) f.git('reset', '--quiet', 'HEAD', '--', file)
    }
  }
  try {
    await t.test('real committed P/V objects match an independent complete source/byte oracle', () => {
      assert.deepEqual(f.read(), f.expected)
      assert.deepEqual(Object.keys(f.read().actualPages), f.pages)
      assert.equal(f.read().actualPageDetails[f.rawCRLF].sha256, sha(f.files.get(f.rawCRLF)))
      f.write('scripts/allowed-generated-fixture.tmp', 'Synthetic generated preparation\n')
      assert.deepEqual(f.read(), f.expected, 'Scoped product cleanliness must allow original generated verifier preparation')
    })
    await t.test('LF source checked out with CRLF keeps the original canonical source-byte result', () => {
      const file = 'src/App.jsx'
      rmSync(path.join(f.root, file))
      f.git('checkout', '--', file)
      assert.match(readFileSync(path.join(f.root, file), 'utf8'), /\r\n/)
      assert.deepEqual(f.read(), f.expected)
    })
    await t.test('live verifier HEAD mismatch refuses', () => {
      try { process.env.GITHUB_SHA = f.pin.product; assert.throws(() => f.read()) }
      finally { process.env.GITHUB_SHA = f.verifier }
    })
    await t.test('a different product commit and product tree refuse', () => assert.throws(() => f.read({ ...f.pin, product: f.verifier })))
    await t.test('tracked product edits refuse', () => change('package.json', () => assert.throws(() => f.read(), /Product application paths must remain clean/)))
    await t.test('staged product edits refuse', () => change('package.json', () => assert.throws(() => f.read(), /Product application paths must remain clean/), { staged: true }))
    await t.test('untracked product files refuse', () => {
      const file = path.join(f.root, 'src/untracked-contract.js')
      try { writeFileSync(file, 'Synthetic untracked product file\n'); assert.throws(() => f.read(), /Product application paths must remain clean/) }
      finally { rmSync(file) }
    })
    await t.test('changed verifier source refuses despite a clean product subtree', () => change('scripts/full-app-ui-git-sources.mjs', () => assert.throws(() => f.read(), /Verifier-owned source changed/)))
    await t.test('changed retained product helper refuses', () => change('scripts/native-ui-select.mjs', () => assert.throws(() => f.read(), /Product helper changed/)))
    await t.test('changed prepared lifecycle core refuses', () => change('scripts/installer-lifecycle-core.mjs', () => assert.throws(() => f.read(), /Original generated lifecycle core/)))
    await t.test('runtime source bytes are checked independently of Git status', () => change('server/internal/model/file.go', () => assert.throws(() => f.read(), /Typed fixture parser or schema differs/), { ignoreStatus: true }))
    await t.test('actual page bytes are checked independently of Git status', () => change('src/App.jsx', () => assert.throws(() => f.read(), /Actual application page source differs/), { ignoreStatus: true }))
    await t.test('missing verifier file refuses', () => {
      const file = 'scripts/full-app-ui-git-sources.mjs'
      try { rmSync(path.join(f.root, file)); assert.throws(() => f.read()) }
      finally { f.write(file, f.files.get(file)) }
    })
    for (const key of ['blob', 'bytes', 'sha256']) await t.test('stale ledger ' + key + ' refuses', () => {
      const ledger = structuredClone(f.ledger)
      ledger.sourceCoverage[0][key] = key === 'bytes' ? ledger.sourceCoverage[0].bytes + 1 : '1'.repeat(key === 'blob' ? 40 : 64)
      assert.throws(() => f.read(f.pin, f.sourceProof, ledger), /Route ledger/)
    })
    await t.test('a committed P/V application difference refuses even when the working tree is clean', () => {
      try {
        f.write('package.json', 'Synthetic different committed application\n'); f.git('add', 'package.json')
        f.git('-c', 'user.name=Source contract', '-c', 'user.email=source-contract@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Synthetic product difference')
        process.env.GITHUB_SHA = f.git('rev-parse', 'HEAD')
        assert.throws(() => f.read(), /Verifier altered a product application path/)
      } finally { f.git('reset', '--hard', f.verifier); f.prepare(); process.env.GITHUB_SHA = f.verifier }
    })
    assert.deepEqual(f.read(), f.expected, 'Negative cases must not alter the accepted source oracle')
  } finally {
    if (previous === undefined) delete process.env.GITHUB_SHA; else process.env.GITHUB_SHA = previous
    f.close()
  }
})
