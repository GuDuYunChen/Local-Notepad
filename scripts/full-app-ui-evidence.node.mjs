// Contract fixtures only. No pin, native page, Windows acceptance or installer is
// produced by these tests. All records below are deliberately synthetic inputs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { createFullAppReadOnlyDiagnostic } from './run-full-app-ui-installed.mjs'
import { ensureNavigationSidebar } from './full-app-ui-navigation.mjs'
import { projectsRoutes } from './full-app-ui-projects.mjs'
import { FULL_APP_GROUPS, FULL_APP_MATRIX, FULL_APP_PRODUCT_SOURCE_FILES, FULL_APP_RUNTIME_SOURCE_FILES, FULL_APP_VERIFIER_SOURCE_FILES, fullAppProductPageSources,
  validateFullAppUiLedger, validateFullAppLedgerSourceIdentity, validateFullAppUiEvidence, verifyFullAppUiFiles, validateNativeWindowResize,
  validateFullAppPrerequisites, validateFullAppInstalledReport, validateFullAppUiAggregate, validateFullAppFixtureFile, validateLocalSyncLabLifecycle, validateLocalSyncLabUi,
  COLLAPSED_SIDEBAR_EXPAND, validateCollapsedSidebarObservation, validateCollapsedSidebarFocus, verifyCollapsedSidebarRaster } from './full-app-ui-evidence.mjs'

const clone = value => structuredClone(value)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const fp = filename => ({ filename, bytes: 1600, sha256: '1'.repeat(64) })

// Exercise the actual nested command and PS wrapper, with synthetic process
// events and a controlled deadline. No Windows process or acceptance is made.
function readOnlyCommandHarness({ respond, spawnError, spawnEvent = true, saveError, killError } = {}) {
  const source = readFileSync(new URL('./run-full-app-ui-installed.mjs', import.meta.url), 'utf8')
  const start = source.indexOf('  const command = async '), end = source.indexOf('  const labBackendProcesses = async ')
  assert.ok(start > 0 && end > start)
  const report = { commands: [], complete: false, forceTerminated: false }, calls = [], kills = [], timers = [], waits = [], saved = [], liveCommands = new Set()
  let now = 0
  const close = (child, code = 0, signal = null) => { child.exitCode = code; child.emit('exit', code, signal); child.emit('close', code, signal) }
  const context = { assert, Buffer, createFullAppReadOnlyDiagnostic, report, liveCommands, scratch: 'C:\\owned-test', cleanEnvironment: {},
    performance: { now: () => now }, traceData() {},
    save() { saved.push(clone(report)); if (saveError) throw saveError },
    setTimeout(callback, ms) { const timer = { callback, ms, cleared: false }; timers.push(timer); return timer },
    clearTimeout(timer) { if (timer) timer.cleared = true },
    sleep: async ms => { waits.push(ms) },
    spawn(file, args, options) {
      if (spawnError) throw spawnError
      const child = new EventEmitter(); child.pid = 8123 + calls.length; child.exitCode = null
      child.stdout = new PassThrough(); child.stderr = new PassThrough()
      const call = { file, args, options, child }; calls.push(call)
      queueMicrotask(() => { if (spawnEvent) child.emit('spawn'); respond?.(call, { close, report }) })
      return child
    },
    spawnSync(file, args, options) {
      kills.push({ file, args: [...args], options: { ...options } })
      if (killError) throw killError
      close(calls.at(-1).child, 1); return { status: 0 }
    },
  }
  const methods = runInNewContext('(()=>{' + source.slice(start, end) + ';return {command,ps}})()', context)
  return { ...methods, report, calls, kills, timers, waits, saved, liveCommands, close,
    setNow: value => { now = value },
    deadline() { const timer = timers.at(-1); assert.equal(timer.cleared, false); now = timer.ms; timer.callback() } }
}
function readOnlyMarkers(call) {
  const script = Buffer.from(call.args[3], 'base64').toString('utf16le')
  return [...script.matchAll(/\[Console\]::Error\.WriteLine\('([^']+)'\)/g)].map(match => match[1])
}
const syntheticReadOnlyQuery = 'ConvertTo-Json -InputObject @() -Compress'

test('read-only diagnostics bind fresh invocations without changing JSON or installer command receipts', async () => {
  let invocation = 0
  const h = readOnlyCommandHarness({ respond(call, { close }) {
    for (const marker of readOnlyMarkers(call)) call.child.stderr.write(marker + '\r\n')
    call.child.stdout.write(JSON.stringify({ fresh: ++invocation })); close(call.child)
  } })
  assert.deepEqual(clone(await h.ps(syntheticReadOnlyQuery, 'registrations-before-install')), { fresh: 1 })
  assert.deepEqual(clone(await h.ps(syntheticReadOnlyQuery, 'shortcuts-before-install')), { fresh: 2 })
  assert.equal(h.calls.length, 2); assert.equal(h.kills.length, 0); assert.deepEqual(h.report.commands, [])
  assert.deepEqual(h.timers.map(timer => timer.ms), [20000, 20000])
  assert.notEqual(h.report.readOnlyCommands[0].nonce, h.report.readOnlyCommands[1].nonce)
  for (const receipt of h.report.readOnlyCommands) {
    assert.equal(receipt.jsonParsed, true); assert.equal(receipt.markerProtocolComplete, true)
    assert.deepEqual(receipt.markerPhases, ['powershell-ready', 'query-started', 'query-finished'])
    assert.equal(receipt.stages.find(stage => stage.stage === 'process-close').code, 0)
    assert.equal(receipt.error, undefined)
  }
})

test('ready/query markers, valid JSON and exit cannot replace close or reset the absolute deadline', async () => {
  const h = readOnlyCommandHarness({ respond(call) {
    for (const marker of readOnlyMarkers(call)) call.child.stderr.write(marker + '\n')
    call.child.stdout.write('[]'); call.child.exitCode = 0; call.child.emit('exit', 0, null)
  } })
  const pending = h.ps(syntheticReadOnlyQuery, 'registrations-before-install')
  let settled = false; pending.then(() => { settled = true }, () => { settled = true })
  await Promise.resolve(); await Promise.resolve()
  assert.equal(settled, false); assert.equal(h.timers.length, 1); assert.equal(h.timers[0].ms, 20000)
  const rejected = assert.rejects(pending, /Owned Full application UI command deadline/)
  h.deadline(); await rejected
  assert.equal(h.calls.length, 1); assert.equal(h.kills.length, 0); assert.equal(h.report.forceTerminated, false)
  assert.deepEqual(h.waits, []); assert.equal(h.report.readOnlyCommands[0].jsonParsed, false)
  assert.match(h.report.cleanupError, /did not confirm termination/)
  assert.equal(h.report.readOnlyCommands[0].stages.find(stage => stage.stage === 'command-deadline').elapsedMs, 20000)
})

test('missing or foreign markers cannot alter a real code-zero fresh JSON result', async () => {
  const h = readOnlyCommandHarness({ respond(call, { close }) {
    call.child.stderr.write('NOTEPAD_READ_ONLY:' + 'f'.repeat(32) + ':shortcuts-after-uninstall:powershell-ready\n')
    call.child.stdout.write('[]'); close(call.child)
  } })
  assert.deepEqual(clone(await h.ps(syntheticReadOnlyQuery, 'registrations-before-install')), [])
  const receipt = h.report.readOnlyCommands[0]
  assert.equal(receipt.markerProtocolComplete, false); assert.equal(receipt.ignoredMarkers, 1)
  assert.equal(receipt.jsonParsed, true); assert.equal(receipt.stages.some(stage => stage.stage === 'powershell-ready'), false)
})

test('real nonzero close still refuses complete markers and apparently valid JSON', async () => {
  const h = readOnlyCommandHarness({ respond(call, { close }) {
    for (const marker of readOnlyMarkers(call)) call.child.stderr.write(marker + '\n')
    call.child.stdout.write('[]'); close(call.child, 7)
  } })
  await assert.rejects(h.ps(syntheticReadOnlyQuery, 'registrations-before-install'))
  assert.equal(h.report.readOnlyCommands[0].jsonParsed, false)
  assert.equal(h.report.readOnlyCommands[0].stages.find(stage => stage.stage === 'process-close').code, 7)
  assert.equal(h.calls.length, 1); assert.equal(h.kills.length, 0)
})

test('fresh JSON parse failure stays a failure after code-zero close and complete markers', async () => {
  const h = readOnlyCommandHarness({ respond(call, { close }) {
    for (const marker of readOnlyMarkers(call)) call.child.stderr.write(marker + '\n')
    call.child.stdout.write('invalid-json'); close(call.child)
  } })
  await assert.rejects(h.ps(syntheticReadOnlyQuery, 'shortcuts-before-install'), error => error.name === 'SyntaxError')
  assert.equal(h.report.readOnlyCommands[0].error.phase, 'json-parse')
  assert.equal(h.report.readOnlyCommands[0].jsonParsed, false); assert.equal(h.calls.length, 1)
})

test('the original process error is retained and never retried', async () => {
  const original = Object.assign(new Error('synthetic spawn refusal'), { code: 'ENOENT' })
  const h = readOnlyCommandHarness({ spawnEvent: false, respond(call, { close }) { call.child.emit('error', original); close(call.child, -2) } })
  await assert.rejects(h.ps(syntheticReadOnlyQuery, 'registrations-before-install'), error => error === original)
  assert.equal(h.report.readOnlyCommands[0].error.phase, 'process-error')
  assert.equal(h.calls.length, 1); assert.equal(h.kills.length, 0)
  assert.equal(h.report.readOnlyCommands[0].stages.some(stage => stage.stage === 'process-spawned'), false)
})

test('a synchronous spawn refusal is recorded as dispatch, not JSON parsing', async () => {
  const original = new Error('synthetic synchronous spawn refusal'), h = readOnlyCommandHarness({ spawnError: original })
  await assert.rejects(h.ps(syntheticReadOnlyQuery, 'registrations-before-install'), error => error === original)
  assert.equal(h.report.readOnlyCommands[0].error.phase, 'command-dispatch')
  assert.equal(h.report.readOnlyCommands[0].pid, null); assert.equal(h.timers.length, 0)
})

test('diagnostic checkpoint and owned cleanup errors preserve the first deadline and attempted kill', async () => {
  const h = readOnlyCommandHarness({ saveError: new Error('synthetic diagnostic write failure'), killError: new Error('synthetic kill failure') })
  const pending = h.ps(syntheticReadOnlyQuery, 'registrations-before-install')
  const rejected = assert.rejects(pending, /Owned Full application UI command deadline/)
  h.deadline(); await rejected
  assert.equal(h.calls.length, 1); assert.equal(h.kills.length, 1); assert.deepEqual(h.waits, [3000])
  assert.equal(h.report.readOnlyCommands[0].error.messageSHA256, hash('Owned Full application UI command deadline'))
  assert.equal(h.report.readOnlyCommands[0].jsonParsed, false); assert.ok(h.report.cleanupError)
  const retained = clone(h.report.readOnlyCommands[0])
  h.calls[0].child.stderr.write(readOnlyMarkers(h.calls[0])[0] + '\n'); h.close(h.calls[0].child)
  assert.deepEqual(h.report.readOnlyCommands[0], retained, 'Late process activity cannot rewrite the completed refusal')
})

test('a checkpoint failure after a successful command remains the original rejection', async () => {
  const original = new Error('synthetic post-close checkpoint failure')
  const h = readOnlyCommandHarness({ saveError: original, respond(call, { close }) { call.child.stdout.write('[]'); close(call.child) } })
  await assert.rejects(h.ps(syntheticReadOnlyQuery, 'registrations-before-install'), error => error === original)
  assert.equal(h.report.readOnlyCommands[0].error.messageSHA256, hash(original.message))
  assert.equal(h.report.readOnlyCommands[0].jsonParsed, false); assert.equal(h.calls.length, 1)
  assert.equal(h.kills.length, 0)
})

test('marker parsing and diagnostic output remain bounded without retaining private text', () => {
  const nonce = 'a'.repeat(32), d = createFullAppReadOnlyDiagnostic('registrations-before-install', nonce)
  const prefix = 'NOTEPAD_READ_ONLY:' + nonce + ':registrations-before-install:'
  const bytes = Buffer.from('CREDENTIAL=synthetic-private-value'.repeat(10000) + '\n' + prefix + 'query-finished\n' + prefix + 'powershell-ready\n')
  d.data('stderr', bytes.subarray(0, bytes.length - 11), 1); d.data('stderr', bytes.subarray(bytes.length - 11), 2)
  d.data('stderr', Buffer.from(prefix + 'query-started\n' + prefix + 'query-finished\n'), 3)
  for (let index = 0; index < 100; index++) d.event('bounded-contract-event', index)
  d.finish(5)
  assert.equal(d.receipt.markerProtocolComplete, true); assert.equal(d.receipt.ignoredMarkers, 1)
  assert.ok(d.receipt.stages.length <= 12); assert.ok(JSON.stringify(d.receipt).length < 5000)
  assert.equal(JSON.stringify(d.receipt).includes('synthetic-private-value'), false)
  assert.equal(d.receipt.output.stderr.bytes, bytes.length + Buffer.byteLength(prefix + 'query-started\n' + prefix + 'query-finished\n'))
})

test('diagnostic additions leave the two labeled installer command receipts and budgets intact', async () => {
  const h = readOnlyCommandHarness({ respond(call, { close }) { call.child.stdout.write('original command output'); close(call.child) } })
  for (const label of ['additional-ui-install', 'additional-ui-uninstall']) await h.command('owned-installer.exe', [], { label, verbatim: true })
  assert.deepEqual(h.report.commands.map(command => command.label), ['additional-ui-install', 'additional-ui-uninstall'])
  assert.ok(h.report.commands.every(command => command.code === 0 && command.signal === null && command.timedOut === false))
  assert.equal(h.report.readOnlyCommands, undefined); assert.deepEqual(h.timers.map(timer => timer.ms), [90000, 90000])
})

const application = { executable: 'C:\\owned\\application\\记事本.exe', version: '4.249.3', packaged: true,
  executableSHA256: '2'.repeat(64), asarSHA256: '3'.repeat(64), backendSHA256: '4'.repeat(64) }
function ledgerFixture() {
  const routes = FULL_APP_GROUPS.map(group => ({ id: 'contract-' + group, title: 'Synthetic contract route',
    source: 'src/components/Contract' + group.replaceAll('-', '') + '.jsx', root: '.contract-' + group, requiredStates: ['ready', 'empty'] }))
  return { schemaVersion: 1, scope: 'installed-actual-app-page-matrix', productSource: { commit: 'a'.repeat(40), tree: '9'.repeat(40), dirty: false }, matrix: clone(FULL_APP_MATRIX),
    groups: Object.fromEntries(FULL_APP_GROUPS.map((group, index) => [group, { routes: [routes[index]] }])),
    sourceCoverage: routes.map(route => ({ file: route.source, routeIds: [route.id], classification: 'actual-route', reason: 'Synthetic validator contract only', blob: 'e'.repeat(40), bytes: 123, sha256: '6'.repeat(64) })),
    openCoverage: [] }
}
function popupObservation() {
  const rect = { left: 10, top: 40, right: 210, bottom: 120, width: 200, height: 80 }
  return { inputId: 'owned-select', expanded: true, optionsAvailable: true, value: 'a',
    options: [{ value: 'a', disabled: false }, { value: 'b', disabled: false }],
    popup: { listId: 'owned-select_list', optionId: 'owned-select_list_0', ready: true, visible: true, inViewport: true,
      ownedHit: true, paintFrames: 2, root: { ...rect }, content: { ...rect }, item: { ...rect, bottom: 80, height: 40 },
      ancestors: [{ display: 'block', visibility: 'visible', opacity: '1' }] } }
}
function uiFixture(group = 'projects', ledger = ledgerFixture()) {
  const route = ledger.groups[group].routes[0]
  const ui = { schemaVersion: 1, scope: ledger.scope, group, complete: true, matrix: clone(ledger.matrix), routes: clone(ledger.groups[group].routes),
    setup: { noteIDs: ['contract-protected-note'] }, scenes: [], focus: [], popups: [], externalRequests: [], forbiddenRequests: [], runtimeErrors: [], notesUnchanged: true, syncSettingsUnchanged: true }
  for (const matrix of FULL_APP_MATRIX) {
    const suffix = group + '-' + matrix.theme + '-' + matrix.viewport.width
    for (const stateId of route.requiredStates) {
      const image = fp(suffix + '-' + stateId + '.png')
      ui.scenes.push({ group, routeId: route.id, stateId, ...clone(matrix), requested: clone(matrix.viewport), nativeWindow: true,
        devicePixelRatio: 1, root: route.root, complete: true,
        coverageMode: 'route-controls', controlCoverage: { renderedCount: stateId === 'empty' ? 0 : 1, observedCount: stateId === 'empty' ? 0 : 1, unobserved: [] },
        controls: stateId === 'empty' ? [] : [{ selector: '#owned-select', kind: 'select', layout: 'action', size: 'middle',
          expectedHeight: 40, left: 10, top: 40, height: 40, width: 200, visible: true, inViewport: true, hit: true, disabled: false, nativeType: null, classification: 'shared', image: image.filename }],
        geometry: { valid: true, failures: [] }, anchors: [{ selector: 'h2', visible: true, inViewport: true, hit: true, left: 10, top: 5, width: 200, height: 30, image: image.filename }],
        overflow: { document: 0, root: 0, allowed: [] }, image, images: [clone(image)] })
      const scene = ui.scenes.at(-1)
      scene.scrollCoverage = []
      scene.rawSamples = ['before-capture', 'after-capture'].map(phase => ({ root: scene.root,
        rootBounds: { left: 0, top: 0, right: scene.viewport.width, bottom: 200, width: scene.viewport.width, height: 200 },
        viewport: clone(scene.viewport), theme: scene.theme, devicePixelRatio: 1, anchors: clone(scene.anchors),
        controls: scene.controls.map(control => ({ ...control, selectedForProbe: true })), scrollAreas: [], phase, image: image.filename }))
    }
    ui.focus.push({ routeId: route.id, stateId: 'ready', ...clone(matrix), selector: '#owned-select', focused: true,
      focusVisible: true, inViewport: true, hit: true, trustedTab: true, outlines: [{ owner: 'root', width: 2, color: 'rgb(112, 87, 217)' }], shadows: [] })
    const before = popupObservation(), image = fp(suffix + '-popup.png')
    ui.popups.push({ routeId: route.id, stateId: 'ready', ...clone(matrix), selector: '#owned-select', interactionMode: 'selection', beforeValue: 'a', afterValue: 'b',
      pointerCommitted: true, keyboardCommitted: true, escapeClosed: true, repeatClosed: true, focusReturned: true, trustedPointer: true, trustedKeyboard: true,
      popup: clone(before.popup), image, capture: { complete: true, filename: image.filename, before, after: clone(before), image: clone(image) } })
  }
  return ui
}
// Deliberately synthetic contracts for the repaired sidebar only.
function sidebarObservation(matrix, left = 6, top = 400) {
  const box = { left, top, right: left + 40, bottom: top + 40, width: 40, height: 40 }
  const content = { bounds: { left: left + 16, top: top + 10, right: left + 24, bottom: top + 30, width: 8, height: 20 }, painted: true, text: '›', fontSize: '16px' }
  const port = { left: 0, top: 0, width: matrix.viewport.width, height: matrix.viewport.height }
  const ringSamples = ['left', 'right', 'top', 'bottom'].flatMap(side => [1 / 3, 1 / 2, 2 / 3].map(fraction => {
    const vertical = side === 'left' || side === 'right'
    return { side, fraction, x: vertical ? box[side] + (side === 'left' ? -3 : 3) : box.left + box.width * fraction,
      y: vertical ? box.top + box.height * fraction : box[side] + (side === 'top' ? -3 : 3),
      topElement: { tag: 'DIV', id: null, className: 'workspace-sidebar-bottom', relation: 'ancestor' }, hitWithinOwner: true }
  }))
  return { selector: COLLAPSED_SIDEBAR_EXPAND, theme: matrix.theme, viewport: clone(matrix.viewport), focused: true, focusVisible: true, inViewport: true, hit: true,
    outlines: [{ owner: 'root', width: 2, color: 'rgb(112, 87, 217)' }], shadows: [],
    clippingAncestors: [{ tag: 'HTML', id: null, clientPort: port, appliedOverflowX: 'hidden', appliedOverflowY: 'hidden' }],
    sidebarIcon: { collapsed: true, tag: 'BUTTON', disabled: false, layout: 'icon', size: 'middle', controlBounds: box,
      viewportBounds: { ...port, right: port.width, bottom: port.height }, iconCount: 1, glyphCount: 1, icon: clone(content), glyph: clone(content),
      outline: { width: 2, offset: 2, color: 'rgb(112, 87, 217)' },
      outlineBounds: { left: left - 4, top: top - 4, right: left + 44, bottom: top + 44, width: 48, height: 48 },
      ringSamples, pointerTransparentOverlaps: [], scrollPositions: [{ tag: 'ASIDE', id: null, left: 0, top: 0 }, { tag: 'HTML', id: null, left: 0, top: 0 }] } }
}
function sidebarFocusFixture(matrix) {
  const sample = sidebarObservation(matrix), beforeTab = clone(sample)
  beforeTab.focused = false; beforeTab.focusVisible = false; beforeTab.outlines = []
  return { ...sample, routeId: 'nav-sidebar', stateId: 'collapsed', trustedTab: true,
    events: [{ type: 'keydown', key: 'Tab', trusted: true }], beforeTab }
}
function sidebarUiFixture() {
  const ledger = ledgerFixture(), ui = uiFixture('editor', ledger), oldRoute = ledger.groups.editor.routes[0]
  oldRoute.id = 'nav-sidebar'; oldRoute.source = 'src/components/WorkspaceSidebar.jsx'; oldRoute.root = '.workspace-sidebar'; oldRoute.requiredStates = ['expanded', 'collapsed']
  const coverage = ledger.sourceCoverage.find(entry => entry.routeIds.includes('contract-editor'))
  coverage.file = oldRoute.source; coverage.routeIds = ['nav-sidebar']
  ui.routes = clone(ledger.groups.editor.routes)
  for (const item of [...ui.scenes, ...ui.focus, ...ui.popups]) { item.routeId = 'nav-sidebar'; item.stateId = item.stateId === 'ready' ? 'expanded' : 'collapsed' }
  for (const scene of ui.scenes) {
    scene.root = oldRoute.root
    for (const sample of scene.rawSamples) sample.root = oldRoute.root
    if (scene.stateId !== 'collapsed') continue
    const observation = sidebarObservation(scene)
    scene.controls = [{ selector: COLLAPSED_SIDEBAR_EXPAND, fieldSelector: COLLAPSED_SIDEBAR_EXPAND, accessibleName: '展开侧边栏', kind: 'button', classification: 'shared', layout: 'icon', size: 'middle', expectedHeight: null, disabled: false, ...clone(observation.sidebarIcon.controlBounds), visible: true, inViewport: true, hit: true, image: scene.image.filename }]
    scene.controlCoverage = { renderedCount: 1, observedCount: 1, unobserved: [] }
    scene.anchors = [{ selector: COLLAPSED_SIDEBAR_EXPAND, ...clone(observation.sidebarIcon.controlBounds), visible: true, inViewport: true, hit: true, image: scene.image.filename }]
    for (const sample of scene.rawSamples) { sample.controls = clone(scene.controls); sample.anchors = clone(scene.anchors); sample.sidebarFocus = clone(observation) }
    ui.focus.push(sidebarFocusFixture(scene))
  }
  return { ledger, ui }
}

test('collapsed sidebar requires a separate real focus receipt and PNG boundary observations in all six matrices', () => {
  const { ledger, ui } = sidebarUiFixture()
  assert.equal(validateFullAppUiEvidence(ui, ledger), ui)
  assert.equal(ui.scenes.length, 12)
  for (const matrix of FULL_APP_MATRIX) assert.equal(validateCollapsedSidebarFocus(sidebarFocusFixture(matrix), matrix).stateId, 'collapsed')
})
test('expanded focus cannot stand in for a missing collapsed expand-button keyboard proof', () => {
  const { ledger, ui } = sidebarUiFixture()
  ui.focus = ui.focus.filter(item => item.stateId === 'expanded')
  assert.throws(() => validateFullAppUiEvidence(ui, ledger), /Collapsed sidebar needs its own exact/)
})
test('collapsed sidebar refuses missing matrix entries, duplicate records, wrong targets and untrusted focus', () => {
  for (const mutate of [
    ui => { ui.focus.splice(ui.focus.findIndex(item => item.stateId === 'collapsed'), 1) },
    ui => { ui.focus.push(clone(ui.focus.find(item => item.stateId === 'collapsed'))) },
    ui => { ui.focus.find(item => item.stateId === 'collapsed').selector = '.different-control' },
    ui => { ui.focus.find(item => item.stateId === 'collapsed').events[0].trusted = false },
    ui => { ui.focus.find(item => item.stateId === 'collapsed').beforeTab = undefined },
    ui => { ui.focus.find(item => item.stateId === 'collapsed').beforeTab.sidebarIcon.scrollPositions[0].top = 10 },
  ]) { const { ledger, ui } = sidebarUiFixture(); mutate(ui); assert.throws(() => validateFullAppUiEvidence(ui, ledger)) }
})
test('a collapsed screenshot must retain actual focus and outer-ring proof on both sides of its capture', () => {
  for (const phase of ['before-capture', 'after-capture']) for (const mutate of [
    sample => { delete sample.sidebarFocus }, sample => { sample.sidebarFocus.focused = false },
    sample => { sample.sidebarFocus.focusVisible = false }, sample => { sample.sidebarFocus.sidebarIcon.scrollPositions[0].top = 1 },
    sample => { sample.sidebarFocus.sidebarIcon.ringSamples[0].hitWithinOwner = false },
  ]) {
    const { ledger, ui } = sidebarUiFixture(), scene = ui.scenes.find(item => item.stateId === 'collapsed')
    mutate(scene.rawSamples.find(item => item.phase === phase)); assert.throws(() => validateFullAppUiEvidence(ui, ledger))
  }
})
test('border-box visibility cannot hide outer focus clipping at viewport or ancestor edges', () => {
  const matrix = FULL_APP_MATRIX[0]
  for (const value of [sidebarObservation(matrix, 2), sidebarObservation(matrix, 6, 413)]) {
    assert.equal(value.inViewport, true); assert.equal(value.hit, true)
    assert.throws(() => validateCollapsedSidebarObservation(value, matrix), /focus ring leaves/)
  }
  for (const axis of ['X', 'Y']) {
    const value = sidebarObservation(matrix)
    value.clippingAncestors[0].clientPort = { left: 4, top: 398, width: 44, height: 44 }
    value.clippingAncestors[0].appliedOverflowX = axis === 'X' ? 'hidden' : 'visible'
    value.clippingAncestors[0].appliedOverflowY = axis === 'Y' ? 'hidden' : 'visible'
    assert.throws(() => validateCollapsedSidebarObservation(value, matrix), /focus ring is clipped/)
  }
})
test('sidebar focus refuses inconsistent hit records, displaced sample points and lost icon density', () => {
  const matrix = FULL_APP_MATRIX[0]
  for (const mutate of [
    value => { value.sidebarIcon.ringSamples[0].topElement.relation = 'foreign' },
    value => { value.sidebarIcon.ringSamples[0].x = value.sidebarIcon.controlBounds.left + 20 },
    value => { value.sidebarIcon.ringSamples.pop() },
    value => { delete value.sidebarIcon.pointerTransparentOverlaps },
    value => { value.sidebarIcon.icon.bounds.width = 0 },
    value => { value.sidebarIcon.icon.bounds.left += 2; value.sidebarIcon.icon.bounds.right += 2; value.sidebarIcon.glyph.bounds.left += 2; value.sidebarIcon.glyph.bounds.right += 2 },
    value => { value.sidebarIcon.glyph.painted = false },
    value => { value.sidebarIcon.glyph.text = '' },
    value => { value.sidebarIcon.size = 'small' },
    value => { value.sidebarIcon.controlBounds.width = 38; value.sidebarIcon.controlBounds.right -= 2 },
    value => { value.sidebarIcon.outline.offset = 0 },
  ]) { const value = sidebarObservation(matrix); mutate(value); assert.throws(() => validateCollapsedSidebarObservation(value, matrix)) }
})

function resizeFixture(viewport = { width: 704, height: 455 }) {
  const request = { protocol: 1, operation: 'resize-owned-client', pid: 100, handle: 200, executable: application.executable,
    width: viewport.width, height: viewport.height, devicePixelRatio: 1, beforeViewport: clone(viewport) }
  const observation = { handle: request.handle, pid: request.pid, image: request.executable, visible: true, windowClass: 'Chrome_WidgetWin_1',
    client: { width: viewport.width, height: viewport.height }, outer: { width: viewport.width + 16, height: viewport.height + 65 } }
  return { request, receipt: { protocol: 1, operation: request.operation, complete: true, pid: request.pid, handle: request.handle,
    requested: clone(viewport), devicePixelRatio: 1, beforeViewport: clone(viewport), viewportInsets: { width: 0, height: 0 },
    physicalRequested: clone(viewport), nativeClientRequested: clone(viewport), before: clone(observation), attempts: [clone(observation)], after: clone(observation) } }
}
function installedFixture(group = 'projects', ledger = ledgerFixture()) {
  const runner = { runID: '1000', runAttempt: '1', job: 'full-application-ui', group, machine: 'SYNTHETIC-CONTRACT-MACHINE' }
  const defaultSnapshot = { exists: false, files: 0, bytes: 0, sha256: hash('[]') }
  const report = { schemaVersion: 1, scope: ledger.scope + '-group', group, version: '4.249.3', productCommit: 'a'.repeat(40), productTree: '9'.repeat(40), verifierCommit: 'b'.repeat(40),
    platform: 'win32', runnerEnvironment: 'github-hosted', complete: true, cleanupComplete: true, syntheticData: true, realBackend: true,
    backendDataVerified: true, backendStopped: true, uninstalled: true, bridgeOverridden: false, timerAccelerated: false, emulatedViewport: false, forceTerminated: false,
    runtimeErrors: [], pid: 100, runner, installer: { version: '4.249.3', bytes: 123, sha256: '5'.repeat(64) }, ledger: { ...fp('full-app-ui-routes.json'), canonicalization: 'git-LF' },
    dataIsolation: { ownedRoot: 'C:\\owned\\synthetic-job', baselineScope: 'this-matrix-job-only', baselineOwner: [runner.runID, runner.runAttempt, runner.job, group].join(':'),
      defaultBefore: clone(defaultSnapshot), defaultAfter: clone(defaultSnapshot), defaultUnchanged: true },
    originalInstallation: { allOriginalGatesPassed: true, reportsUnchanged: true, application: clone(application), report: fp('installation.json'),
      accepted: fp('reading-mode-installation-accepted.json'), sourceProof: fp('local-import-verifier-source.json') },
    originalThreePages: { complete: true, reportsUnchanged: true, sameProductAndInstalledBytes: true, scenes: 12,
      report: fp('ui-screens-installed.json'), accepted: fp('ui-screens-installed-accepted.json') },
    fixtureInputs: [], fixtureInputsVerified: true,
    app: clone(application), exit: { pid: 100, nativeClose: true, code: 0, signal: null }, windowHelper: { stoppedCleanly: true },
    commands: ['additional-ui-install', 'additional-ui-uninstall'].map(label => ({ label, code: 0, signal: null, timedOut: false })),
    windowSizes: [{ viewport: { width: 1280, height: 800 } }, ...FULL_APP_MATRIX].map(({ viewport }, index) => ({ requested: clone(viewport), viewport: clone(viewport), nativeWindow: true, devicePixelRatio: 1,
      phase: index === 0 ? 'setup' : 'matrix', pid: 100, handle: 200, native: resizeFixture(viewport).receipt })),
    resizeCommands: [{ complete: true, phase: 'setup' }, ...FULL_APP_MATRIX.map(() => ({ complete: true, phase: 'matrix' }))],
    sourceFiles: { productCommit: 'a'.repeat(40), productTree: '9'.repeat(40),
      productPaths: Object.fromEntries(['src', 'electron', 'server', 'package.json', 'package-lock.json', 'vite.config.js'].map(file => [file, '8'.repeat(40)])),
      verifierCommit: 'b'.repeat(40), product: Object.fromEntries(FULL_APP_PRODUCT_SOURCE_FILES.map(file => [file, 'c'.repeat(40)])),
      runtime: Object.fromEntries(FULL_APP_RUNTIME_SOURCE_FILES.map(file => [file, '7'.repeat(40)])),
      actualPageDetails: Object.fromEntries(ledger.sourceCoverage.map(entry => [entry.file, { blob: entry.blob, bytes: entry.bytes, sha256: entry.sha256 }])),
      verifier: Object.fromEntries(FULL_APP_VERIFIER_SOURCE_FILES.map(file => [file, 'd'.repeat(40)])), actualPages: Object.fromEntries(fullAppProductPageSources(ledger).map(file => [file, 'e'.repeat(40)])) },
    fullAppUi: uiFixture(group, ledger) }
  if (group === 'local-sync-lab') addLocalLabFixture(report)
  return report
}
function addLocalLabFixture(report) {
  const int = value => ({ integer: String(value) }), dataDir = path.win32.join(report.dataIsolation.ownedRoot, 'data')
  Object.assign(report.dataIsolation, { data: dataDir, profile: path.win32.join(report.dataIsolation.ownedRoot, 'profile') })
  const files = Array.from({ length: 21 }, (_, index) => ({ id: 'contract-lab-note-' + index, title: 'Synthetic source ' + index,
    content: 'owned contract body ' + index, created_at: 1, updated_at: 2, is_folder: false, parent_id: '', sort_order: index, is_deleted: false, deleted_at: 0, is_pinned: false }))
  const record = file => JSON.stringify({ format: 'local-notepad-sync-record', version: 1, kind: 'file', id: file.id, state: 'present', file })
  const records = [], rows = files.map((file, index) => {
    const local = record(file), remote = record({ ...file, content: file.content + ' remote' })
    records.push({ itemID: file.id, local: hash(local), remote: hash(remote) })
    return { id: 'contract-open-' + index, item_id: file.id, base_hash: '', local_hash: hash(local), remote_hash: hash(remote),
      local_record: local, remote_record: remote, created_at: int(index + 1), status: 'open', resolution: '', resolved_at: int(0) }
  })
  rows.push(...Array.from({ length: 26 }, (_, index) => ({ ...clone(rows[index % 21]), id: 'contract-history-' + index,
    status: index % 2 ? 'superseded' : 'resolved', resolution: index % 2 ? '' : 'local', resolved_at: int(100 + index) })))
  const settingsBefore = { id: int(1), theme: 'light', editor_opts: '', sync_enabled: int(0), sync_auto_enabled: int(0),
    sync_provider: '', sync_endpoint: '', sync_username: '', sync_password: '', sync_interval_minutes: int(5) }
  const before = { schemaVersion: 14, database: path.win32.join(dataDir, 'data.db'), uploads: { exists: false, entries: [] },
    remote: { path: path.win32.join(dataDir, 'sync-lab-remote'), exists: false }, logical: { schema: [], tables: [
      { name: 'files', columns: [], rows: clone(files) }, { name: 'settings', columns: [], rows: [clone(settingsBefore)] },
      { name: 'sync_conflicts', columns: [], rows: [] }, { name: 'schema_migrations', columns: [], rows: Array.from({ length: 14 }, (_, index) => ({ version: int(index + 1), applied_at: int(1) })) },
    ] } }
  const after = clone(before)
  Object.assign(after.logical.tables.find(table => table.name === 'settings').rows[0], { sync_enabled: int(1), sync_provider: 'local-lab' })
  after.logical.tables.find(table => table.name === 'sync_conflicts').rows = rows
  const backendExecutable = path.win32.join(path.win32.dirname(report.app.executable), 'resources/bin/notepad-server.exe')
  const bootstrapBackend = { pid: 91, parentPid: 90, executable: backendExecutable, createdAt: '2026-11-09T00:00:00.0000000Z', source: 'Win32_Process' }
  const restartedBackend = { ...clone(bootstrapBackend), pid: 101, parentPid: report.pid, createdAt: '2026-11-09T00:01:00.0000000Z' }
  const backendExit = process => ({ pid: process.pid, source: 'Win32_Process', processes: [], portClosed: true, complete: true })
  const bootstrapClosed = { appExit: { pid: 90, code: 0, signal: null, nativeClose: true, window: { pid: 90, image: report.app.executable }, closeRequest: { operation: 'close' },
    backendExit: backendExit(bootstrapBackend) }, backendStopped: true, portClosed: true, backendProcess: clone(bootstrapBackend), backendProcessExited: true }
  report.exit.backendExit = backendExit(restartedBackend)
  report.localSyncLabSeed = { schemaVersion: 1, complete: true, noteIDs: files.map(file => file.id), files, records,
    expectedCounts: { notes: 21, open: 21, history: 26 }, bootstrapClosed: clone(bootstrapClosed), settingsBefore,
    before, after, seedDigest: hash(JSON.stringify({ after, records })) }
  report.localSyncLabLifecycle = { schemaVersion: 1, complete: true, seededWhileStopped: true, logicalUnchanged: true,
    bootstrap: { pid: 90, app: clone(report.app), dataDir, profile: report.dataIsolation.profile, backendDataVerified: true, backendProcess: clone(bootstrapBackend), noteCount: 21, closed: bootstrapClosed },
    restarted: { pid: report.pid, app: clone(report.app), dataDir, profile: report.dataIsolation.profile, backendDataVerified: true, backendProcess: clone(restartedBackend) },
    after: clone(after), finalExit: clone(report.exit) }
  report.fullAppUi.setup.noteIDs = [...report.localSyncLabSeed.noteIDs]
  const settings = { theme: 'light', sync_enabled: true, sync_provider: 'local-lab', sync_auto_enabled: false, sync_endpoint: '', sync_username: '', sync_password_set: false }
  Object.assign(report.fullAppUi.setup, { notesBeforeSHA256: hash(JSON.stringify(files)), localSyncLab: { settings } })
  Object.assign(report.fullAppUi, { notesAfterSHA256: hash(JSON.stringify(files)), syncBeforeSHA256: hash(JSON.stringify(settings)), syncAfterSHA256: hash(JSON.stringify(settings)) })
  const plans = FULL_APP_MATRIX.map((matrix, index) => {
    const response = { uploads: 21, downloads: 0, conflicts: 0, noops: 0, store_id: '', revision: '', generation: 0, needs_init: true,
      items: records.map(item => ({ id: item.itemID, action: 'upload', base_hash: '', remote_hash: '', local_hash: item.local })) }
    const responseText = JSON.stringify({ code: 0, data: response })
    return { requestId: 'contract-plan-' + index, kind: 'plan', method: 'POST', pathname: '/api/sync/plan', search: '', body: '{}', complete: true,
      response, responseText, responseBytes: Buffer.byteLength(responseText), responseSHA256: hash(responseText),
      snapshot: { source: 'preview', stale: false, detailState: 'complete', needsInit: true, generation: 0,
        counts: { uploads: 21, downloads: 0, conflicts: 0, noops: 0 }, items: records.map(item => ({ id: item.itemID, action: 'upload' })) } }
  })
  report.fullAppUi.events = FULL_APP_MATRIX.map((matrix, index) => ({ type: 'click', buttonText: '预演同步', trusted: true, time: index + 1 }))
  report.fullAppUi.localSyncLab = { seedDigest: report.localSyncLabSeed.seedDigest, initialTheme: 'light', themeRestored: true,
    logicalSnapshotRequiredAfterNormalExit: true, noSyncExecution: true, requests: clone(plans), allowedPlanRequests: plans,
    trustedPreviewClicks: clone(report.fullAppUi.events), viewReceipts: FULL_APP_MATRIX.map((matrix, index) => ({ ...clone(matrix), planRequestId: plans[index].requestId,
      openConflictsUnchanged: true, historyRead: 26, previewOnly: true, choiceCancelled: true, resolveCalled: false })) }
}
function prerequisitesFixture() {
  const pin = { product: 'a'.repeat(40), current: { version: '4.249.3', bytes: 123, sha256: '5'.repeat(64) }, previous: { version: '4.232.0', bytes: 456, sha256: '6'.repeat(64) } }
  const identity = { productCommit: pin.product, verifierCommit: 'b'.repeat(40) }
  return { pin, verifierCommit: identity.verifierCommit, runID: '1000', runAttempt: '1',
    original: { ...identity, complete: true, cleanupComplete: true, forceTerminated: false, installers: { current: pin.current, previous: pin.previous },
      appExits: Array(6).fill({ code: 0 }), dataComparisons: Array(6).fill({ equal: true }), checks: ['synthetic-original-check'], localExportRun: { application } },
    accepted: { ...identity, complete: true, screenshotsVerified: true, installationChecks: ['synthetic-original-check'], installer: pin.current },
    sourceProof: { ...identity, productionModified: false },
    preparation: { scope: 'installer-preparation-contracts-only', nativeLifecycleExecuted: false, verifierCommit: identity.verifierCommit,
      runID: '1000', runAttempt: '1', job: 'install-upgrade-uninstall', platform: 'win32' },
    threeReport: { ...identity, scope: 'installed-ui-screens', complete: true, cleanupComplete: true, forceTerminated: false,
      dataIsolation: { defaultUnchanged: true }, originalInstallation: { reportsUnchanged: true }, bridgeOverridden: false, timerAccelerated: false,
      emulatedViewport: false, realBackend: true, syntheticData: true, runtimeErrors: [], installer: pin.current, app: clone(application), uiScreens: { complete: true, scenes: Array(12).fill({}) } },
    threeAccepted: { ...identity, complete: true, originalLifecyclePreserved: true, sameOriginallyAcceptedInstalledBytes: true,
      normalNativeExit: true, cleanupComplete: true, defaultDataUnchanged: true, currentInstaller: pin.current, report: fp('ui-screens-installed.json') },
    threeReportFingerprint: fp('ui-screens-installed.json') }
}

test('complete declared group evidence is accepted without mutating its ledger or observations', () => {
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), before = JSON.stringify({ ledger, ui })
  validateFullAppUiEvidence(ui, ledger); assert.equal(JSON.stringify({ ledger, ui }), before)
})
test('route, state, theme and all three exact native dimensions are independently required', () => {
  const mutations = [ui => ui.scenes.pop(), ui => { ui.scenes[1] = clone(ui.scenes[0]) }, ui => { ui.scenes[0].stateId = 'invented' },
    ui => { ui.scenes[0].viewport.width = 760; ui.scenes[0].requested.width = 760 }, ui => { ui.scenes[0].theme = 'system' },
    ui => { ui.routes[0].requiredStates.pop() }, ui => { ui.matrix.pop() }, ui => { ui.scenes[0].nativeWindow = false }]
  for (const mutate of mutations) { const ui = uiFixture(); mutate(ui); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture())) }
})
test('an empty or duplicate route ledger cannot accept a zero-page run', () => {
  for (const mutate of [l => { l.groups.projects.routes = [] }, l => { l.groups.settings.routes[0] = clone(l.groups.projects.routes[0]) },
    l => { l.sourceCoverage[1].routeIds = [] }, l => { l.matrix.pop() }]) {
    const ledger = ledgerFixture(); mutate(ledger); assert.throws(() => validateFullAppUiLedger(ledger))
  }
})
test('a portal state uses its exact reviewed root and cannot redefine the route at runtime', () => {
  const ledger = ledgerFixture(), route = ledger.groups.projects.routes[0]
  route.stateRoots = { empty: '.actual-confirmation-portal' }
  const ui = uiFixture('projects', ledger)
  for (const scene of ui.scenes) if (scene.stateId === 'empty') { scene.root = route.stateRoots.empty; for (const raw of scene.rawSamples) raw.root = scene.root }
  validateFullAppUiEvidence(ui, ledger)
  const changed = clone(ui); changed.scenes[1].root = '.unreviewed-overlay'
  assert.throws(() => validateFullAppUiEvidence(changed, ledger))
  for (const stateRoots of [{ undeclared: '.portal' }, { empty: '' }, [], null]) {
    const altered = clone(ledger); altered.groups.projects.routes[0].stateRoots = stateRoots
    assert.throws(() => validateFullAppUiLedger(altered))
  }
})
test('the real storyline diagnostics state keeps its separate visible owner without weakening other roots', () => {
  const route = projectsRoutes.find(item => item.id === 'projects-storylines')
  assert.ok(route, 'The original storyline route must remain registered')
  assert.deepEqual(route.requiredStates, ['selected-track', 'lifecycle', 'diagnostics'])
  assert.equal(route.root, '.project-storyline-system')
  assert.deepEqual(route.stateRoots, { diagnostics: '.project-storyline-diagnostics' })
  const productSource = readFileSync(path.join('src', 'components', 'ProjectStructurePanel.jsx'), 'utf8')
  assert.match(productSource, /<section className="project-storyline-system"/)
  assert.match(productSource, /<section className="project-storyline-diagnostics"/)
  assert.match(productSource, /aria-label="剧情线交叉与节奏诊断"/)
  const rootFor = state => route.stateRoots?.[state] || route.root
  assert.equal(rootFor('selected-track'), '.project-storyline-system')
  assert.equal(rootFor('lifecycle'), '.project-storyline-system')
  assert.equal(rootFor('diagnostics'), '.project-storyline-diagnostics')
})

test('ordinary fields cannot impersonate an undeclared editor semantic exception', () => {
  const ledger = ledgerFixture(), route = ledger.groups.projects.routes[0]
  const exception = { selector: '.actual-editor-body', source: route.source, reason: 'The real editor owns this multiline serialized body surface' }
  route.editorExceptions = [exception]
  const ui = uiFixture('projects', ledger), control = ui.scenes[0].controls[0]
  Object.assign(control, { kind: 'textarea', nativeType: 'textarea', classification: 'editor', semanticException: clone(exception), expectedHeight: null, height: 160 })
  for (const sample of ui.scenes[0].rawSamples) Object.assign(sample.controls[0], control)
  validateFullAppUiEvidence(ui, ledger)
  for (const mutate of [c => { delete c.semanticException }, c => { c.semanticException.selector = '.ordinary-input' },
    c => { c.semanticException.source = 'src/components/Other.jsx' }, c => { c.semanticException.reason = 'unreviewed' },
    c => { c.classification = 'content' }]) {
    const changed = clone(ui); mutate(changed.scenes[0].controls[0]); assert.throws(() => validateFullAppUiEvidence(changed, ledger))
  }
  for (const entries of [['.actual-editor-body'], [{ selector: '.actual-editor-body', reason: 'no source' }], [exception, exception]]) {
    const changed = clone(ledger); changed.groups.projects.routes[0].editorExceptions = entries
    assert.throws(() => validateFullAppUiLedger(changed))
  }
})
test('visible actual geometry and current product token heights are mandatory', () => {
  for (const mutate of [c => { c.height = 32; c.expectedHeight = 32 }, c => { c.hit = false }, c => { c.inViewport = false },
    c => { c.width = 0 }, c => { c.classification = 'native'; c.nativeType = 'text' }, c => { c.size = 'unknown' }]) {
    const ui = uiFixture(); mutate(ui.scenes[0].controls[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  for (const height of [28, 40, 44]) {
    const ui = uiFixture(), control = ui.scenes[0].controls[0]
    control.size = ({ 28: 'small', 40: 'middle', 44: 'large' })[height]; control.height = height; control.expectedHeight = height
    for (const sample of ui.scenes[0].rawSamples) Object.assign(sample.controls[0], control)
    validateFullAppUiEvidence(ui, ledgerFixture())
  }
})
test('unreachable anchors, root overflow and missing screenshot records refuse acceptance', () => {
  for (const mutate of [s => { s.anchors = [] }, s => { s.anchors[0].hit = false }, s => { s.overflow.document = 5 },
    s => { s.overflow.root = 20 }, s => { s.images = [] }, s => { s.image.sha256 = 'f'.repeat(64) }]) {
    const ui = uiFixture(); mutate(ui.scenes[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
})
test('real keyboard focus requires one root outline and no duplicate glow', () => {
  for (const mutate of [f => { f.focused = false }, f => { f.focusVisible = false }, f => { f.outlines = [] },
    f => { f.outlines.push(clone(f.outlines[0])) }, f => { f.outlines[0].owner = 'inner' }, f => { f.shadows = ['glow'] },
    f => { f.stateId = 'unrecorded' }, f => { f.trustedTab = false }]) {
    const ui = uiFixture(); mutate(ui.focus[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  const ui = uiFixture(); ui.focus.shift(); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
})
test('transparent, unpainted, foreign or changing popup samples cannot validate a screenshot', () => {
  for (const mutate of [p => { p.capture.before.popup.paintFrames = 0 }, p => { p.capture.before.popup.ancestors[0].opacity = '0' },
    p => { p.capture.after.inputId = 'foreign' }, p => { p.capture.after.value = 'b' }, p => { p.capture.after.options.pop() },
    p => { p.capture.before.popup.ownedHit = false }, p => { p.capture.complete = false }, p => { p.capture.image.sha256 = 'e'.repeat(64) }]) {
    const ui = uiFixture(); mutate(ui.popups[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
})
test('pointer, repeated click, keyboard commitment and Escape remain distinct popup requirements', () => {
  for (const key of ['pointerCommitted', 'keyboardCommitted', 'escapeClosed', 'repeatClosed', 'focusReturned', 'trustedPointer', 'trustedKeyboard']) {
    const ui = uiFixture(); ui.popups[0][key] = false; assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  const ui = uiFixture(); ui.popups.shift(); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
})
test('read-only popup previews require real opening and closing without committing or changing the displayed value', () => {
  const preview = () => {
    const ui = uiFixture()
    for (const popup of ui.popups) {
      popup.interactionMode = 'preview'; popup.afterValue = popup.beforeValue
      delete popup.pointerCommitted; delete popup.keyboardCommitted
      popup.pointerOpened = true; popup.keyboardOpened = true
    }
    return ui
  }
  validateFullAppUiEvidence(preview(), ledgerFixture())
  for (const mutate of [p => { p.interactionMode = 'unknown' }, p => { delete p.interactionMode },
    p => { p.pointerOpened = false }, p => { p.keyboardOpened = false }, p => { p.afterValue = 'changed' },
    p => { p.pointerCommitted = true }, p => { p.keyboardCommitted = true }, p => { p.repeatClosed = false },
    p => { p.escapeClosed = false }, p => { p.focusReturned = false }, p => { p.trustedPointer = false },
    p => { p.trustedKeyboard = false }, p => { p.capture.before.value = 'foreign'; p.capture.after.value = 'foreign' }]) {
    const ui = preview(); mutate(ui.popups[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  const selection = uiFixture(); selection.popups[0].interactionMode = 'preview'
  assert.throws(() => validateFullAppUiEvidence(selection, ledgerFixture()))
})
test('a popup-only screenshot cannot replace an expanded route and every rendered control must be observed', () => {
  for (const mutate of [s => { s.controlCoverage.renderedCount++ }, s => { s.controlCoverage.observedCount++ },
    s => { s.controlCoverage.unobserved = ['#offscreen'] }, s => { s.controls = [] }]) {
    const ui = uiFixture(); mutate(ui.scenes[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  const ui = uiFixture(); ui.scenes[0].coverageMode = 'owned-popup'; ui.scenes[1].coverageMode = 'owned-popup'
  assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  const shared = uiFixture(), first = shared.scenes[0]
  first.coverageMode = 'owned-popup'; first.image = clone(shared.popups[0].image); first.images = [clone(first.image)]
  for (const target of [...first.controls, ...first.anchors]) target.image = first.image.filename
  for (const sample of first.rawSamples) sample.image = first.image.filename
  validateFullAppUiEvidence(shared, ledgerFixture())
  shared.scenes[2].image = clone(first.image); shared.scenes[2].images = [clone(first.image)]
  assert.throws(() => validateFullAppUiEvidence(shared, ledgerFixture()))
})
test('a tall report must preserve its actual scroll samples and photograph the full interval without gaps', () => {
  const complete = () => {
    const ui = uiFixture(), scene = ui.scenes[0]
    const surface = { selector: '.actual-scroll-container', clientHeight: 300, scrollHeight: 1000, rangeStart: 0, rangeEnd: 700,
      requiredContentStart: 0, requiredContentEnd: 1000, contentStart: 0, contentEnd: 1000, observedIntervals: [], gaps: [],
      complete: true, positions: [] }
    scene.images = [0, 225, 450, 675, 700].map((position, index) => {
      const image = fp('long-report-part-' + index + '.png')
      surface.positions.push({ requested: position, actual: position, bounds: { top: 50, bottom: 350 }, image: image.filename })
      surface.observedIntervals.push({ from: position, to: position + 300, image: image.filename })
      return image
    })
    scene.image = clone(scene.images[0]); scene.scrollCoverage = [surface]
    for (const target of [...scene.controls, ...scene.anchors]) target.image = scene.image.filename
    const raw = clone(scene.rawSamples[0])
    scene.rawSamples = scene.images.flatMap((image, index) => ['before-capture', 'after-capture'].map(phase => ({ ...clone(raw), phase, image: image.filename,
      scrollAreas: [{ selector: surface.selector, clientHeight: 300, scrollHeight: 1000, requiredContentStart: 0, requiredContentEnd: 1000,
        scrollTop: surface.positions[index].actual, visibleHeight: 300, visibleContentStart: surface.positions[index].actual, visibleContentEnd: surface.positions[index].actual + 300 }] })))
    return ui
  }
  validateFullAppUiEvidence(complete(), ledgerFixture())
  for (const mutate of [s => { s.scrollCoverage = [] }, s => { s.scrollCoverage[0].positions.pop() },
    s => { s.scrollCoverage[0].positions.splice(1, 1) }, s => { s.scrollCoverage[0].positions[1].actual = 0 },
    s => { s.scrollCoverage[0].positions[1].image = 'not-captured.png' }, s => { s.rawSamples = [] }]) {
    const ui = complete(); mutate(ui.scenes[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
  for (const mutate of [s => { for (const sample of s.rawSamples) { sample.scrollAreas[0].visibleHeight = 100; sample.scrollAreas[0].visibleContentEnd = sample.scrollAreas[0].visibleContentStart + 100 } },
    s => { const actual = s.rawSamples.at(-1).scrollAreas[0]; actual.visibleContentEnd -= 25; actual.visibleHeight -= 25 },
    s => { s.scrollCoverage[0].observedIntervals[1].from = 0 }, s => { delete s.rawSamples[0].scrollAreas[0].requiredContentStart }]) {
    const ui = complete(); mutate(ui.scenes[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()), /content|interval|PNG|extent|viewport|expression/)
  }
})
test('a native PNG cannot use another root or a target that scrolled away at either capture boundary', () => {
  for (const mutate of [s => { delete s.controls[0].image }, s => { s.anchors[0].image = 'foreign.png' }, s => { s.rawSamples.shift() }, s => { s.rawSamples[0].root = '.unrelated-page' },
    s => { s.rawSamples[0].rootBounds.top = 700; s.rawSamples[0].rootBounds.bottom = 900 },
    s => { s.rawSamples[0].controls[0].top = 700 }, s => { s.rawSamples[0].controls[0].inViewport = false },
    s => { s.rawSamples[1].controls[0].hit = false }, s => { s.rawSamples[0].anchors[0].visible = false },
    s => { s.rawSamples[1].anchors = [] }]) {
    const ui = uiFixture(); mutate(ui.scenes[0]); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
})
test('network, runtime or protected-data changes cannot be hidden by complete scenes', () => {
  for (const mutate of [u => { u.externalRequests.push('https://synthetic.invalid') }, u => { u.forbiddenRequests.push('probe') },
    u => { u.runtimeErrors.push('uncaught') }, u => { u.notesUnchanged = false }, u => { u.syncSettingsUnchanged = false }]) {
    const ui = uiFixture(); mutate(ui); assert.throws(() => validateFullAppUiEvidence(ui, ledgerFixture()))
  }
})
test('native resize proof binds the actual owned PID, HWND, image, DPI and un-clamped client size', () => {
  const valid = resizeFixture(); validateNativeWindowResize(valid.receipt, valid.request)
  for (const mutate of [r => { r.after.pid++ }, r => { r.after.handle++ }, r => { r.after.image = 'C:\\foreign.exe' },
    r => { r.after.client.width-- }, r => { r.after.visible = false }, r => { r.physicalRequested.height++ },
    r => { r.devicePixelRatio = 2 }, r => { r.attempts = [] }, r => { r.viewportInsets.height = 26 },
    r => { r.beforeViewport.height-- }]) {
    const { receipt, request } = resizeFixture(); mutate(receipt); assert.throws(() => validateNativeWindowResize(receipt, request))
  }
})
test('synthetic file inputs cannot write arbitrary paths, alternate streams, executable formats or unbounded payloads', () => {
  validateFullAppFixtureFile({ name: 'empty-error.json', bytes: Buffer.alloc(0) })
  for (const name of ['../profile.json', 'C:\\app\\data.json', 'input.json:stream', 'input.exe', 'input..json', 'sub/file.json']) {
    assert.throws(() => validateFullAppFixtureFile({ name, bytes: Buffer.from('{}') }))
  }
  assert.throws(() => validateFullAppFixtureFile({ name: 'oversize.json', bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }))
  assert.throws(() => validateFullAppFixtureFile({ name: 'implicit.json', bytes: '{}' }))
  const ledger = ledgerFixture(), report = installedFixture('projects', ledger)
  report.fixtureInputs.push({ name: 'synthetic.json', path: 'C:\\owned\\synthetic-job\\fixture-inputs\\synthetic.json', bytes: 2, sha256: hash('{}') })
  validateFullAppInstalledReport(report, ledger)
  report.fixtureInputs[0].path = 'C:\\owned\\synthetic-job\\profile\\synthetic.json'
  assert.throws(() => validateFullAppInstalledReport(report, ledger))
})
test('original lifecycle and retained three-page acceptance must bind the current product and same workflow run', () => {
  validateFullAppPrerequisites(prerequisitesFixture())
  for (const mutate of [p => { p.original.appExits.pop() }, p => { p.threeReport.complete = false }, p => { p.preparation.runID = 'old' },
    p => { p.preparation.runAttempt = 'old' }, p => { p.threeAccepted.productCommit = 'c'.repeat(40) },
    p => { p.threeReport.app.asarSHA256 = '7'.repeat(64) }, p => { p.threeAccepted.report.sha256 = '8'.repeat(64) },
    p => { p.sourceProof.productionModified = true }]) {
    const prerequisites = prerequisitesFixture(); mutate(prerequisites); assert.throws(() => validateFullAppPrerequisites(prerequisites))
  }
})
test('each new runner has its own baseline and must quit and uninstall normally', () => {
  const ledger = ledgerFixture(); validateFullAppInstalledReport(installedFixture('projects', ledger), ledger)
  for (const mutate of [r => { r.dataIsolation.baselineOwner = 'original-runner' }, r => { r.dataIsolation.defaultAfter.files++ },
    r => { r.exit.nativeClose = false }, r => { r.forceTerminated = true }, r => { r.commands[1].timedOut = true },
    r => { r.windowHelper.stoppedCleanly = false }, r => { r.backendStopped = false }, r => { r.windowSizes.pop() },
    r => { delete r.sourceFiles.actualPages['src/components/Contractsettings.jsx'] }]) {
    const report = installedFixture('projects', ledger); mutate(report); assert.throws(() => validateFullAppInstalledReport(report, ledger))
  }
})
test('whole-app completion requires all five groups and no open source coverage', () => {
  const ledger = ledgerFixture(), reports = FULL_APP_GROUPS.map(group => installedFixture(group, ledger))
  const accepted = validateFullAppUiAggregate(reports, ledger); assert.equal(accepted.complete, true)
  assert.throws(() => validateFullAppUiAggregate(reports.slice(1), ledger))
  const open = clone(ledger); open.openCoverage.push({ file: 'src/components/Unmapped.jsx', reason: 'not visited' })
  validateFullAppInstalledReport(reports[0], open)
  assert.throws(() => validateFullAppUiAggregate(reports, open), /Unmapped actual pages/)
})

test('the local lab requires a normally stopped bootstrap, the same installed restart and unchanged full logical data', () => {
  const good = installedFixture('local-sync-lab'), original = JSON.stringify(good)
  validateLocalSyncLabLifecycle(good); assert.equal(JSON.stringify(good), original)
  for (const mutate of [r => { delete r.localSyncLabLifecycle }, r => { r.localSyncLabLifecycle.bootstrap.closed.portClosed = false },
    r => { r.localSyncLabLifecycle.bootstrap.closed.appExit.code = 1 }, r => { r.localSyncLabLifecycle.bootstrap.closed.appExit.nativeClose = false },
    r => { r.localSyncLabLifecycle.restarted.app.asarSHA256 = 'f'.repeat(64) }, r => { r.localSyncLabLifecycle.restarted.profile = 'C:\\foreign' },
    r => { r.localSyncLabLifecycle.after.logical.tables[0].rows[0].content += ' changed' },
    r => { r.localSyncLabLifecycle.after.uploads.entries.push({ relative: 'unexpected.png' }) }, r => { r.localSyncLabLifecycle.after.remote.exists = true },
    r => { r.localSyncLabSeed.expectedCounts.history = 25 }, r => { r.localSyncLabSeed.seedDigest = '0'.repeat(64) },
    r => { r.localSyncLabSeed.after.logical.tables.find(table => table.name === 'sync_conflicts').rows[0].remote_record += ' ' },
    r => { r.localSyncLabSeed.after.logical.tables.find(table => table.name === 'settings').rows[0].sync_password = 'unexpected' },
    r => { r.localSyncLabSeed.after.logical.tables.find(table => table.name === 'schema_migrations').rows.pop() }]) {
    const report = installedFixture('local-sync-lab'); mutate(report); assert.throws(() => validateLocalSyncLabLifecycle(report))
  }
  const ordinary = installedFixture('projects'); ordinary.localSyncLabSeed = clone(good.localSyncLabSeed)
  assert.throws(() => validateFullAppInstalledReport(ordinary, ledgerFixture()), /Ordinary groups/)
})

test('the local lab binds each actual preview response and trusted click to one matrix without allowing writes', () => {
  const complete = () => installedFixture('local-sync-lab')
  validateLocalSyncLabUi(complete().fullAppUi, complete().localSyncLabSeed)
  const changePlan = (report, mutate) => {
    const lab = report.fullAppUi.localSyncLab; mutate(lab.allowedPlanRequests[0])
    lab.requests[0] = clone(lab.allowedPlanRequests[0])
  }
  for (const mutate of [r => { r.fullAppUi.localSyncLab.themeRestored = false }, r => { r.fullAppUi.localSyncLab.allowedPlanRequests.pop() },
    r => { r.fullAppUi.localSyncLab.viewReceipts[0].planRequestId = r.fullAppUi.localSyncLab.viewReceipts[1].planRequestId },
    r => { r.fullAppUi.localSyncLab.viewReceipts[0].historyRead = 25 }, r => { r.fullAppUi.localSyncLab.trustedPreviewClicks[0].trusted = false },
    r => { r.fullAppUi.events.push({ type: 'click', buttonText: '执行同步', trusted: true }) },
    r => changePlan(r, plan => { plan.responseText += ' ' }), r => changePlan(r, plan => { plan.pathname = '/api/sync/run' }),
    r => changePlan(r, plan => { plan.body = '{"execute":true}' }),
    r => changePlan(r, plan => { plan.response.items[0].local_hash = 'f'.repeat(64); plan.responseText = JSON.stringify({ code: 0, data: plan.response }); plan.responseBytes = Buffer.byteLength(plan.responseText); plan.responseSHA256 = hash(plan.responseText) }),
    r => { r.fullAppUi.localSyncLab.requests.push({ requestId: 'write', kind: 'theme', method: 'PUT', pathname: '/api/settings', search: '', body: '{"theme":"dark","sync_enabled":true}' }) }]) {
    const report = complete(); mutate(report); assert.throws(() => validateLocalSyncLabUi(report.fullAppUi, report.localSyncLabSeed))
  }
})
test('aggregation refuses a different product, binary, prior acceptance or verifier source', () => {
  for (const mutate of [r => { r.productCommit = 'f'.repeat(40); r.sourceFiles.productCommit = r.productCommit },
    r => { r.installer.sha256 = '7'.repeat(64) }, r => { r.sourceFiles.verifier[FULL_APP_VERIFIER_SOURCE_FILES[0]] = 'e'.repeat(40) },
    r => { r.originalThreePages.report.sha256 = '8'.repeat(64) }, r => { r.runner.runID = '1001'; r.dataIsolation.baselineOwner = ['1001', '1', r.runner.job, r.group].join(':') }]) {
    const ledger = ledgerFixture(), reports = FULL_APP_GROUPS.map(group => installedFixture(group, ledger)); mutate(reports[1])
    assert.throws(() => validateFullAppUiAggregate(reports, ledger))
  }
})

// A real encoded synthetic PNG is only a file-integrity contract. It is never
// stored with an installed acceptance result or treated as an application image.
function png(width, height, { pixel, channels = 3, filter = 0 } = {}) {
  const crc = bytes => { let c = 0xffffffff; for (const byte of bytes) { c ^= byte; for (let bit = 0; bit < 8; bit++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0) }; return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, bytes) => { const head = Buffer.from(type), length = Buffer.alloc(4), tail = Buffer.alloc(4); length.writeUInt32BE(bytes.length); tail.writeUInt32BE(crc(Buffer.concat([head, bytes]))); return Buffer.concat([length, head, bytes, tail]) }
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = channels === 4 ? 6 : 2
  const stride = width * channels, raw = Buffer.alloc((stride + 1) * height)
  let prior = Buffer.alloc(stride)
  const paeth = (a, b, c) => { const distance = a + b - c, values = [a, b, c], scores = values.map(value => Math.abs(distance - value)); return values[scores.indexOf(Math.min(...scores))] }
  for (let row = 0; row < height; row++) {
    const current = Buffer.alloc(stride)
    for (let col = 0; col < width; col++) {
      const color = pixel ? pixel(col, row) : [col % 256, row % 256, (row + col) % 256, 255]
      for (let component = 0; component < channels; component++) current[col * channels + component] = color[component] ?? 255
    }
    const at = row * (stride + 1); raw[at] = filter
    for (let index = 0; index < stride; index++) {
      const a = index < channels ? 0 : current[index - channels], b = prior[index], c = index < channels ? 0 : prior[index - channels]
      const prediction = [0, a, b, Math.floor((a + b) / 2), paeth(a, b, c)][filter]
      raw[at + 1 + index] = (current[index] - prediction + 256) % 256
    }
    prior = current
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function sidebarPng(observation, { missingPoint = -1, alpha = 255, dpr = 1, ...options } = {}) {
  const points = new Set(observation.sidebarIcon.ringSamples.filter((_, index) => index !== missingPoint).map(point => Math.floor(point.x * dpr) + ':' + Math.floor(point.y * dpr)))
  return png(Math.round(observation.viewport.width * dpr), Math.round(observation.viewport.height * dpr), {
    ...options, pixel: (x, y) => points.has(x + ':' + y) ? [112, 87, 217, alpha] : [243, 242, 240, 255] })
}
test('collapsed focus pixels are read from RGB and RGBA PNGs with all native lossless filter modes', () => {
  const observation = sidebarObservation(FULL_APP_MATRIX[0])
  // A transparent foreign hit may be behind the painted outline. Keep that
  // fact without confusing hit-test ownership with the actual final pixels.
  observation.sidebarIcon.ringSamples[0].topElement.relation = 'foreign'; observation.sidebarIcon.ringSamples[0].hitWithinOwner = false
  observation.sidebarIcon.pointerTransparentOverlaps.push({ element: { tag: 'DIV' }, reason: 'Deliberately synthetic overlap behind the stroke' })
  for (const channels of [3, 4]) for (const filter of [0, 1, 2, 3, 4]) {
    const bytes = sidebarPng(observation, { channels, filter }), result = verifyCollapsedSidebarRaster(bytes, observation, 1)
    assert.equal(result.samples.length, 12); assert.equal(result.imageSHA256, hash(bytes)); assert.deepEqual(result.expectedRGB, [112, 87, 217])
  }
  assert.equal(verifyCollapsedSidebarRaster(sidebarPng(observation, { dpr: 1.25 }), observation, 1.25).samples.length, 12)
})
test('matching DOM focus cannot replace an actually absent or covered stroke in the captured PNG', () => {
  const observation = sidebarObservation(FULL_APP_MATRIX[0])
  for (const missingPoint of [0, 3, 6, 9]) assert.throws(() => verifyCollapsedSidebarRaster(sidebarPng(observation, { missingPoint }), observation, 1), /absent or covered/)
  assert.throws(() => verifyCollapsedSidebarRaster(png(704, 455), observation, 1), /absent or covered/)
  assert.throws(() => verifyCollapsedSidebarRaster(sidebarPng(observation, { channels: 4, alpha: 0 }), observation, 1))
  assert.throws(() => verifyCollapsedSidebarRaster(sidebarPng(observation), observation, 2))
})
test('the file verifier requires visible collapsed focus pixels in every native size and theme', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'sidebar-focus-file-contract-')), { ledger, ui } = sidebarUiFixture()
  try {
    const store = (image, bytes) => { Object.assign(image, { bytes: bytes.length, sha256: hash(bytes) }); writeFileSync(path.join(directory, image.filename), bytes) }
    const cache = new Map()
    const background = viewport => {
      const key = viewport.width + ':' + viewport.height
      if (!cache.has(key)) cache.set(key, png(viewport.width, viewport.height))
      return cache.get(key)
    }
    for (const scene of ui.scenes) {
      const bytes = scene.stateId === 'collapsed' ? sidebarPng(scene.rawSamples[0].sidebarFocus) : background(scene.viewport)
      store(scene.image, bytes); scene.images = [clone(scene.image)]
    }
    for (const popup of ui.popups) { store(popup.image, background(popup.viewport)); popup.capture.image = clone(popup.image) }
    verifyFullAppUiFiles(ui, directory, ledger)
    const failed = ui.scenes.find(scene => scene.theme === 'dark' && scene.viewport.width === 1920 && scene.stateId === 'collapsed')
    // The replacement has a matching real file digest and identical geometry;
    // only its missing stroke makes this acceptance fail.
    store(failed.image, sidebarPng(failed.rawSamples[0].sidebarFocus, { missingPoint: 9 })); failed.images = [clone(failed.image)]
    assert.throws(() => verifyFullAppUiFiles(ui, directory, ledger), /absent or covered/)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
test('actual PNG bytes, digest and native viewport dimensions are verified, including scrolled image segments', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'full-app-evidence-contract-')), ledger = ledgerFixture(), ui = uiFixture()
  try {
    const buffers = new Map()
    const store = (image, viewport) => {
      const key = viewport.width + ':' + viewport.height
      if (!buffers.has(key)) buffers.set(key, png(viewport.width, viewport.height))
      const bytes = buffers.get(key); Object.assign(image, { bytes: bytes.length, sha256: hash(bytes) }); writeFileSync(path.join(directory, image.filename), bytes)
    }
    for (const scene of ui.scenes) { store(scene.image, scene.viewport); scene.images = [clone(scene.image)] }
    for (const popup of ui.popups) { store(popup.image, popup.viewport); popup.capture.image = clone(popup.image) }
    verifyFullAppUiFiles(ui, directory, ledger)
    const file = path.join(directory, ui.scenes[0].image.filename), bytes = readFileSync(file); bytes[100] ^= 1; writeFileSync(file, bytes)
    assert.throws(() => verifyFullAppUiFiles(ui, directory, ledger))
    const changed = clone(ui); changed.scenes[0].devicePixelRatio = 2
    for (const sample of changed.scenes[0].rawSamples) sample.devicePixelRatio = 2
    writeFileSync(file, buffers.get('704:455')); assert.throws(() => verifyFullAppUiFiles(changed, directory, ledger), /Screenshot width/)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('product source binding includes real mjs semantics and every imported offline parser without allowing path escape', () => {
  const ledger = ledgerFixture()
  ledger.sourceCoverage.push({ file: 'src/services/documentOutline.mjs', routeIds: [], classification: 'semantic-helper', reason: 'Actual programmatic clipboard textarea helper', blob: 'e'.repeat(40), bytes: 123, sha256: '6'.repeat(64) })
  validateFullAppUiLedger(ledger)
  const files = fullAppProductPageSources(ledger)
  assert.ok(files.includes('src/services/documentOutline.mjs'))
  assert.equal(new Set(files).size, files.length)
  for (const file of ['src/../electron/foreign.mjs', '/tmp/foreign.mjs', 'src/./aliased.mjs', 'src//aliased.mjs', 'electron/unreviewed.js', 'server/undocumented.go']) {
    const invalid = clone(ledger); invalid.sourceCoverage.push({ file, routeIds: [], classification: 'untrusted', reason: 'Negative contract only' })
    assert.throws(() => fullAppProductPageSources(invalid))
  }
  const report = installedFixture()
  for (const file of FULL_APP_RUNTIME_SOURCE_FILES) assert.ok(Object.hasOwn(report.sourceFiles.runtime, file))
  delete report.sourceFiles.runtime['electron/s3-local-overview-codec.js']
  assert.throws(() => validateFullAppInstalledReport(report, ledgerFixture()), /bound runtime product source/)
})

test('a ledger cannot retain another product identity or stale per-source byte provenance', () => {
  const ledger = ledgerFixture(), report = installedFixture()
  validateFullAppLedgerSourceIdentity(ledger, report.sourceFiles)
  for (const mutate of [l => { l.productSource.commit = 'f'.repeat(40) }, l => { l.productSource.tree = 'f'.repeat(40) },
    l => { l.productSource.dirty = true }, l => { l.sourceCoverage[0].blob = 'f'.repeat(40) },
    l => { l.sourceCoverage[0].sha256 = 'f'.repeat(64) }, l => { l.sourceCoverage[0].bytes++ }]) {
    const stale = clone(ledger); mutate(stale); assert.throws(() => validateFullAppLedgerSourceIdentity(stale, report.sourceFiles))
  }
  const missing = clone(report.sourceFiles); delete missing.actualPageDetails[ledger.sourceCoverage[0].file]
  assert.throws(() => validateFullAppLedgerSourceIdentity(ledger, missing))
})

test('local-lab seeding and final close require the exact owned backend PID to exit, beyond closing its port', () => {
  const original = installedFixture('local-sync-lab')
  validateLocalSyncLabLifecycle(original)
  const bootstrap = report => [report.localSyncLabLifecycle.bootstrap.closed, report.localSyncLabSeed.bootstrapClosed]
  const final = report => [report.exit, report.localSyncLabLifecycle.finalExit]
  for (const mutate of [
    report => { delete report.localSyncLabLifecycle.bootstrap.backendProcess; bootstrap(report).forEach(value => { delete value.backendProcess }) },
    report => { report.localSyncLabLifecycle.bootstrap.backendProcess.parentPid = 999; bootstrap(report).forEach(value => { value.backendProcess.parentPid = 999 }) },
    report => { report.localSyncLabLifecycle.bootstrap.backendProcess.executable = 'C:\\foreign\\notepad-server.exe'; bootstrap(report).forEach(value => { value.backendProcess.executable = 'C:\\foreign\\notepad-server.exe' }) },
    report => { report.localSyncLabLifecycle.bootstrap.backendProcess.createdAt = ''; bootstrap(report).forEach(value => { value.backendProcess.createdAt = '' }) },
    report => { bootstrap(report).forEach(value => { value.backendProcessExited = false }) },
    report => { bootstrap(report).forEach(value => { delete value.appExit.backendExit }) },
    report => { bootstrap(report).forEach(value => { value.appExit.backendExit.pid = 999 }) },
    report => { bootstrap(report).forEach(value => { value.appExit.backendExit.processes = [clone(value.backendProcess)] }) },
    report => { report.localSyncLabLifecycle.restarted.backendProcess.parentPid = 999 },
    report => { report.localSyncLabLifecycle.restarted.backendProcess.executable = 'C:\\foreign\\notepad-server.exe' },
    report => { final(report).forEach(value => { delete value.backendExit }) },
    report => { final(report).forEach(value => { value.backendExit.processes = [clone(report.localSyncLabLifecycle.restarted.backendProcess)] }) },
    report => { final(report).forEach(value => { value.backendExit.portClosed = false }) },
  ]) {
    const invalid = clone(original); mutate(invalid)
    assert.throws(() => validateLocalSyncLabLifecycle(invalid))
  }
})

function navigationSidebarContract({ collapsed = true, width = 704, loading = false, missingTree = false,
  onListWait, onListPoll, onClick, onPaint } = {}) {
  const state = { collapsed, width, loading, missingTree, frames: 0 }
  const clicks = [], waits = []
  const expand = { getBoundingClientRect: () => ({ width: state.collapsed ? 40 : 0, height: 40 }) }
  const library = { querySelector: selector => selector === '.tree-list' ? (state.missingTree ? null : {})
    : selector === ':scope > .placeholder' ? (state.loading ? {} : null) : null }
  const sidebar = { classList: { contains: name => name === 'collapsed' && state.collapsed },
    querySelector: selector => selector === '.file-list' ? (state.collapsed ? null : library)
      : selector === 'button[aria-label="展开侧边栏"]' ? (state.collapsed ? expand : null) : null }
  const document = { querySelector: selector => {
    if (selector === '.workspace-sidebar') return sidebar
    if (selector === '.file-list') return state.collapsed ? null : library
    if (selector === '.workspace-sidebar [aria-label="展开侧边栏"]') return state.collapsed ? expand : null
    if (selector === '.workspace-sidebar [aria-label="折叠侧边栏"]') return state.collapsed ? null : {}
    throw Error('Unexpected navigation contract selector: ' + selector)
  } }
  const context = {
    evaluate: async expression => runInNewContext(expression, { document, innerWidth: state.width,
      requestAnimationFrame: callback => { state.frames++; onPaint?.(state, state.frames); callback(); return state.frames } }),
    click: async selector => {
      clicks.push(selector); onClick?.(state, clicks.length)
      state.collapsed = selector.includes('折叠侧边栏')
    },
    until: async (check, label, ...budgetArguments) => {
      waits.push({ label, budgetArguments })
      const listWait = label === 'Actual navigation surface missing: .file-list'
      if (listWait) onListWait?.(state)
      for (let poll = 0; poll < 8; poll++) {
        if (listWait) onListPoll?.(state, poll, clicks.length)
        const result = await check()
        if (result) return result
      }
      throw Error(label)
    },
  }
  return { state, clicks, waits, context }
}

test('navigation waits for the real tree and completed loading before its paint recheck', async () => {
  const f = navigationSidebarContract({ collapsed: false, loading: true,
    onListPoll: (state, poll) => { if (poll === 1) state.loading = false } })
  await ensureNavigationSidebar(f.context, true)
  assert.deepEqual(f.clicks, []); assert.equal(f.state.frames, 2)
  assert.deepEqual(f.waits.map(wait => wait.budgetArguments), [[], []], 'Use the original until budgets without overrides')
  const absent = navigationSidebarContract({ collapsed: false, missingTree: true })
  await assert.rejects(ensureNavigationSidebar(absent.context, true), /Actual navigation surface missing: \.file-list/)
  assert.deepEqual(absent.clicks, []); assert.equal(absent.state.frames, 0)
})

test('navigation reopens only the observed narrow sidebar collapse after its first expansion', async () => {
  const f = navigationSidebarContract({ onListWait: state => { state.collapsed = true } })
  await ensureNavigationSidebar(f.context, true)
  assert.deepEqual(f.clicks, Array(2).fill('.workspace-sidebar [aria-label="展开侧边栏"]'))
  assert.equal(f.state.collapsed, false); assert.equal(f.state.frames, 2)
  assert.deepEqual(f.waits.map(wait => wait.budgetArguments), [[], []])
})

test('navigation rechecks actual sidebar state after paint before accepting a loaded tree', async () => {
  const f = navigationSidebarContract({ onPaint: (state, frame) => { if (frame === 2) state.collapsed = true } })
  await ensureNavigationSidebar(f.context, true)
  assert.equal(f.clicks.length, 2); assert.equal(f.state.frames, 4); assert.equal(f.state.collapsed, false)
})

test('navigation refuses a second automatic collapse without a third pointer expansion', async () => {
  const f = navigationSidebarContract({ onListWait: state => { state.collapsed = true },
    onListPoll: (state, _poll, clicks) => { if (clicks === 2) state.collapsed = true } })
  await assert.rejects(ensureNavigationSidebar(f.context, true), /Actual navigation surface missing: \.file-list/)
  assert.equal(f.clicks.length, 2); assert.equal(f.state.frames, 0)
})

test('navigation does not mask an unexpected wide-window collapse with a corrective click', async () => {
  const f = navigationSidebarContract({ width: 1008, onListWait: state => { state.collapsed = true } })
  await assert.rejects(ensureNavigationSidebar(f.context, true), /Actual navigation surface missing: \.file-list/)
  assert.equal(f.clicks.length, 1); assert.equal(f.state.frames, 0)
})

test('navigation propagates original and corrective native click failures without replay', async () => {
  for (const failedClick of [1, 2]) {
    const failure = Error('Uncertain native click acknowledgement')
    const f = navigationSidebarContract({ onListWait: state => { state.collapsed = true },
      onClick: (_state, number) => { if (number === failedClick) throw failure } })
    await assert.rejects(ensureNavigationSidebar(f.context, true), error => error === failure)
    assert.equal(f.clicks.length, failedClick); assert.equal(f.state.frames, 0)
  }
})

test('navigation retains the original explicit collapse path without requiring a mounted file tree', async () => {
  const f = navigationSidebarContract({ collapsed: false, missingTree: true })
  await ensureNavigationSidebar(f.context, false)
  assert.deepEqual(f.clicks, ['.workspace-sidebar [aria-label="折叠侧边栏"]'])
  assert.equal(f.state.collapsed, true); assert.equal(f.state.frames, 0)
  assert.deepEqual(f.waits, [{ label: 'Actual sidebar did not change expansion state', budgetArguments: [] }])
})

test('every popup matrix rejects each clipped outer-frame edge independently before and after its PNG', () => {
  for (let index = 0; index < FULL_APP_MATRIX.length; index++) for (const side of ['before', 'after']) {
    for (const edge of ['left', 'top', 'right', 'bottom']) {
      const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), receipt = ui.popups[index]
      const root = receipt.capture[side].popup.root
      root[edge] = edge === 'left' || edge === 'top' ? -0.25 : receipt.viewport[edge === 'right' ? 'width' : 'height'] + 0.25
      root.width = root.right - root.left; root.height = root.bottom - root.top
      if (side === 'before') receipt.popup = clone(receipt.capture.before.popup)
      assert.throws(() => validateFullAppUiEvidence(ui, ledger), /Actual popup outer frame leaves its native viewport/)
    }
  }
})

test('a visible owned option cannot excuse the observed four-pixel popup-frame clipping', () => {
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), receipt = ui.popups[0]
  for (const side of ['before', 'after']) {
    const popup = receipt.capture[side].popup
    popup.root = { left: 102, top: -4, right: 368, bottom: 244, width: 266, height: 248 }
    popup.content = { left: 106, top: 0, right: 364, bottom: 240, width: 258, height: 240 }
    popup.item = { left: 106, top: 0, right: 364, bottom: 40, width: 258, height: 40 }
    assert.equal(popup.ownedHit, true); assert.equal(popup.inViewport, true)
  }
  receipt.popup = clone(receipt.capture.before.popup)
  assert.throws(() => validateFullAppUiEvidence(ui, ledger), /Actual popup outer frame leaves its native viewport/)
})

test('a fitting popup frame still permits a longer internally scrolling option list', () => {
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger)
  for (const receipt of ui.popups) {
    for (const side of ['before', 'after']) {
      receipt.capture[side].popup.content.bottom = 1040; receipt.capture[side].popup.content.height = 1000
    }
    receipt.popup = clone(receipt.capture.before.popup)
  }
  assert.equal(validateFullAppUiEvidence(ui, ledger), ui)
})

import { filterNavigationLibrary, prepareNavigationNoteSelection, verifyNavigationPages } from './full-app-ui-navigation.mjs'
import { createFullAppUiShared, observeFullAppPage, collectFullAppScrollOwners, viewportFixedClipBoundary, measureFullAppScrollCoverage } from './full-app-ui-shared.mjs'


// Native wrapped labels can occupy two separate painted lines. Their union's
// centre is blank. All fragments must actually hit the owned label, and a
// genuinely obscured second line must still be rejected.
test('native anchor observation accepts wrapped painted fragments but refuses an obscured line', () => {
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })
  const make = (tag, id, box, parent = null) => {
    const node = { tagName: tag.toUpperCase(), id, parentElement: parent, children: [], isConnected: true,
      className: id === 'contract-reading' ? 'contract-reading' : '', dataset: {}, box,
      clientLeft: 0, clientTop: 0, clientWidth: box.width, clientHeight: box.height,
      scrollHeight: box.height, scrollWidth: box.width, innerText: 'Full wrapped title',
      getBoundingClientRect() { return this.box }, getClientRects() { return [this.box] },
      matches(selector) { return selector === '.contract-reading' && this.id === 'contract-reading' },
      querySelectorAll() { return [] },
      contains(other) { return other === this || this.children.some(child => child.contains(other)) },
    }
    if (parent) parent.children.push(node)
    return node
  }
  const html = make('html', 'contract-html', rect(0, 0, 704, 455))
  html.dataset.theme = 'light'
  const body = make('body', 'contract-body', rect(0, 0, 704, 455), html)
  const route = make('section', 'contract-reading', rect(0, 0, 704, 455), body)
  const label = make('strong', 'contract-title', rect(70, 56, 298, 40), route)
  label.getClientRects = () => [rect(70, 56, 298, 18), rect(70, 78, 94, 18)]
  let obscureSecondLine = false
  const document = { documentElement: html, body,
    querySelectorAll(selector) {
      if (selector === '.contract-reading') return [route]
      if (selector === '#contract-title') return [label]
      return []
    },
    elementFromPoint(x, y) {
      if (x >= 70 && x <= 368 && y >= 56 && y <= 74) return label
      if (x >= 70 && x <= 164 && y >= 78 && y <= 96) return obscureSecondLine ? route : label
      return route
    },
  }
  const globals = { document, innerWidth: 704, innerHeight: 455, devicePixelRatio: 1,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', overflowX: 'visible', overflowY: 'visible' }) }
  const expression = '(()=>{const collectFullAppScrollOwners=' + collectFullAppScrollOwners.toString() + ';return (' + observeFullAppPage.toString() + ')({root: ".contract-reading", anchors: ["#contract-title"]},' +
    '()=>true,()=>({bounds:{left:0,top:0,right:704,bottom:455,width:704,height:455},' +
    'local:()=>({x:"visible",y:"visible"}),propagated:()=>false,isViewportScroller:()=>false,record:{}}));})()'
  const originalCentre = rect(70, 56, 298, 40)
  assert.notEqual(document.elementFromPoint(originalCentre.left + originalCentre.width / 2, originalCentre.top + originalCentre.height / 2), label)
  const visible = runInNewContext(expression, globals)
  assert.equal(visible.anchors.length, 1)
  assert.equal(visible.anchors[0].hit, true)
  assert.equal(visible.anchors[0].visible, true)
  assert.equal(visible.anchors[0].inViewport, true)
  obscureSecondLine = true
  const obscured = runInNewContext(expression, globals)
  assert.equal(obscured.anchors[0].hit, false)
})

function ownedNavigationContract({ width = 704, query = '', selected = 'primary', onText, onClick, onPoll, onRow } = {}) {
  const primary = { id: 'primary', title: 'NAV-CONTRACT 完整主笔记.md' }, alternate = { id: 'alternate', title: 'NAV-CONTRACT 第二篇可打开笔记.md' }
  const fixture = { marker: 'NAV-CONTRACT', expectedBodyMarker: 'NAV-CONTRACT-BODY-PRIMARY', primary, alternate,
    notes: [primary, alternate], daily: { id: 'daily' }, trashed: { id: 'trashed' }, folder: { id: 'folder' } }
  const state = { width, collapsed: false, loading: false, query, rows: query ? [] : [primary, alternate], selected,
    editable: true, quitVeil: false, titleOverride: null, bodyOverride: null, trusted: true, frames: 0 }
  const events = [], clicks = [], queries = [], waits = [], records = [], all = [primary, alternate]
  const actualFile = () => all.find(file => file.id === state.selected)
  const titleNode = () => actualFile() ? { textContent: state.titleOverride ?? actualFile().title } : null
  const editorNode = () => actualFile() ? { isContentEditable: state.editable,
    innerText: state.bodyOverride ?? fixture.marker + (state.selected === primary.id ? '-BODY-PRIMARY' : '-BODY-ALTERNATE') } : null
  const expand = { getBoundingClientRect: () => ({ left: 6, top: 400, right: 46, bottom: 440, width: 40, height: 40 }) }
  const rowFile = selector => {
    const match = selector.match(/\[data-file-id=("[^"]+")\]/)
    return match && state.rows.find(file => file.id === JSON.parse(match[1]))
  }
  const rowDocuments = new Map()
  const rowNodes = selector => {
    const file = rowFile(selector)
    if (!file) return []
    if (!rowDocuments.has(file.id)) {
      const row = productionNavigationRow(file)
      onRow?.(row, file); rowDocuments.set(file.id, row.ownerDocument)
    }
    return [...rowDocuments.get(file.id).querySelectorAll(selector)]
  }
  const library = {
    querySelector: selector => selector === '.tree-list' ? {} : selector === ':scope > .placeholder' ? (state.loading ? {} : null)
      : selector === 'input[aria-label="搜索笔记"]' ? { value: state.query }
        : rowNodes(selector)[0] ?? null,
    querySelectorAll: selector => selector === '[data-file-id]' ? state.rows.map(file => ({ getAttribute: name => name === 'data-file-id' ? file.id : null })) : [],
  }
  const sidebar = { classList: { contains: name => name === 'collapsed' && state.collapsed },
    querySelector: selector => selector === '.file-list' ? (state.collapsed ? null : library)
      : selector === 'button[aria-label="展开侧边栏"]' ? (state.collapsed ? expand : null) : null }
  const document = { querySelector: selector => {
    if (selector === '.workspace-sidebar') return sidebar
    if (selector === '.file-list') return state.collapsed ? null : library
    if (selector === '.file-list > .placeholder') return !state.collapsed && state.loading ? {} : null
    if (selector === '.workspace-sidebar [aria-label="展开侧边栏"]') return state.collapsed ? expand : null
    if (selector === '.workspace-sidebar [aria-label="折叠侧边栏"]') return state.collapsed ? null : {}
    if (selector === '.workspace-title-button') return titleNode()
    if (selector === '.editor-input') return editorNode()
    if (selector === '.editor-quit-veil') return state.quitVeil ? {} : null
    if (selector.startsWith('.file-list [data-file-id=')) return state.collapsed ? null : library.querySelector(selector)
    throw Error('Unexpected owned navigation selector: ' + selector)
  }, querySelectorAll: selector => state.collapsed ? [] : rowNodes(selector) }
  const globals = { document, window: { __fullAppUiEvents: events }, innerWidth: width,
    localStorage: { getItem: () => null }, requestAnimationFrame: callback => { state.frames++; callback(); return state.frames } }
  const report = { fullAppUi: {} }
  const context = { setup: { navigation: fixture }, matrix: clone(FULL_APP_MATRIX[0]), report,
    save: () => records.push(clone(report.fullAppUi)),
    evaluate: async expression => {
      const value = await runInNewContext(expression, globals)
      return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value
    },
    click: async selector => {
      clicks.push(selector)
      if (selector === '.workspace-sidebar [aria-label="展开侧边栏"]') state.collapsed = false
      else if (selector === '.workspace-sidebar [aria-label="折叠侧边栏"]') state.collapsed = true
      else if (selector.startsWith('.file-list [data-file-id=')) {
        assert.equal(state.collapsed, false); const file = rowFile(selector); assert.ok(file)
        state.selected = file.id; if (width <= 720) state.collapsed = true
      } else assert.equal(selector, '.workspace-sidebar [aria-label="笔记"]')
      onClick?.(state, selector, clicks.length)
      events.push({ type: 'click', trusted: state.trusted })
    },
    until: async (check, label, ...budgets) => {
      waits.push({ label, budgets })
      for (let poll = 0; poll < 8; poll++) { onPoll?.(state, label, poll); const value = await check(); if (value) return value }
      throw Error(label)
    },
    shared: { closeSearch: async () => {}, closeSettings: async () => {}, text: async (selector, value) => {
      assert.equal(selector, '.file-list input[aria-label="搜索笔记"]'); assert.equal(state.collapsed, false)
      queries.push(value); state.query = value; state.rows = value ? all.filter(file => file.title === value) : [...all]
      if (!state.rows.some(file => file.id === state.selected)) {
        state.selected = state.rows[0]?.id ?? null
        if (state.selected && width <= 720) state.collapsed = true
      }
      onText?.(state, value)
    } }, api: async () => [], cdp: { send: async () => { throw Error('Unexpected navigation contract CDP write') } } }
  return { fixture, state, context, clicks, queries, waits, events, records, report }
}

test('navigation prepares alternate then primary by native row selection while retaining each original title query and final click', async () => {
  const f = ownedNavigationContract(), reachedOriginalFocus = Error('Reached untouched navigation scene sequence')
  f.context.shared.focus = async () => { throw reachedOriginalFocus }
  await assert.rejects(verifyNavigationPages(f.context), error => error === reachedOriginalFocus)
  const rowClicks = f.clicks.filter(selector => selector.startsWith('.file-list [data-file-id='))
  assert.deepEqual(rowClicks, ['alternate', 'alternate', 'primary', 'primary'].map(id => '.file-list [data-file-id="' + id + '"] .title'))
  assert.deepEqual(f.queries, ['', '', f.fixture.alternate.title, '', '', f.fixture.primary.title, ''])
  assert.deepEqual(f.report.fullAppUi.navigationReadiness.filter(receipt => receipt.kind === 'owned-note-selection').map(receipt => receipt.fileId), ['alternate', 'primary'])
  assert.ok(f.report.fullAppUi.navigationReadiness.every(receipt => receipt.complete))
  assert.ok(f.waits.every(wait => wait.budgets.length === 0))
})

test('owned navigation selection refuses an incomplete title, foreign body, read-only editor, quit veil or untrusted click', async () => {
  for (const mutate of [state => { state.titleOverride = 'NAV-CONTRACT 第二篇' }, state => { state.bodyOverride = 'unrelated body' },
    state => { state.editable = false }, state => { state.quitVeil = true }, state => { state.trusted = false }]) {
    const f = ownedNavigationContract({ onClick: state => mutate(state) })
    await assert.rejects(prepareNavigationNoteSelection(f.context, f.fixture.alternate))
    assert.equal(f.clicks.length, 1); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
    assert.ok(f.waits.every(wait => wait.budgets.length === 0))
  }
})

test('owned navigation preparation propagates a native pointer failure without replaying it', async () => {
  const failure = Error('Uncertain owned navigation pointer acknowledgement')
  const f = ownedNavigationContract({ onClick: () => { throw failure } })
  await assert.rejects(prepareNavigationNoteSelection(f.context, f.fixture.alternate), error => error === failure)
  assert.equal(f.clicks.length, 1); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
  assert.equal(f.waits.length, 0)
})

test('the original navigation query still rejects stale text, missing included rows, retained excluded rows and loading', async () => {
  for (const mutate of [state => { state.query = 'stale query' }, state => { state.rows = [] },
    (state, f) => { state.rows = [f.primary, f.alternate] }, state => { state.loading = true }]) {
    let fixture
    const f = ownedNavigationContract({ onText: state => mutate(state, fixture) }); fixture = f.fixture
    await assert.rejects(filterNavigationLibrary(f.context, fixture.primary.title, [fixture.primary], [fixture.alternate]), /Actual debounced file results/)
    assert.equal(f.clicks.length, 0); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
    assert.deepEqual(f.waits.map(wait => wait.budgets), [[]])
  }
})

const navigationEmptyQuery = '无对应结果-ONLY-OWNED-NAVIGATION-000000'
test('clearing the exact observed empty query permits one owned narrow-sidebar expansion then requires the full original predicate', async () => {
  const f = ownedNavigationContract({ query: navigationEmptyQuery, selected: null })
  const receipt = await filterNavigationLibrary(f.context, '', [f.fixture.primary, f.fixture.alternate])
  assert.equal(receipt.complete, true); assert.equal(receipt.polls, 2)
  assert.deepEqual(f.clicks, ['.workspace-sidebar [aria-label="展开侧边栏"]'])
  assert.equal(receipt.correctiveExpansion.before.ownedEditor, f.fixture.primary.id)
  assert.equal(receipt.correctiveExpansion.complete, true)
  assert.ok(receipt.correctiveExpansion.events.some(event => event.type === 'click' && event.trusted))
  assert.deepEqual(f.waits.map(wait => wait.budgets), [[]])
})

test('navigation never expands for a nonempty query, unrelated previous filter, wide collapse or foreign selected editor', async () => {
  for (const scenario of ['nonempty', 'unrelated', 'wide', 'foreign']) {
    const f = ownedNavigationContract({ width: scenario === 'wide' ? 1008 : 704,
      query: scenario === 'unrelated' ? 'unrelated empty filter' : navigationEmptyQuery, selected: null,
      onText: state => { state.collapsed = true; if (scenario === 'foreign') state.bodyOverride = 'foreign body' } })
    const value = scenario === 'nonempty' ? f.fixture.primary.title : ''
    await assert.rejects(filterNavigationLibrary(f.context, value, [f.fixture.primary]), /Actual debounced file results/)
    assert.equal(f.clicks.length, 0); assert.equal(f.report.fullAppUi.navigationReadiness[0].correctiveExpansion, null)
  }
})

test('navigation permits no second expansion and never waives an excluded row after the first', async () => {
  for (const recollapse of [false, true]) {
    const f = ownedNavigationContract({ query: navigationEmptyQuery, selected: null,
      onClick: state => { if (recollapse) state.collapsed = true } })
    await assert.rejects(filterNavigationLibrary(f.context, '', [f.fixture.primary], [f.fixture.alternate]), /Actual debounced file results/)
    assert.equal(f.clicks.length, 1); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
  }
})

test('a failed or untrusted corrective expansion is preserved and cannot become completed navigation', async () => {
  for (const rejected of [false, true]) {
    const failure = Error('Uncertain corrective native expansion')
    const f = ownedNavigationContract({ query: navigationEmptyQuery, selected: null,
      onClick: state => { if (rejected) throw failure; state.trusted = false } })
    await assert.rejects(filterNavigationLibrary(f.context, '', [f.fixture.primary, f.fixture.alternate]),
      error => rejected ? error === failure : /actual trusted click/.test(error.message))
    assert.equal(f.clicks.length, 1); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
    assert.equal(f.report.fullAppUi.navigationReadiness[0].correctiveExpansion.complete, false)
  }
})


test('fixed modal scroll photographs its complete visible content without inheriting unrelated ancestor clipping', () => {
  // Synthetic DOM geometry matching the 704x455 Windows template-picker
  // failure. The real PNGs show its header and last tile, but the previous
  // observer counted hidden overflow on an ancestor behind the fixed overlay.
  const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height })
  const nodes = []
  const make = (tag, box, parent = null) => {
    const node = { tagName: tag.toUpperCase(), localName: tag, namespaceURI: 'http://www.w3.org/1999/xhtml',
      id: '', className: '', isConnected: true, parentElement: parent, children: [], dataset: {},
      box, clientLeft: 0, clientTop: 0, clientWidth: box.width, clientHeight: box.height,
      scrollWidth: box.width, scrollHeight: box.height, scrollTop: 0, innerText: '',
      css: { display: 'block', visibility: 'visible', opacity: '1', position: 'static',
        overflowX: 'visible', overflowY: 'visible', contain: 'none', contentVisibility: 'visible' },
      getBoundingClientRect() { return { ...this.box } },
      getClientRects() { return [this.box] },
      contains(other) { return other === this || this.children.some(child => child.contains(other)) },
      matches(selector) { return selector.split(',').some(part => {
        const key = part.trim()
        return key === '*' || (key.startsWith('.') ? this.className.split(' ').includes(key.slice(1)) : key === this.localName)
      }) },
      querySelectorAll(selector) { return nodes.filter(other => other !== this && this.contains(other) && other.matches(selector)) },
    }
    parent?.children.push(node); nodes.push(node); return node
  }
  const viewport = rect(0, 0, 704, 455)
  const html = make('html', viewport)
  const body = make('body', viewport, html)
  const behind = make('main', rect(0, 181, 704, 200), body)
  behind.css.overflowY = 'hidden'
  const overlay = make('div', viewport, behind)
  const surface = make('section', rect(16, 20, 672, 415), overlay)
  surface.className = 'template-selector'
  surface.css.overflowY = 'auto'
  surface.clientHeight = 413
  surface.scrollHeight = 735
  const document = {
    documentElement: html, body,
    querySelectorAll(selector) { return nodes.filter(node => node.matches(selector)) },
  }
  const readViewport = {
    bounds: viewport, record: {}, isViewportScroller: () => false, propagated: () => false,
    local: (_node, css) => ({ x: css.overflowX, y: css.overflowY }),
  }
  const globals = { document, readViewport, innerWidth: 704, innerHeight: 455, devicePixelRatio: 1,
    getComputedStyle: node => node.css }
  const expression = '(()=>{const collectFullAppScrollOwners=' + collectFullAppScrollOwners.toString() + ';return (' + observeFullAppPage.toString() + ')({root:".template-selector"},' +
    withinActualClientPort.toString() + ',()=>readViewport,' + viewportFixedClipBoundary.toString() + ');})()'
  const read = () => {
    const sample = runInNewContext(expression, globals)
    const actual = sample.scrollAreas.find(item => item.selector === '.template-selector')
    assert.ok(actual)
    return JSON.parse(JSON.stringify(actual))
  }
  overlay.css.position = 'fixed'
  const first = read()
  assert.deepEqual([first.requiredContentStart, first.requiredContentEnd], [0, 735])
  assert.deepEqual([first.visibleContentStart, first.visibleContentEnd], [0, 413])
  assert.deepEqual([first.rangeStart, first.rangeEnd], [0, 322])
  surface.scrollTop = 322
  const last = read()
  assert.deepEqual([last.visibleContentStart, last.visibleContentEnd], [322, 735])
  const images = [{ filename: 'fixed-first.png' }, { filename: 'fixed-last.png' }]
  const samples = images.flatMap((image, index) => ['before-capture', 'after-capture'].map(phase => ({
    phase, image: image.filename, scrollAreas: [index === 0 ? first : last],
  })))
  const covered = measureFullAppScrollCoverage(first, samples, images)
  assert.equal(covered.complete, true)
  assert.deepEqual(covered.gaps, [])

  // An ordinary modal and a fixed modal trapped by a transformed ancestor
  // still inherit the real clipping port. Neither can claim full coverage.
  surface.scrollTop = 0
  overlay.css.position = 'absolute'
  const ordinary = read()
  assert.deepEqual([ordinary.visibleContentStart, ordinary.visibleContentEnd], [161, 361])
  overlay.css.position = 'fixed'
  behind.css.transform = 'translateZ(0)'
  const contained = read()
  assert.deepEqual([contained.visibleContentStart, contained.visibleContentEnd], [161, 361])
  assert.equal(measureFullAppScrollCoverage(ordinary,
    ['before-capture', 'after-capture'].map(phase => ({ phase, image: 'clipped.png', scrollAreas: [ordinary] })),
    [{ filename: 'clipped.png' }]).complete, false)
})

function serializedSweepContract(root, matrix) {
  const all = [], rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height })
  const make = (tag, id, box, parent = null) => {
    const node = { tagName: tag.toUpperCase(), localName: tag, namespaceURI: 'http://www.w3.org/1999/xhtml', id,
      parentElement: parent, children: [], isConnected: true, className: '', dataset: {}, box,
      textContent: id, innerText: id, type: tag === 'input' ? 'text' : '', disabled: false,
      clientLeft: 0, clientTop: 0, clientWidth: box.width, clientHeight: box.height,
      scrollWidth: box.width, scrollHeight: box.height, scrollTop: 0,
      css: { display: 'block', visibility: 'visible', opacity: '1', overflowX: 'visible', overflowY: 'visible', contain: 'none', contentVisibility: 'visible' },
      getBoundingClientRect() { return { ...this.box } }, getClientRects() { return [this.box] },
      getAttribute(name) { return name === 'aria-label' ? this.id : null },
      getAnimations() { return [] }, contains(other) { return other === this || this.children.some(child => child.contains(other)) },
      matches(selector) { return selector.split(',').some(value => {
        const part = value.trim()
        if (part === '*') return true
        if (part === ':disabled') return this.disabled
        if (part === '[data-ui-control]') return Boolean(this.dataset.uiControl)
        if (part.startsWith('#')) return this.id === part.slice(1)
        if (part.startsWith('[id=')) return this.id === JSON.parse(part.slice(4, -1))
        if (part.startsWith('.')) return this.className.split(' ').includes(part.slice(1))
        return this.localName === part
      }) },
      closest(selector) { for (let owner = this; owner; owner = owner.parentElement) if (owner.matches(selector)) return owner; return null },
      querySelectorAll(selector) { return all.filter(node => node !== this && this.contains(node) && node.matches(selector)) },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null },
      scrollIntoView() { throw Error('The initial contract anchor is already fully visible') },
      classList: { contains() { return false } },
    }
    parent?.children.push(node); all.push(node); return node
  }
  const html = make('html', '', rect(0, 0, matrix.viewport.width, matrix.viewport.height)); html.dataset.theme = matrix.theme
  const body = make('body', 'contract-body', rect(0, 0, matrix.viewport.width, matrix.viewport.height), html)
  const clip = make('div', 'contract-clip', rect(0, -327.921875, matrix.viewport.width, 455), body); clip.css.overflowY = 'hidden'
  const owner = make('div', 'contract-scroll', rect(10, -45.765625, 600, 218), clip)
  owner.css.overflowY = 'auto'; owner.scrollHeight = 800; owner.scrollTop = 180
  const page = make('section', 'contract-route', rect(20, -45, 500, 380.078125), owner); page.className = root.slice(1)
  const input = make('input', 'owned-select', rect(30, 35, 160, 40), page)
  input.dataset.uiControl = 'input'; input.className = 'app-ui-input ant-input'
  let fresh = false, pageReads = 0
  const update = () => {
    clip.box = rect(0, fresh ? 0 : -327.921875, matrix.viewport.width, 455)
    owner.box = rect(10, fresh ? 50 : -45.765625, 600, 218)
    page.box = rect(20, owner.box.top + 180.765625 - owner.scrollTop, 500, 380.078125)
    input.box = rect(30, page.box.top + 80, 160, 40)
  }
  owner.scrollTo = ({ top }) => { owner.scrollTop = Math.max(0, Math.min(owner.scrollHeight - owner.clientHeight, Math.round(top))); update() }
  const document = { documentElement: html, body, scrollingElement: html, compatMode: 'CSS1Compat', activeElement: input,
    querySelectorAll: selector => all.filter(node => node.matches(selector)),
    querySelector: selector => all.find(node => node.matches(selector)) ?? null,
    elementFromPoint: () => input }
  const globals = { document, innerWidth: matrix.viewport.width, innerHeight: matrix.viewport.height, devicePixelRatio: 1,
    getComputedStyle: node => node.css, requestAnimationFrame: callback => callback() }
  return { evaluate: async expression => {
    if (expression.startsWith('(()=>{const collectFullAppScrollOwners=' + collectFullAppScrollOwners.toString() + ';const page=')) {
      pageReads++
      // Model a changed clipped position between the initial surface list and
      // the producer's fresh read. Every sample is still the actual serialized
      // observer, with a genuine ancestor owner and its complete route extent.
      // This is a controlled DOM contract, not a claim of a native transition.
      if (pageReads === 5) { fresh = true; update() }
    }
    const result = await runInNewContext(expression, globals)
    return result && typeof result === 'object' ? JSON.parse(JSON.stringify(result)) : result
  } }
}

test('the real capture producer and full validator agree on the refreshed ancestor sweep while stale declared endpoints still fail', async () => {
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), route = ledger.groups.projects.routes[0]
  const matrix = clone(FULL_APP_MATRIX[0]), previous = ui.scenes.find(scene => scene.stateId === 'ready' && scene.theme === matrix.theme && scene.viewport.width === matrix.viewport.width)
  ui.scenes.splice(ui.scenes.indexOf(previous), 1)
  const f = serializedSweepContract(route.root, matrix), directory = mkdtempSync(path.join(tmpdir(), 'notepad-sweep-contract-'))
  const captures = [], budgets = [], report = { fullAppUi: ui }
  const shared = createFullAppUiShared({ evaluate: f.evaluate, report, routes: [route], matrix,
    windowReceipt: { nativeWindow: true, viewport: clone(matrix.viewport), requested: clone(matrix.viewport) },
    click: async () => { throw Error('Unexpected pointer input in sweep contract') }, cdp: { send: async () => { throw Error('Unexpected keyboard input in sweep contract') } },
    until: async (check, label, ...extra) => { budgets.push(extra); const value = await check(); assert.ok(value, label); return value },
    save() {}, capture: async (filename, guard) => {
      if (guard) await guard()
      const bytes = png(matrix.viewport.width, matrix.viewport.height), image = { filename, bytes: bytes.length, sha256: hash(bytes) }
      writeFileSync(path.join(directory, filename), bytes); captures.push(image); return image
    } })
  try {
    const scene = await shared.captureState({ routeId: route.id, stateId: 'ready', anchors: ['#owned-select'] })
    assert.equal(scene.complete, true); assert.equal(scene.images.length, 3); assert.equal(captures.length, 3)
    assert.equal(scene.scrollCoverage.length, 1)
    const covered = scene.scrollCoverage[0]
    assert.equal(covered.ancestor, true)
    assert.deepEqual([covered.requiredContentStart, covered.requiredContentEnd], [180.765625, 560.84375])
    assert.deepEqual(covered.initialRange, { start: 135, end: 388 })
    assert.deepEqual(covered.sweepRange, { start: 180, end: 343 })
    assert.deepEqual([covered.rangeStart, covered.rangeEnd], [180, 343])
    assert.deepEqual(covered.positions.map(position => position.requested), [180, 343])
    assert.equal(covered.step, 163); assert.equal(covered.complete, true); assert.deepEqual(covered.gaps, [])
    assert.ok(scene.rawSamples.every(sample => sample.scrollAreas[0].ancestor))
    assert.ok(budgets.every(value => value.length === 0))
    for (const image of captures) {
      const bytes = readFileSync(path.join(directory, image.filename))
      assert.equal(bytes.length, image.bytes); assert.equal(hash(bytes), image.sha256)
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    }
    assert.equal(validateFullAppUiEvidence(ui, ledger), ui)
    for (const [field, stale] of [['rangeStart', 135], ['rangeEnd', 388]]) {
      const invalid = clone(ui), target = invalid.scenes.find(item => item.images[0].filename === scene.images[0].filename)
      target.scrollCoverage[0][field] = stale
      assert.throws(() => validateFullAppUiEvidence(invalid, ledger))
    }
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

import { parse as parseNavigationRowSource } from '@babel/parser'
import { transformSync as transformNavigationRowJsx } from 'esbuild'
import { createElement as createNavigationRowElement } from 'react'
import { renderToStaticMarkup as renderNavigationRowMarkup } from 'react-dom/server'
import { JSDOM as NavigationRowDom } from 'jsdom'

let navigationRowTemplate
function productionNavigationRow(file) {
  if (!navigationRowTemplate) {
    const source = readFileSync(new URL('../src/components/FileList.jsx', import.meta.url), 'utf8')
    const syntax = parseNavigationRowSource(source, { sourceType: 'module', plugins: ['jsx'] })
    const declaration = syntax.program.body.flatMap(node => node.type === 'VariableDeclaration' ? node.declarations : [])
      .find(node => node.id.name === 'FileNode')
    const returned = declaration?.init.body.body.find(node => node.type === 'ReturnStatement')?.argument
    const component = syntax.program.body.find(node => node.type === 'ExportDefaultDeclaration' && node.declaration.id?.name === 'FileList')?.declaration
    const removeExtension = component?.body.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === 'removeExtension')
    assert.equal(returned?.type, 'JSXElement'); assert.ok(removeExtension)
    navigationRowTemplate = {
      jsx: transformNavigationRowJsx('(' + source.slice(returned.start, returned.end) + ')',
        { loader: 'jsx', jsxFactory: 'React.createElement', target: 'es2022' }).code,
      removeExtension: runInNewContext('(' + source.slice(removeExtension.start, removeExtension.end) + ')'),
    }
  }
  // Evaluate the actual FileNode return and its actual filename transformation.
  // Only unrelated action buttons become inert HTML buttons. No application,
  // native pointer, React state transition or installed acceptance is simulated.
  const element = runInNewContext(navigationRowTemplate.jsx, {
    React: { createElement: createNavigationRowElement }, UiButton: 'button', node: file,
    ref: null, level: 0, isSelected: false, isKeyboardFocused: false, isExpanded: false,
    isDragging: false, dragClass: '', folderState: 0, removeExtension: navigationRowTemplate.removeExtension,
    onSelect() {}, onContextMenu() {}, onRename() {}, onDelete() {},
  })
  const dom = new NavigationRowDom('<div class="file-list">' + renderNavigationRowMarkup(element) + '</div>')
  return dom.window.document.querySelector('[data-file-id]')
}

for (const pinned of [false, true]) test('owned navigation accepts the production FileNode title attribute with extension-hidden display' + (pinned ? ' and a pin child' : ''), async () => {
  const f = ownedNavigationContract(); f.fixture.alternate.is_pinned = pinned
  const row = productionNavigationRow(f.fixture.alternate), title = row.querySelector('.title')
  assert.equal(row.getAttribute('data-file-id'), f.fixture.alternate.id)
  assert.equal(title.getAttribute('title'), f.fixture.alternate.title)
  assert.equal(title.textContent, (pinned ? '⭐' : '') + f.fixture.alternate.title.slice(0, -3))
  assert.equal(Boolean(title.querySelector('.pin-icon')), pinned)
  const receipt = await prepareNavigationNoteSelection(f.context, f.fixture.alternate)
  assert.equal(receipt.complete, true); assert.equal(receipt.latest.ownedEditor, f.fixture.alternate.id)
  assert.equal(f.clicks.length, 1); assert.ok(receipt.events.some(event => event.type === 'click' && event.trusted))
  assert.deepEqual(f.waits.map(wait => wait.budgets), [[]])
})

const invalidProductionNavigationRows = [
  ['forged full-title metadata despite matching display text', (row, file) => {
    const title = row.querySelector('.title'); title.setAttribute('title', 'foreign.md'); title.textContent = file.title
  }],
  ['a different painted title despite exact full-title metadata', row => { row.querySelector('.title').textContent = 'foreign visible note' }],
  ['missing full-title metadata', row => row.querySelector('.title').removeAttribute('title')],
  ['a different file id', row => row.setAttribute('data-file-id', 'foreign')],
  ['a missing row', row => row.remove()],
  ['a missing title node', row => row.querySelector('.title').remove()],
  ['an ambiguous duplicate row', row => row.after(row.cloneNode(true))],
  ['a foreign nearest row owner', row => {
    const title = row.querySelector('.title'), owner = row.ownerDocument.createElement('div')
    owner.setAttribute('data-file-id', 'foreign'); title.before(owner); owner.append(title)
  }],
]
for (const [name, mutate] of invalidProductionNavigationRows) test('owned navigation refuses ' + name + ' before any native click', async () => {
  const f = ownedNavigationContract({ onRow: (row, file) => { if (file.id === 'alternate') mutate(row, file) } })
  await assert.rejects(prepareNavigationNoteSelection(f.context, f.fixture.alternate), /Navigation readiness requires the exact owned row title/)
  assert.equal(f.clicks.length, 0); assert.equal(f.waits.length, 0)
  assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
})

test('a real production row title cannot waive the original owned editor body after its click', async () => {
  const f = ownedNavigationContract({ onClick: state => { state.bodyOverride = 'foreign body without the owned marker' } })
  await assert.rejects(prepareNavigationNoteSelection(f.context, f.fixture.alternate), /Actual editor did not finish preparing the owned navigation note/)
  assert.equal(f.clicks.length, 1); assert.equal(f.report.fullAppUi.navigationReadiness[0].complete, false)
  assert.equal(f.report.fullAppUi.navigationReadiness[0].latest.ownedEditor, null)
  assert.deepEqual(f.waits.map(wait => wait.budgets), [[]])
})

import { ensureFullAppTargetVisible, withinActualClientPort } from './full-app-ui-shared.mjs'

function productionHistoryFeedbackContract() {
  const source = readFileSync(new URL('../src/components/SyncConflictHistoryPanel.jsx', import.meta.url), 'utf8')
  const driver = readFileSync(new URL('./full-app-ui-local-sync-lab.mjs', import.meta.url), 'utf8')
  const find = (syntax, predicate) => {
    const found = []
    const walk = node => {
      if (!node || typeof node !== 'object') return
      if (predicate(node)) found.push(node)
      for (const [key, value] of Object.entries(node)) if (!['loc', 'start', 'end', 'comments'].includes(key)) {
        if (Array.isArray(value)) value.forEach(walk)
        else if (value && typeof value === 'object') walk(value)
      }
    }
    walk(syntax); return found
  }
  const syntax = parseNavigationRowSource(source, { sourceType: 'module', plugins: ['jsx'] })
  const classIs = (node, value) => node.type === 'JSXElement' && node.openingElement.attributes.some(attribute =>
    attribute.type === 'JSXAttribute' && attribute.name.name === 'className' && attribute.value?.value === value)
  const feedback = find(syntax, node => classIs(node, 'sync-conflict-history-feedback'))
  const sections = find(syntax, node => classIs(node, 'sync-conflict-history-body'))
  assert.equal(feedback.length, 2); assert.equal(sections.length, 1)
  const state = { phase: 'ready', loadedRows: Array(26).fill({}), rows: Array(26).fill({}),
    snapshot: { hasMore: false }, isComposing: false, selection: { matched: 26, loaded: 26, narrowed: false } }
  for (const name of ['result', 'searchMessage']) {
    const expressions = find(syntax, node => node.type === 'VariableDeclarator' && node.id.name === name)
    assert.equal(expressions.length, 1)
    state[name] = runInNewContext('(' + source.slice(expressions[0].init.start, expressions[0].init.end) + ')', state)
  }
  const section = sections[0], jsx = source.slice(section.openingElement.start, section.openingElement.end) +
    feedback.map(node => source.slice(node.start, node.end)).join('') + source.slice(section.closingElement.start, section.closingElement.end)
  const compiled = transformNavigationRowJsx('(' + jsx + ')', { loader: 'jsx', jsxFactory: 'React.createElement', target: 'es2022' }).code
  const element = runInNewContext(compiled, { ...state, React: { createElement: createNavigationRowElement },
    titleID: 'history-title', feedbackID: 'history-result', searchResultID: 'history-search' })
  const dom = new NavigationRowDom('<!doctype html>' + renderNavigationRowMarkup(element)), document = dom.window.document
  const routeSyntax = parseNavigationRowSource(driver, { sourceType: 'module' })
  const shots = find(routeSyntax, node => node.type === 'CallExpression' && node.callee.name === 'shot' &&
    node.arguments[0]?.value === 'lab-sync-history' && node.arguments[1]?.value === 'earlier-records')
  const roots = find(routeSyntax, node => node.type === 'VariableDeclarator' && node.id.name === 'historyRoot')
  assert.equal(shots.length, 1); assert.equal(roots.length, 1)
  const anchors = runInNewContext(driver.slice(shots[0].arguments[2].start, shots[0].arguments[2].end), { historyRoot: roots[0].init.value })
  const requiredText = runInNewContext(driver.slice(shots[0].arguments[3].start, shots[0].arguments[3].end))
  assert.equal(anchors.length, 1)
  const scrolls = []
  // Positive deterministic boxes exercise the actual uniqueness/scroll guard;
  // they are controlled DOM inputs, not a claim of native measured geometry.
  for (const node of document.querySelectorAll('.sync-conflict-history-feedback')) {
    const top = node.id === 'history-result' ? 600 : 30
    node.getBoundingClientRect = () => ({ left: 20, top, right: 320, bottom: top + 24, width: 300, height: 24 })
    node.scrollIntoView = options => scrolls.push({ id: node.id, options })
  }
  const ensure = selector => runInNewContext(`(${ensureFullAppTargetVisible.toString()})(${JSON.stringify(selector)},${withinActualClientPort.toString()},()=>({bounds:{left:0,top:0,right:704,bottom:455,width:704,height:455},local:()=>({x:'visible',y:'visible'})}))`,
    { document, getComputedStyle: node => dom.window.getComputedStyle(node) })
  return { document, selector: anchors[0], requiredText: [...requiredText], scrolls, ensure }
}

test('local-sync production feedback keeps the original ambiguous class selector rejected', () => {
  const f = productionHistoryFeedbackContract(), nodes = f.document.querySelectorAll('.sync-conflict-history-feedback')
  assert.equal(nodes.length, 2); assert.equal(nodes[0].getAttribute('role'), 'status'); assert.equal(nodes[1].getAttribute('role'), 'status')
  assert.equal(nodes[0].hasAttribute('data-history-search-feedback'), false)
  assert.equal(nodes[1].hasAttribute('data-history-search-feedback'), true)
  assert.throws(() => f.ensure('.sync-conflict-history-feedback'), /Missing or ambiguous actual scroll target/)
  assert.deepEqual(f.scrolls, [])
})

test('local-sync production feedback uses the actual earlier-records anchor for the unique complete read status', () => {
  const f = productionHistoryFeedbackContract(), nodes = f.document.querySelectorAll(f.selector)
  assert.equal(nodes.length, 1); assert.equal(nodes[0].id, 'history-result')
  assert.equal(nodes[0].hasAttribute('data-history-search-feedback'), false)
  assert.deepEqual(f.requiredText, ['已读取 26 条记录'])
  assert.ok(nodes[0].textContent.includes(f.requiredText[0]))
  assert.equal(f.ensure(f.selector), true)
  assert.equal(f.scrolls.length, 1); assert.equal(f.scrolls[0].id, 'history-result')
  assert.deepEqual(JSON.parse(JSON.stringify(f.scrolls[0].options)), { block: 'center', inline: 'nearest', behavior: 'instant' })
})

test('local-sync production feedback refuses a missing or duplicate read status instead of selecting the search status', () => {
  for (const duplicate of [false, true]) {
    const f = productionHistoryFeedbackContract(), result = f.document.getElementById('history-result')
    if (duplicate) {
      const copy = result.cloneNode(true); copy.getBoundingClientRect = result.getBoundingClientRect
      copy.scrollIntoView = result.scrollIntoView; result.after(copy)
    } else result.remove()
    assert.throws(() => f.ensure(f.selector), /Missing or ambiguous actual scroll target/)
    assert.deepEqual(f.scrolls, [])
  }
})

// Filesystem/JSON contracts for the storage adapter. These are deliberately
// synthetic observations, not native images, page execution or acceptance.
import { mkdirSync as storageMkdir, renameSync as storageRename, unlinkSync as storageUnlink,
  symlinkSync as storageSymlink, linkSync as storageLink, lstatSync as storageStat } from 'node:fs'
import { FULL_APP_STORAGE_FORMAT, createFullAppEvidenceWriter, createFullAppEvidenceCache,
  readFullAppEvidence, fullAppEvidenceFingerprint } from './full-app-ui-storage.mjs'

const storageJSON = value => JSON.parse(JSON.stringify(value))
function storageReport(group = 'projects') {
  return { schemaVersion: 1, complete: false, group, productCommit: 'a'.repeat(40), productTree: 'b'.repeat(40),
    verifierCommit: 'c'.repeat(40), startedAt: '2026-11-12T00:00:00.000Z',
    runner: { runID: 'storage-contract', runAttempt: '1', job: 'full-application-ui', group },
    sourceFiles: { verifier: { 'scripts/full-app-ui-storage.mjs': 'd'.repeat(40) } },
    fullAppUi: { complete: false, scenes: [], events: [], unknownUI: { keep: [null, false, 0, '', '中文'] } },
    unknownRoot: { filename: '../../ordinary-data.json', kind: 'raw', sha256: 'e'.repeat(64), nested: [undefined, -0, NaN] } }
}
function storageScene(index = 0, group = 'projects') {
  return { group, routeId: 'contract-' + index, stateId: 'ready', theme: 'light', viewport: { width: 704, height: 455 },
    root: '.storage-contract-' + index, complete: false, geometry: { valid: false, failures: [] }, rawSamples: [],
    unknownScene: { text: 'all metadata kept', omittedByJSON: undefined, values: [1, null, true] } }
}
function storageSample(phase, marker = 'owned') {
  return { phase, image: 'contract.png', root: '.storage-contract-0',
    controls: [{ selector: '#owned', marker, width: 40, height: 40, disabled: false }],
    scrollAreas: [{ visibleContentStart: 0, visibleContentEnd: 455 }],
    extraRaw: { marker, empty: [], nested: { keep: '完整' }, omittedByJSON: undefined }, text: undefined }
}
function storageCase(group = 'projects') {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-segmented-contract-'))
  const filename = path.join(directory, 'full-app-ui-installed.json'), report = storageReport(group)
  const writer = createFullAppEvidenceWriter(filename, report)
  const scene = storageScene(0, group); report.fullAppUi.scenes.push(scene); writer.save()
  const cleanup = () => rmSync(directory, { recursive: true, force: true })
  return { directory, filename, report, writer, scene, cleanup }
}
function storagePair(f, scene = f.scene) {
  for (const phase of ['before-capture', 'after-capture']) { f.writer.appendRaw(scene, storageSample(phase)); f.writer.save() }
}
function storageFinish(f) {
  for (const scene of f.report.fullAppUi.scenes) if (!Object.isFrozen(scene)) {
    scene.geometry = { valid: true, failures: [] }; scene.complete = true; f.writer.save(); f.writer.sealScene(scene)
  }
  f.report.fullAppUi.complete = true; f.report.complete = true; f.writer.save()
  return { complete: true, report: fullAppEvidenceFingerprint(f.filename), storage: f.writer.receipt() }
}
function storageManifest(f) { return JSON.parse(readFileSync(f.filename, 'utf8')) }
function storageWriteManifest(f, manifest) { writeFileSync(f.filename, JSON.stringify(manifest) + '\n') }
function storagePartPath(f, ref) { return path.join(f.directory, ...ref.file.split('/')) }
function storageRehashPart(f, ref, mutate) {
  const part = JSON.parse(readFileSync(storagePartPath(f, ref), 'utf8')); mutate(part)
  const bytes = Buffer.from(JSON.stringify(part) + '\n'), digest = hash(bytes)
  ref.sha256 = digest; ref.bytes = bytes.length
  ref.file = 'full-app-ui-installed.json.parts/' + ref.kind + '-' + digest + '.json'
  writeFileSync(storagePartPath(f, ref), bytes)
}

test('segmented checkpoints preserve every JSON-domain field, raw order and incomplete failure observation', () => {
  const f = storageCase()
  try {
    storagePair(f)
    f.scene.geometry.failures.push({ message: 'original rejection', actual: 16, expected: 40, detail: { retained: true } })
    f.scene.failureImage = { filename: 'failure.png', bytes: 1234, sha256: 'f'.repeat(64) }
    f.report.fullAppUi.events.push({ type: 'keydown', key: 'Tab', trusted: true, extra: { untouched: 'event' } })
    f.report.unknownRoot.more = { missing: undefined, numeric: Infinity, list: ['one', undefined, 'three'] }
    f.writer.save()
    const loaded = readFullAppEvidence(f.filename)
    assert.deepEqual(storageJSON(loaded.report), storageJSON(f.report))
    assert.ok(Array.isArray(loaded.report.fullAppUi.scenes))
    assert.ok(Array.isArray(loaded.report.fullAppUi.scenes[0].rawSamples))
    assert.ok(Array.isArray(loaded.report.fullAppUi.events))
    assert.deepEqual(loaded.report.fullAppUi.scenes[0].rawSamples.map(sample => sample.phase), ['before-capture', 'after-capture'])
    assert.equal(loaded.report.complete, false)
    assert.throws(() => f.writer.receipt(), /incomplete/)
    assert.equal(storageManifest(f).format, FULL_APP_STORAGE_FORMAT)
  } finally { f.cleanup() }
})

test('each checkpoint retains mutable globals, changed old events and whole event-array replacement', () => {
  const f = storageCase(), cache = createFullAppEvidenceCache()
  try {
    storagePair(f)
    f.report.fullAppUi.events = Array.from({ length: 2051 }, (_, index) => ({ type: 'click', index, trusted: true }))
    f.writer.save()
    const first = readFullAppEvidence(f.filename, { cache })
    assert.equal(first.report.fullAppUi.events.length, 2051)
    f.report.fullAppUi.events[0].trusted = false
    f.report.fullAppUi.events[1024].extra = { retained: 'changed old event' }
    f.report.fullAppUi.extraStatus = { pending: true }; f.writer.save()
    const changed = readFullAppEvidence(f.filename, { cache })
    assert.deepEqual(storageJSON(changed.report), storageJSON(f.report))
    assert.equal(first.report.fullAppUi.events[0].trusted, true, 'An earlier committed snapshot stays unchanged')
    f.report.fullAppUi.events = [{ type: 'change', trusted: true, files: ['fixture.json'] }]
    f.report.fullAppUi.extraStatus.pending = false; f.writer.save()
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename, { cache }).report), storageJSON(f.report))
  } finally { f.cleanup() }
})

test('completed scene metadata and raw payloads are neither rewritten nor reread by later checkpoints or identity scans', () => {
  const f = storageCase()
  try {
    storagePair(f)
    for (let index = 1; index < 3; index++) {
      const scene = storageScene(index); f.report.fullAppUi.scenes.push(scene); f.writer.save(); storagePair(f, scene)
    }
    for (const scene of f.report.fullAppUi.scenes) {
      scene.complete = true; scene.geometry = { valid: true, failures: [] }; f.writer.save(); f.writer.sealScene(scene)
    }
    const sealed = f.writer.statistics()
    assert.equal(sealed.sceneParts, 3); assert.equal(sealed.rawParts, 6)
    assert.equal(sealed.activeScenes, 0)
    for (let index = 0; index < 24; index++) {
      f.report.currentDiagnostic = { index, message: 'new mutable checkpoint' }
      assert.equal(f.report.fullAppUi.scenes.some(scene => scene.routeId === 'contract-2' && scene.stateId === 'ready' && scene.theme === 'light' && scene.viewport.width === 704), true)
      f.writer.save()
    }
    const later = f.writer.statistics()
    for (const key of ['rawParts', 'rawBytes', 'sceneParts', 'sceneBytes', 'partBytes']) assert.equal(later[key], sealed[key])
    assert.deepEqual(later.reads, sealed.reads, 'Identity scans and checkpoints must not read completed scene parts')
    assert.ok(later.checkpointBytes > sealed.checkpointBytes, 'Small manifests still commit every call; they are not silently throttled')
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  } finally { f.cleanup() }
})

test('shared readers retain one complete scene and one event group without stale checkpoint values', () => {
  const a = storageCase('projects'), b = storageCase('research'), cache = createFullAppEvidenceCache()
  try {
    storagePair(a); storagePair(b)
    a.report.fullAppUi.events = [{ group: 'projects' }]; b.report.fullAppUi.events = [{ group: 'research' }]
    a.writer.save(); b.writer.save()
    const left = readFullAppEvidence(a.filename, { cache }), right = readFullAppEvidence(b.filename, { cache })
    const first = left.report.fullAppUi.scenes[0].rawSamples
    assert.equal(first.length, 2); assert.equal(left.report.fullAppUi.events[0].group, 'projects')
    assert.equal(left.report.fullAppUi.scenes[0].rawSamples, first)
    assert.equal(right.report.fullAppUi.scenes[0].rawSamples.length, 2)
    assert.equal(right.report.fullAppUi.events[0].group, 'research')
    assert.deepEqual([cache.state().retainedScenes, cache.state().retainedEventGroups], [1, 1])
    assert.deepEqual(left.report.fullAppUi.scenes[0].rawSamples, first)
    a.scene.unknownScene.text = 'changed active metadata'; a.writer.save()
    const later = readFullAppEvidence(a.filename, { cache })
    assert.equal(later.report.fullAppUi.scenes[0].unknownScene.text, 'changed active metadata')
    assert.equal(left.report.fullAppUi.scenes[0].unknownScene.text, 'all metadata kept')
  } finally { a.cleanup(); b.cleanup() }
})

test('accepted storage binds the manifest and every part and refuses unsaved live evidence', () => {
  const f = storageCase()
  try {
    storagePair(f); const accepted = storageFinish(f)
    const loaded = readFullAppEvidence(f.filename, { accepted })
    assert.deepEqual(storageJSON(loaded.report), storageJSON(f.report))
    assert.equal(accepted.storage.parts.count, 3)
    assert.equal(accepted.storage.rawSamples, 2)
    f.report.newDiagnostic = 'not yet checkpointed'
    assert.throws(() => f.writer.receipt(), /last complete checkpoint/)
    f.writer.save()
    assert.throws(() => readFullAppEvidence(f.filename, { accepted }), /Accepted manifest bytes differ/)
    const newer = { complete: true, report: fullAppEvidenceFingerprint(f.filename), storage: f.writer.receipt() }
    assert.equal(readFullAppEvidence(f.filename, { accepted: newer }).report.newDiagnostic, 'not yet checkpointed')
    const wrongClosure = storageJSON(newer); wrongClosure.storage.parts.sha256 = '0'.repeat(64)
    assert.throws(() => readFullAppEvidence(f.filename, { accepted: wrongClosure }), /closure differs/)
  } finally { f.cleanup() }
})

test('a failed scene seal leaves the original scene writable and later failure evidence fully checkpointed', () => {
  const f = storageCase()
  try {
    storagePair(f)
    f.scene.complete = true; f.scene.geometry = { valid: true, failures: [] }; f.writer.save()
    const preceding = readFileSync(f.filename), original = f.scene
    storageMkdir(f.filename + '.next')
    assert.throws(() => f.writer.sealScene(original))
    assert.equal(f.report.fullAppUi.scenes[0], original); assert.equal(Object.isFrozen(original), false)
    assert.deepEqual(readFileSync(f.filename), preceding, 'Failed publication must leave the preceding complete checkpoint')
    assert.ok(storageStat(f.filename + '.next').isDirectory(), 'Unexpected staging evidence is not erased')
    rmSync(f.filename + '.next', { recursive: true })
    // These are the existing captureState catch fields, on the SAME object.
    original.geometry.failures.push({ message: 'original seal write refusal', actual: 'EEXIST' })
    original.failureImage = { filename: 'failure.png', bytes: 1500, sha256: '4'.repeat(64) }
    f.report.fullAppUi.error = { message: 'original seal write refusal' }; f.writer.save()
    const loaded = readFullAppEvidence(f.filename)
    assert.deepEqual(storageJSON(loaded.report), storageJSON(f.report))
    assert.equal(loaded.report.fullAppUi.scenes[0].geometry.failures[0].message, 'original seal write refusal')
    assert.equal(f.writer.statistics().activeScenes, 1)
    assert.throws(() => f.writer.receipt(), /incomplete/)
  } finally { f.cleanup() }
})

test('an interrupted active checkpoint cannot accept an orphan raw part or erase the prior observation', () => {
  const f = storageCase()
  try {
    f.writer.appendRaw(f.scene, storageSample('before-capture')); f.writer.save()
    const before = storageJSON(readFullAppEvidence(f.filename).report)
    f.writer.appendRaw(f.scene, storageSample('after-capture'))
    storageMkdir(f.filename + '.next')
    assert.throws(() => f.writer.save())
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), before)
    assert.throws(() => f.writer.receipt(), /incomplete/)
    rmSync(f.filename + '.next', { recursive: true }); f.writer.save()
    assert.equal(readFullAppEvidence(f.filename).report.fullAppUi.scenes[0].rawSamples.length, 2)
  } finally { f.cleanup() }
})

test('missing, truncated and changed raw-part bytes are refused before reconstructed observations are returned', () => {
  for (const change of ['missing', 'truncated', 'changed']) {
    const f = storageCase()
    try {
      storagePair(f)
      const ref = storageManifest(f).scenes[0].value.rawSamples[0], target = storagePartPath(f, ref), bytes = readFileSync(target)
      if (change === 'missing') storageUnlink(target)
      else if (change === 'truncated') writeFileSync(target, bytes.subarray(0, bytes.length - 1))
      else { bytes[bytes.indexOf('owned')] ^= 1; writeFileSync(target, bytes) }
      assert.throws(() => readFullAppEvidence(f.filename), /ENOENT|truncated|digest differs/)
    } finally { f.cleanup() }
  }
})

test('duplicate, reordered, missing-tail and wrong-scene references cannot become raw evidence arrays', () => {
  for (const mutate of [
    manifest => { const refs = manifest.scenes[0].value.rawSamples; refs[1] = storageJSON(refs[0]) },
    manifest => manifest.scenes[0].value.rawSamples.reverse(),
    manifest => manifest.scenes[0].value.rawSamples.pop(),
    manifest => { manifest.scenes[0].index = 1 },
    manifest => manifest.scenes.pop(),
  ]) {
    const f = storageCase()
    try { storagePair(f); const manifest = storageManifest(f); mutate(manifest); storageWriteManifest(f, manifest); assert.throws(() => readFullAppEvidence(f.filename)) }
    finally { f.cleanup() }
  }
})

test('rehashing cannot disguise a foreign part owner, scene ordinal or changed capture phase', () => {
  for (const mutate of [
    part => { part.owner = '0'.repeat(64) },
    part => { part.context.scene.index++ },
    part => { part.value.phase = 'after-capture' },
    part => { part.value.image = 'foreign.png' },
  ]) {
    const f = storageCase()
    try {
      storagePair(f); const manifest = storageManifest(f), ref = manifest.scenes[0].value.rawSamples[0]
      storageRehashPart(f, ref, mutate); storageWriteManifest(f, manifest)
      assert.throws(() => readFullAppEvidence(f.filename), /another run\/source|context differs|phase\/image differs/)
    } finally { f.cleanup() }
  }
})

test('raw parts from another real storage instance are refused even with the same scene and report identities', () => {
  const a = storageCase(), b = storageCase()
  try {
    storagePair(a); storagePair(b)
    const manifest = storageManifest(a), foreign = storageManifest(b).scenes[0].value.rawSamples[0]
    writeFileSync(storagePartPath(a, foreign), readFileSync(storagePartPath(b, foreign)))
    manifest.scenes[0].value.rawSamples[0] = foreign; storageWriteManifest(a, manifest)
    assert.throws(() => readFullAppEvidence(a.filename), /another run\/source/)
  } finally { a.cleanup(); b.cleanup() }
})

test('part path traversal, absolute paths, directory links and hard-link aliases are refused', () => {
  for (const file of ['../outside.json', '/absolute.json', 'C:\\outside.json', 'full-app-ui-installed.json.parts/../alias.json']) {
    const f = storageCase()
    try {
      storagePair(f); const manifest = storageManifest(f)
      manifest.scenes[0].value.rawSamples[0].file = file; storageWriteManifest(f, manifest)
      assert.throws(() => readFullAppEvidence(f.filename), /escapes or aliases/)
    } finally { f.cleanup() }
  }
  const linked = storageCase(), aliased = storageCase()
  try {
    storagePair(linked)
    const parts = linked.filename + '.parts', moved = path.join(linked.directory, 'original-parts')
    storageRename(parts, moved); storageSymlink(moved, parts, 'junction')
    assert.throws(() => readFullAppEvidence(linked.filename), /directory must not be a link/)
    storagePair(aliased)
    const ref = storageManifest(aliased).scenes[0].value.rawSamples[0]
    storageLink(storagePartPath(aliased, ref), path.join(aliased.directory, 'same-inode.json'))
    assert.throws(() => readFullAppEvidence(aliased.filename), /not an alias/)
  } finally { linked.cleanup(); aliased.cleanup() }
})

test('event chunks retain their full declared tail and reject reordered, missing or altered bytes', () => {
  for (const change of ['reorder', 'missing-tail', 'bytes']) {
    const f = storageCase()
    try {
      f.report.fullAppUi.events = Array.from({ length: 1030 }, (_, index) => ({ index, type: 'keydown', key: 'Tab', trusted: true }))
      f.writer.save(); const manifest = storageManifest(f)
      if (change === 'reorder') manifest.events.parts.reverse()
      else if (change === 'missing-tail') manifest.events.parts.pop()
      else {
        const ref = manifest.events.parts[0], target = storagePartPath(f, ref), bytes = readFileSync(target)
        bytes[bytes.indexOf('keydown')] ^= 1; writeFileSync(target, bytes)
      }
      storageWriteManifest(f, manifest)
      assert.throws(() => readFullAppEvidence(f.filename), /context differs|tail was omitted|digest differs/)
    } finally { f.cleanup() }
  }
})

test('unsupported storage versions, changed source bindings and premature complete manifests are refused', () => {
  for (const mutate of [
    manifest => { manifest.storageVersion = 2 },
    manifest => { manifest.body.verifierCommit = '9'.repeat(40) },
    manifest => { manifest.body.complete = true },
  ]) {
    const f = storageCase()
    try { storagePair(f); const manifest = storageManifest(f); mutate(manifest); storageWriteManifest(f, manifest); assert.throws(() => readFullAppEvidence(f.filename)) }
    finally { f.cleanup() }
  }
})

test('acknowledged raw snapshots cannot be silently mutated, replaced or reordered before a later save', () => {
  const f = storageCase()
  try {
    const input = storageSample('before-capture'); f.writer.appendRaw(f.scene, input); f.writer.save()
    input.extraRaw.nested.keep = 'later source mutation'
    assert.equal(f.scene.rawSamples[0].extraRaw.nested.keep, '完整')
    assert.throws(() => { f.scene.rawSamples[0].extraRaw.nested.keep = 'forged' }, TypeError)
    f.writer.appendRaw(f.scene, storageSample('after-capture')); f.writer.save()
    const before = readFileSync(f.filename); f.scene.rawSamples.reverse()
    assert.throws(() => f.writer.save(), /replaced or reordered/)
    assert.deepEqual(readFileSync(f.filename), before)
  } finally { f.cleanup() }
})

test('the original capture producer and full validator retain all observations through sealed storage', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-storage-producer-'))
  const filename = path.join(directory, 'full-app-ui-installed.json')
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), route = ledger.groups.projects.routes[0]
  const matrix = clone(FULL_APP_MATRIX[0]), previous = ui.scenes.find(scene => scene.stateId === 'ready' && scene.theme === matrix.theme && scene.viewport.width === matrix.viewport.width)
  ui.scenes.splice(ui.scenes.indexOf(previous), 1)
  const report = storageReport(); report.fullAppUi = ui
  const writer = createFullAppEvidenceWriter(filename, report)
  try {
    writer.save(); for (const scene of ui.scenes) writer.sealScene(scene)
    const nativeContract = serializedSweepContract(route.root, matrix), captures = [], budgets = []
    const shared = createFullAppUiShared({ evaluate: nativeContract.evaluate, report, routes: [route], matrix, evidenceStore: writer,
      windowReceipt: { nativeWindow: true, viewport: clone(matrix.viewport), requested: clone(matrix.viewport) },
      click: async () => { throw Error('Unexpected pointer input in storage contract') },
      cdp: { send: async () => { throw Error('Unexpected keyboard input in storage contract') } },
      until: async (check, label, ...extra) => { budgets.push(extra); const value = await check(); assert.ok(value, label); return value },
      save: () => writer.save(), capture: async (name, guard) => {
        if (guard) await guard()
        const bytes = png(matrix.viewport.width, matrix.viewport.height), image = { filename: name, bytes: bytes.length, sha256: hash(bytes) }
        writeFileSync(path.join(directory, name), bytes); captures.push(image); return image
      } })
    const scene = await shared.captureState({ routeId: route.id, stateId: 'ready', anchors: ['#owned-select'] })
    assert.equal(scene, ui.scenes.at(-1)); assert.equal(Object.isFrozen(scene), true)
    assert.equal(scene.images.length, 3); assert.equal(captures.length, 3)
    assert.ok(budgets.every(value => value.length === 0))
    assert.equal(validateFullAppUiEvidence(ui, ledger), ui)
    const loaded = readFullAppEvidence(filename).report
    assert.deepEqual(storageJSON(loaded), storageJSON(report))
    assert.equal(validateFullAppUiEvidence(loaded.fullAppUi, ledger), loaded.fullAppUi)
    const missing = storageJSON(loaded.fullAppUi)
    missing.scenes.at(-1).rawSamples = missing.scenes.at(-1).rawSamples.filter(sample => sample.phase !== 'after-capture')
    assert.throws(() => validateFullAppUiEvidence(missing, ledger))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('legacy JSON remains explicit JSON-domain data and file fingerprints keep exact binary byte identity', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-storage-legacy-'))
  try {
    const filename = path.join(directory, 'legacy.json'), legacy = { complete: true,
      rawSamples: [{ file: '../ordinary.json', kind: 'raw', value: ['keep', null] }],
      ui: { events: [{ type: 'click', trusted: true }] }, unknown: '旧格式原值' }
    writeFileSync(filename, JSON.stringify(legacy, null, 2) + '\n')
    const accepted = { complete: true, report: fullAppEvidenceFingerprint(filename) }
    assert.deepEqual(readFullAppEvidence(filename, { accepted }).report, legacy)
    assert.equal(readFullAppEvidence(filename).storage, null)
    assert.throws(() => readFullAppEvidence(filename, { accepted: { ...accepted, storage: {} } }), /Legacy JSON/)
    const binary = path.join(directory, 'binary.bin'), bytes = Buffer.alloc(600001)
    for (let index = 0; index < bytes.length; index++) bytes[index] = index % 251
    writeFileSync(binary, bytes)
    assert.deepEqual(fullAppEvidenceFingerprint(binary), { filename: 'binary.bin', bytes: bytes.length, sha256: hash(bytes) })
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('the original capture catch preserves a seal IO error and its failure PNG on the same active scene', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-storage-seal-failure-'))
  const filename = path.join(directory, 'full-app-ui-installed.json'), ledger = ledgerFixture()
  const ui = uiFixture('projects', ledger), route = ledger.groups.projects.routes[0], matrix = clone(FULL_APP_MATRIX[0])
  const previous = ui.scenes.find(scene => scene.stateId === 'ready' && scene.theme === matrix.theme && scene.viewport.width === matrix.viewport.width)
  ui.scenes.splice(ui.scenes.indexOf(previous), 1)
  const report = storageReport(); report.fullAppUi = ui
  const writer = createFullAppEvidenceWriter(filename, report)
  let originalFailure, originalScene
  try {
    writer.save(); for (const scene of ui.scenes) writer.sealScene(scene)
    const evidenceStore = { appendRaw: writer.appendRaw, sealScene(scene) {
      originalScene = scene; storageMkdir(filename + '.next')
      try { return writer.sealScene(scene) }
      catch (error) { originalFailure = error; throw error }
      finally { rmSync(filename + '.next', { recursive: true }) }
    } }
    const contract = serializedSweepContract(route.root, matrix)
    const shared = createFullAppUiShared({ evaluate: contract.evaluate, report, routes: [route], matrix, evidenceStore,
      windowReceipt: { nativeWindow: true, viewport: clone(matrix.viewport), requested: clone(matrix.viewport) },
      click() { throw Error('Unexpected pointer input') }, cdp: { send() { throw Error('Unexpected keyboard input') } },
      until: async (check, label) => { const value = await check(); assert.ok(value, label); return value },
      save: () => writer.save(), capture: async (name, guard) => {
        if (guard) await guard()
        const bytes = png(matrix.viewport.width, matrix.viewport.height)
        writeFileSync(path.join(directory, name), bytes)
        return { filename: name, bytes: bytes.length, sha256: hash(bytes) }
      } })
    await assert.rejects(shared.captureState({ routeId: route.id, stateId: 'ready', anchors: ['#owned-select'] }), error => error === originalFailure)
    assert.ok(originalFailure); assert.equal(ui.scenes.at(-1), originalScene)
    assert.equal(Object.isFrozen(originalScene), false)
    assert.equal(originalScene.geometry.failures.length, 1)
    assert.equal(originalScene.geometry.failures[0].message, originalFailure.message)
    assert.ok(originalScene.failureImage.filename.endsWith('-failure.png'))
    const loaded = readFullAppEvidence(filename).report
    assert.deepEqual(storageJSON(loaded), storageJSON(report))
    assert.throws(() => validateFullAppUiEvidence(loaded.fullAppUi, ledger))
    assert.equal(writer.statistics().activeScenes, 1)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

// Explicit stable-JSON storage contracts. The first assertion measures the old
// writer's real repeated serialization, rather than failing only on a new API.
test('explicitly published stable receipts avoid repeated encoding while preserving every mutable and failure checkpoint', () => {
  const f = storageCase()
  try {
    const receipt = { complete: true, nested: { retained: '完整 observed receipt', values: [1, null, false] } }
    f.report.fullAppUi.popups = [receipt]; f.writer.save()
    f.writer.sealStableJSON?.('fullAppUi.popups', receipt)
    const originalStringify = JSON.stringify
    let repeatedEncodes = 0
    const contains = (value, seen = new Set()) => {
      if (value === receipt) return true
      if (!value || typeof value !== 'object' || seen.has(value)) return false
      seen.add(value)
      return Object.values(Object.getOwnPropertyDescriptors(value)).some(descriptor =>
        'value' in descriptor && contains(descriptor.value, seen))
    }
    JSON.stringify = function (value, ...args) {
      if (contains(value)) repeatedEncodes++
      return originalStringify.call(this, value, ...args)
    }
    try {
      for (let index = 0; index < 6; index++) { f.report.currentDiagnostic = { index }; f.writer.save() }
    } finally { JSON.stringify = originalStringify }
    assert.equal(repeatedEncodes, 0, 'A successfully sealed original receipt must not be JSON-encoded again at six later checkpoints')
    assert.equal(Object.isFrozen(receipt), true); assert.equal(Object.isFrozen(receipt.nested), true)
    assert.equal(f.report.fullAppUi.popups[0], receipt, 'Sealing must not replace a producer object with a detached clone')
    assert.throws(() => { receipt.nested.retained = 'silently changed' }, TypeError)
    assert.ok(f.writer.statistics().stableJSON.cachedHits >= 6)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
    const accepted = storageFinish(f)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename, { accepted }).report), storageJSON(f.report))
    f.report.newUnpublishedField = true
    assert.throws(() => f.writer.receipt(), /changed after its last complete checkpoint/)
  } finally { f.cleanup() }

  const scenario = work => { const f = storageCase(); try { work(f) } finally { f.cleanup() } }
  scenario(f => {
    const pending = { complete: true, nested: { value: 1 } }
    f.report.fullAppUi.focus = [pending]; f.report.fullAppUi.events = [{ trusted: true }]; f.writer.save()
    assert.equal(Object.isFrozen(pending), false, 'complete:true is not an implicit seal')
    pending.nested.value = 2; f.report.fullAppUi.events[0].trusted = false; f.writer.save()
    f.report.fullAppUi.events = [{ replaced: true }]; f.writer.save()
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  })
  scenario(f => {
    const prior = storageJSON(readFullAppEvidence(f.filename).report), value = { nested: { value: 1 } }
    f.report.fullAppUi.focus = [value]; storageMkdir(f.filename + '.next')
    assert.throws(() => f.writer.save())
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value), /successful publication/)
    assert.equal(Object.isFrozen(value), false); assert.equal(Object.isFrozen(value.nested), false)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), prior)
    assert.ok(storageStat(f.filename + '.next').isDirectory(), 'A foreign staging path remains untouched')
    rmSync(f.filename + '.next', { recursive: true })
    value.nested.value = 2; f.writer.save(); f.writer.sealStableJSON('fullAppUi.focus', value)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  })
  scenario(f => {
    const value = { nested: { value: 1 } }; f.report.fullAppUi.focus = [value]; f.writer.save()
    value.nested.value = 2
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value), /changed since/)
    assert.equal(Object.isFrozen(value), false); assert.equal(Object.isFrozen(value.nested), false)
    f.writer.save(); f.writer.sealStableJSON('fullAppUi.focus', value)
    const replacement = { current: true }; f.report.fullAppUi.focus = [replacement, value]; f.writer.save()
    f.report.fullAppUi.focus.reverse(); f.writer.save(); f.report.fullAppUi.focus.pop(); f.writer.save()
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
    assert.equal(Object.isFrozen(replacement), false)
  })
  scenario(f => {
    const activeViewport = { width: 704, height: 455 }, value = { viewport: activeViewport }
    f.report.fullAppUi.focus = [value]; f.writer.save()
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value, { protectedObjects: [activeViewport] }), /active external owner/)
    assert.equal(Object.isFrozen(value), false); assert.equal(Object.isFrozen(activeViewport), false)
    activeViewport.width = 710; f.writer.save()
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  })
  scenario(f => {
    const image = { filename: 'original.png', bytes: 1234, sha256: 'a'.repeat(64) }, popup = { complete: false, image, capture: { image } }
    f.report.screenshots = [image]; f.report.fullAppUi.popups = [popup]; f.writer.save()
    f.writer.sealStableJSON('screenshots', image)
    assert.equal(popup.image, image); assert.equal(popup.capture.image, image); assert.equal(Object.isFrozen(popup), false)
    popup.keyboardCommitted = true; popup.complete = true; f.writer.save(); f.writer.sealStableJSON('fullAppUi.popups', popup)
    assert.throws(() => { image.bytes++ }, TypeError)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  })
  scenario(f => {
    const child = { value: 1 }, array = []
    Object.defineProperty(array, '0', { value: child, enumerable: false, writable: true, configurable: true })
    const value = { array }; f.report.fullAppUi.focus = [value]; f.writer.save()
    assert.equal(f.writer.sealStableJSON('fullAppUi.focus', value), false)
    assert.equal(Object.isFrozen(array), false); assert.equal(Object.isFrozen(child), false)
    child.value = 2; f.writer.save()
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
  })
  scenario(f => {
    assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, '0'), undefined)
    try {
      Object.defineProperty(Array.prototype, '0', { value: { inherited: 'original Get' }, enumerable: false, writable: true, configurable: true })
      f.report.fullAppUi.focus = new Array(1); f.writer.save()
      assert.equal(f.writer.sealStableJSON('fullAppUi.focus', f.report.fullAppUi.focus[0]), false)
      assert.equal(Object.isFrozen(Array.prototype[0]), false)
      Array.prototype[0].inherited = 'updated original Get'; f.writer.save()
      assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), storageJSON(f.report))
    } finally { delete Array.prototype[0] }
  })
  scenario(f => {
    const trace = [], value = { current: true }; f.report.fullAppUi.focus = [value]
    f.report.unknownRoot.protocol = { toJSON(key) { trace.push('toJSON:' + key); return { actualKey: key } } }
    Object.defineProperty(f.report.unknownRoot, 'observedGetter', { enumerable: true, get() { trace.push('getter'); return 'actual getter value' } })
    const expected = storageJSON(f.report), expectedTrace = [...trace]; trace.length = 0
    f.writer.save(); assert.deepEqual(trace, expectedTrace)
    assert.equal(f.writer.sealStableJSON('fullAppUi.focus', value), false, 'Whole native fallback must not introduce a new sealing failure')
    assert.equal(Object.isFrozen(value), false)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), expected)
  })
})

// Opt-in storage v2 contracts. These use the real writer/reader and deliberate
// synthetic inputs; they do not stand in for a native Windows matrix.
import storageV2FS from 'node:fs'
import { syncBuiltinESMExports as storageV2SyncBuiltins } from 'node:module'

const storageV2Paths = ['fullAppUi.focus', 'fullAppUi.popups', 'fullAppUi.optionPointerPreparations']
function storageV2Case(options = { storageVersion: 2 }) {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-storage-v2-contract-'))
  const filename = path.join(directory, 'full-app-ui-installed.json'), report = storageReport()
  const writer = createFullAppEvidenceWriter(filename, report, options)
  return { directory, filename, report, writer, cleanup: () => rmSync(directory, { recursive: true, force: true }) }
}
function storageV2Expected(report) {
  // Preserve v1's existing top/fullAppUi/scenes/events relocation explicitly.
  // The three new receipt arrays keep their original position and key order.
  const original = storageJSON(report), result = {}
  for (const key of Object.keys(original)) if (key !== 'fullAppUi') result[key] = original[key]
  if (Object.hasOwn(original, 'fullAppUi')) {
    const ui = original.fullAppUi
    if (ui && typeof ui === 'object' && !Array.isArray(ui)) {
      result.fullAppUi = {}
      for (const key of Object.keys(ui)) if (!['scenes', 'events'].includes(key)) result.fullAppUi[key] = ui[key]
      if (Object.hasOwn(ui, 'events') && !Array.isArray(ui.events)) result.fullAppUi.events = ui.events
      if (Object.hasOwn(ui, 'scenes')) result.fullAppUi.scenes = ui.scenes
      if (Array.isArray(ui.events)) result.fullAppUi.events = ui.events
    } else result.fullAppUi = ui
  }
  return result
}
function storageV2RoundTrip(f) {
  const loaded = readFullAppEvidence(f.filename)
  assert.deepEqual(storageJSON(loaded.report), storageJSON(f.report))
  assert.equal(JSON.stringify(loaded.report), JSON.stringify(storageV2Expected(f.report)), 'Receipt values and recursive key order must retain the original v1 relocation rules')
  return loaded
}
function storageV2Descriptor(f, name = 'fullAppUi.focus') {
  const manifest = storageManifest(f)
  assert.equal(manifest.storageVersion, 2, 'Explicit v2 requires its actual descriptor-bearing manifest')
  const descriptor = manifest.stableReceipts.collections.find(item => item.path === name)
  assert.ok(descriptor)
  return { manifest, descriptor }
}
function storageV2Published(f) {
  const value = { complete: true, nested: { text: '完整已发布原件', values: [0, null, false, ''] } }
  f.report.fullAppUi.focus = [value]; f.writer.save()
  assert.equal(f.writer.sealStableJSON('fullAppUi.focus', value), true)
  f.writer.save()
  return value
}
function storageV2Fault(method, factory, work) {
  const original = storageV2FS[method]
  storageV2FS[method] = factory(original); storageV2SyncBuiltins()
  try { return work() }
  finally { storageV2FS[method] = original; storageV2SyncBuiltins() }
}

test('v2 C01 explicitly sealed receipt payloads leave the manifest while original v1 and legacy guards remain', () => {
  const f = storageV2Case(), original = storageCase()
  try {
    const value = storageV2Published(f)
    assert.equal(storageManifest(f).body.fullAppUi.focus[0], null, 'A successfully sealed original receipt must not be recopied into each later manifest')
    assert.equal(f.report.fullAppUi.focus[0], value, 'Offloading never replaces the producer object with a clone or reference')
    const { manifest, descriptor } = storageV2Descriptor(f)
    assert.deepEqual(manifest.stableReceipts.collections.map(item => item.path), storageV2Paths)
    assert.equal(manifest.stableReceipts.format, FULL_APP_STORAGE_FORMAT + '-sealed-receipts')
    assert.equal(manifest.stableReceipts.schemaVersion, 1)
    assert.deepEqual(descriptor.entries.map(item => [item.index, item.mode]), [[0, 'part']])
    const loaded = storageV2RoundTrip(f)
    assert.equal(loaded.storage.parts.count, 1); assert.equal(loaded.statistics().reads.stableParts, 1)
    assert.ok(Number.isSafeInteger(loaded.statistics().reads.stableBytes) && loaded.statistics().reads.stableBytes > 0)
    original.writer.save(); assert.equal(storageManifest(original).storageVersion, 1)
    const flipped = storageManifest(original); flipped.storageVersion = 2; storageWriteManifest(original, flipped)
    assert.throws(() => readFullAppEvidence(original.filename), /storage version|receipt descriptor/i)
    const unknown = storageManifest(f); unknown.storageVersion = 99; storageWriteManifest(f, unknown)
    assert.throws(() => readFullAppEvidence(f.filename), /storage version/i)
    const bad = path.join(f.directory, 'unsupported.json')
    assert.throws(() => createFullAppEvidenceWriter(bad, storageReport(), { storageVersion: 99 }), /storage version/i)
    assert.equal(storageV2FS.existsSync(bad + '.parts'), false)
    const extra = path.join(f.directory, 'unknown-option.json')
    assert.throws(() => createFullAppEvidenceWriter(extra, storageReport(), { storageVersion: 2, guess: true }), /writer options/i)
    const legacy = { fullAppUi: { focus: [{ file: '../business.json', kind: 'stable', value: null }] }, other: '原业务数据' }
    const legacyFile = path.join(f.directory, 'legacy.json'); writeFileSync(legacyFile, JSON.stringify(legacy))
    assert.deepEqual(readFullAppEvidence(legacyFile).report, legacy)
  } finally { f.cleanup(); original.cleanup() }
})

test('v2 C02 only the original explicit publication capability permits offload and active owners remain writable', () => {
  const f = storageV2Case()
  try {
    const value = { complete: true, nested: { value: 1 } }; f.report.fullAppUi.focus = [value]
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value), /published collection object/)
    f.writer.save()
    assert.equal(storageV2Descriptor(f).descriptor.entries[0].mode, 'inline')
    assert.equal(Object.isFrozen(value), false, 'complete:true does not authorize a part')
    value.nested.value = 2
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value), /changed since/)
    f.writer.save()
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', value, { protectedObjects: [value.nested] }), /active external owner/)
    assert.equal(Object.isFrozen(value.nested), false)
    const detached = storageJSON(value)
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', detached), /published collection object/)
    const newlyAdded = { pending: true }; f.report.fullAppUi.focus.push(newlyAdded)
    assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', newlyAdded), /successful publication/)
    f.writer.save(); assert.equal(f.writer.sealStableJSON('fullAppUi.focus', value), true)
    newlyAdded.pending = false; newlyAdded.failure = { retained: 'input failed after preparation' }; f.writer.save()
    assert.deepEqual(storageV2Descriptor(f).descriptor.entries.map(entry => entry.mode), ['part', 'inline'])
    assert.equal(Object.isFrozen(newlyAdded), false); storageV2RoundTrip(f)
    const privatelyUnsealed = Object.freeze({ nested: Object.freeze({ retained: 'deep freeze is not a writer capability' }) })
    f.report.fullAppUi.focus.push(privatelyUnsealed); f.writer.save()
    assert.equal(storageV2Descriptor(f).descriptor.entries.at(-1).mode, 'inline', 'Deeply frozen objects still require the private publication seal')
    const image = { filename: 'actual.png', bytes: 1500, sha256: 'a'.repeat(64) }
    f.report.screenshots = [image]; f.writer.save(); f.writer.sealStableJSON('screenshots', image); f.writer.save()
    assert.deepEqual(storageManifest(f).body.screenshots, [image], 'The existing screenshot collection stays inline')
    assert.equal(storageV2Descriptor(f).manifest.stableReceipts.collections.length, 3)
  } finally { f.cleanup() }
})

test('v2 C03 every mutable checkpoint and replaced reversed popped duplicated or moved array retains full values and order', () => {
  const f = storageV2Case()
  try {
    const sealed = storageV2Published(f), active = { complete: false, data: [1], marker: { file: 'business', kind: 'stable', value: null } }
    f.report.fullAppUi.focus.push(active)
    f.report.fullAppUi.popups = [sealed]; f.report.fullAppUi.optionPointerPreparations = [sealed]
    const check = () => {
      f.writer.save(); storageV2RoundTrip(f)
      const { manifest } = storageV2Descriptor(f), refs = []
      for (const collection of manifest.stableReceipts.collections) if (collection.state === 'array') {
        assert.equal(collection.entries.length, collection.length)
        for (const [index, entry] of collection.entries.entries()) {
          assert.equal(entry.index, index)
          if (entry.mode === 'part') { assert.deepEqual(entry.ref.context, { collection: collection.path, ordinal: index }); refs.push(entry.ref.file) }
        }
      }
      assert.equal(new Set(refs).size, refs.length, 'Every occurrence has its own current collection and ordinal context')
    }
    check(); active.data.push(2); f.report.newFailureDiagnostic = { sequence: 1 }; check()
    f.report.fullAppUi.focus = [null, active, sealed, sealed]; check()
    f.report.fullAppUi.focus.reverse(); check(); f.report.fullAppUi.focus.pop(); check()
    f.report.fullAppUi.focus.unshift({ activeInsertion: true }); check()
    active.complete = true; check(); f.writer.sealStableJSON('fullAppUi.focus', active); check()
    f.report.fullAppUi.focus = []; check()
    f.report.fullAppUi.popups = null; check()
    delete f.report.fullAppUi.popups; check()
    f.report.fullAppUi.popups = undefined; check()
    assert.equal(Object.hasOwn(storageV2Descriptor(f).manifest.body.fullAppUi, 'popups'), false, 'Native JSON omits an own undefined collection')
    f.report.fullAppUi.optionPointerPreparations = { unchangedNonArray: true }; check()
    assert.deepEqual(storageV2Descriptor(f).manifest.stableReceipts.collections.map(entry => entry.state), ['array', 'absent', 'inline'])
  } finally { f.cleanup() }
})

test('v2 C04 unsupported JSON protocols honestly fall back before projection including later global protocols and errors', () => {
  const f = storageV2Case(), baseline = storageV2Case({ storageVersion: 1 })
  try {
    storageV2Published(f)
    const other = { complete: true, nested: { text: '完整已发布原件', values: [0, null, false, ''] } }
    baseline.report.fullAppUi.focus = [other]; baseline.writer.save(); baseline.writer.sealStableJSON('fullAppUi.focus', other); baseline.writer.save()
    const trace = []; let first, second
    assert.equal(Object.hasOwn(Object.prototype, 'toJSON'), false); assert.equal(Object.hasOwn(Array.prototype, 'toJSON'), false)
    try {
      Object.defineProperty(Object.prototype, 'toJSON', { configurable: true, value(key) { trace.push('object:' + key); return this } })
      Object.defineProperty(Array.prototype, 'toJSON', { configurable: true, value(key) { trace.push('array:' + key); return this } })
      baseline.writer.save(); first = trace.slice(); trace.length = 0
      f.writer.save(); second = trace.slice(); trace.length = 0
    } finally { delete Object.prototype.toJSON; delete Array.prototype.toJSON }
    assert.deepEqual(second, first, 'Adding v2 must not add or suppress global native protocol calls')
    assert.equal(storageManifest(f).storageVersion, 1, 'Unsupported global protocols explicitly publish the original v1 path')
    storageV2RoundTrip(f)
    const originalUI = f.report.fullAppUi
    delete originalUI.focus
    assert.equal(Object.hasOwn(Object.prototype, 'focus'), false); assert.equal(Object.hasOwn(Object.prototype, 'popups'), false)
    try {
      Object.defineProperty(Object.prototype, 'focus', { configurable: true, writable: true, value: [{ inherited: 'ignored by native JSON' }] })
      Object.defineProperty(Object.prototype, 'popups', { configurable: true, writable: true, value: { inherited: true } })
      f.writer.save()
      const descriptors = storageV2Descriptor(f).manifest.stableReceipts.collections
      assert.deepEqual(descriptors.map(item => item.state), ['absent', 'absent', 'absent'], 'Inherited ordinary collection fields are not JSON-domain presence')
      storageV2RoundTrip(f)
    } finally { delete Object.prototype.focus; delete Object.prototype.popups }
    delete f.report.fullAppUi
    assert.equal(Object.hasOwn(Object.prototype, 'fullAppUi'), false)
    try {
      Object.defineProperty(Object.prototype, 'fullAppUi', { configurable: true, writable: true, value: { focus: [{ inherited: 'UI owner itself is absent' }] } })
      f.writer.save()
      const descriptors = storageV2Descriptor(f).manifest.stableReceipts.collections
      assert.deepEqual(descriptors.map(item => item.state), ['absent', 'absent', 'absent'], 'An inherited fullAppUi owner is not a published collection')
      const current = storageV2RoundTrip(f); assert.equal(Object.hasOwn(current.report, 'fullAppUi'), false)
    } finally { delete Object.prototype.fullAppUi; f.report.fullAppUi = originalUI }
    const observations = [], current = { mutable: true }; f.report.fullAppUi.focus = [current]
    f.report.unknownRoot.protocol = { toJSON(key) { observations.push('toJSON:' + key); return { nativeKey: key } } }
    Object.defineProperty(f.report.unknownRoot, 'getter', { enumerable: true, configurable: true, get() { observations.push('get'); return 'value' } })
    const expected = storageJSON(f.report), expectedCalls = observations.slice(); observations.length = 0
    f.writer.save(); assert.deepEqual(observations, expectedCalls)
    assert.equal(f.writer.sealStableJSON('fullAppUi.focus', current), false); assert.equal(Object.isFrozen(current), false)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), expected)
    delete f.report.unknownRoot.protocol; delete f.report.unknownRoot.getter
    const hiddenChild = { change: 1 }, hidden = []
    Object.defineProperty(hidden, '0', { value: hiddenChild, enumerable: false, writable: true, configurable: true })
    const ineligible = { hidden }; f.report.fullAppUi.focus = [ineligible]; f.writer.save()
    assert.equal(f.writer.sealStableJSON('fullAppUi.focus', ineligible), false)
    assert.equal(Object.isFrozen(hiddenChild), false); hiddenChild.change = 2; f.writer.save(); storageV2RoundTrip(f)
    assert.equal(Object.hasOwn(Array.prototype, '0'), false)
    try {
      Object.defineProperty(Array.prototype, '0', { value: { inherited: true }, configurable: true, writable: true })
      f.report.fullAppUi.focus = new Array(1); f.writer.save()
      assert.equal(storageManifest(f).storageVersion, 1); storageV2RoundTrip(f)
    } finally { delete Array.prototype[0] }
    const calls = [], target = { retained: true }
    f.report.fullAppUi.focus = [new Proxy(target, { get(object, key, receiver) { calls.push('get:' + String(key)); return Reflect.get(object, key, receiver) }, ownKeys(object) { calls.push('keys'); return Reflect.ownKeys(object) } })]
    storageJSON(f.report); const nativeCalls = calls.slice(); calls.length = 0
    f.writer.save(); assert.deepEqual(calls, nativeCalls); assert.equal(storageManifest(f).storageVersion, 1)
    f.report.fullAppUi.focus = [{ values: [undefined, Infinity, NaN, -0], absent: undefined }]; f.writer.save(); storageV2RoundTrip(f)
    const preceding = readFileSync(f.filename), saves = f.writer.statistics().saves
    f.report.cycle = f.report
    assert.throws(() => f.writer.save(), /circular/i); assert.deepEqual(readFileSync(f.filename), preceding)
    delete f.report.cycle; f.report.big = 1n
    assert.throws(() => f.writer.save(), /BigInt/); assert.deepEqual(readFileSync(f.filename), preceding)
    assert.equal(f.writer.statistics().saves, saves)
  } finally { f.cleanup(); baseline.cleanup() }
})

test('v2 C05 every stable reference and owned part is strictly bound and corruptions are refused', t => {
  const cases = [
    ['descriptor-format', (f, m) => { m.stableReceipts.format += '-wrong' }, /receipt descriptor/i],
    ['descriptor-version', (f, m) => { m.stableReceipts.schemaVersion = 99 }, /receipt descriptor/i],
    ['collection-path', (f, m, d) => { d.path = 'fullAppUi.screenshots' }, /collection/i],
    ['entry-ordinal', (f, m, d) => { d.entries[0].index = 1 }, /ordinal/i],
    ['extra-entry', (f, m, d) => { d.entries.push(storageJSON(d.entries[0])) }, /length/i],
    ['same-ref-at-two-valid-ordinals', (f, m, d, r) => { m.body.fullAppUi.focus.push(null); d.length = 2; d.entries.push({ index: 1, mode: 'part', ref: storageJSON(r) }) }, /Duplicate or aliased evidence part/],
    ['extra-descriptor-reference', (f, m, d) => { d.extra = d.entries[0].ref }, /fields/i],
    ['extra-ref-field', (f, m, d, r) => { r.extra = r.file }, /fields/i],
    ['wrong-placeholder', (f, m) => { m.body.fullAppUi.focus[0] = { silentlyLost: true } }, /placeholder/i],
    ['reference-kind', (f, m, d, r) => { r.kind = 'raw' }, /stable/],
    ['reference-context', (f, m, d, r) => { r.context.ordinal = 7 }, /context/i],
    ['reference-size', (f, m, d, r) => { r.bytes++ }, /truncated or extended/i],
    ['reference-path', (f, m, d, r) => { r.file = '../escape.json' }, /path escapes/i],
    ['missing-part', (f, m, d, r) => { storageUnlink(storagePartPath(f, r)) }, /ENOENT/],
    ['truncated-part', (f, m, d, r) => { writeFileSync(storagePartPath(f, r), '{') }, /truncated or extended/],
    ['modified-part', (f, m, d, r) => { const b = readFileSync(storagePartPath(f, r)); b[b.length - 1] = 32; writeFileSync(storagePartPath(f, r), b) }, /digest differs/],
    ['payload-owner', (f, m, d, r) => { storageRehashPart(f, r, p => { p.owner = '0'.repeat(64) }) }, /another run\/source/],
    ['payload-kind', (f, m, d, r) => { storageRehashPart(f, r, p => { p.kind = 'raw' }) }, /stable/],
    ['payload-version', (f, m, d, r) => { storageRehashPart(f, r, p => { p.storageVersion = 2 }) }, /2 !== 1/],
    ['payload-context', (f, m, d, r) => { storageRehashPart(f, r, p => { p.context = { collection: 'fullAppUi.popups', ordinal: 0 } }) }, /payload context/],
    ['payload-extra-reference', (f, m, d, r) => { storageRehashPart(f, r, p => { p.extra = r.file }) }, /fields/i],
    ['symlink', (f, m, d, r) => { const src = storagePartPath(f, r), target = path.join(f.directory, 'moved.json'); storageRename(src, target); storageSymlink(target, src) }, /owned regular file/],
    ['hardlink', (f, m, d, r) => { storageLink(storagePartPath(f, r), path.join(f.directory, 'alias.json')) }, /owned regular file/],
  ]
  const observations = []
  for (const [name, change, expected] of cases) {
    const f = storageV2Case()
    try {
      storageV2Published(f); const { manifest, descriptor } = storageV2Descriptor(f), ref = descriptor.entries[0].ref
      change(f, manifest, descriptor, ref); storageWriteManifest(f, manifest)
      assert.throws(() => readFullAppEvidence(f.filename), error => { assert.match(error.message, expected, name); observations.push({ name, error: error.message }); return true }, name)
    } finally { f.cleanup() }
  }
  const a = storageV2Case(), b = storageV2Case()
  try {
    storageV2Published(a); storageV2Published(b)
    const current = storageV2Descriptor(a), foreign = storageV2Descriptor(b).descriptor.entries[0].ref
    writeFileSync(storagePartPath(a, foreign), readFileSync(storagePartPath(b, foreign)))
    current.descriptor.entries[0].ref = foreign; storageWriteManifest(a, current.manifest)
    assert.throws(() => readFullAppEvidence(a.filename), /another run\/source/)
    observations.push({ name: 'cross-owner-real-part', refused: true })
  } finally { a.cleanup(); b.cleanup() }
  t.diagnostic(JSON.stringify(observations))
})

test('v2 C06 actual part temporary and rename failures preserve committed checkpoints without false publication', t => {
  const observations = []
  for (const boundary of ['part-write', 'temporary-write', 'rename-before', 'rename-after']) {
    const f = storageV2Case()
    try {
      const original = { retained: 'first published' }; f.report.fullAppUi.focus = [original]; f.writer.save()
      f.writer.sealStableJSON('fullAppUi.focus', original)
      const before = readFileSync(f.filename), beforeValues = storageJSON(readFullAppEvidence(f.filename).report), saves = f.writer.statistics().saves
      const pending = { complete: false, failure: 'still mutable' }; f.report.fullAppUi.focus.push(pending)
      const failure = new Error('v2 deliberate ' + boundary); let reached = 0
      if (boundary === 'part-write') storageV2Fault('writeFileSync', originalWrite => function (target, data, ...rest) {
        if (typeof target === 'string' && path.dirname(path.resolve(target)) === path.resolve(f.filename + '.parts') && /^stable-[a-f0-9]{64}\.json$/.test(path.basename(target))) { reached++; originalWrite(target, Buffer.from(data).subarray(0, 7), ...rest); throw failure }
        return originalWrite(target, data, ...rest)
      }, () => assert.throws(() => f.writer.save(), error => error === failure))
      else if (boundary === 'temporary-write') storageV2Fault('writeFileSync', originalWrite => function (target, data, ...rest) {
        if (typeof target === 'number') { reached++; originalWrite(target, Buffer.from(data).subarray(0, 7), ...rest); throw failure }
        return originalWrite(target, data, ...rest)
      }, () => assert.throws(() => f.writer.save(), error => error === failure))
      else storageV2Fault('renameSync', originalRename => function (...args) {
        reached++; if (boundary === 'rename-after') originalRename(...args); throw failure
      }, () => assert.throws(() => f.writer.save(), error => error === failure))
      assert.equal(reached, 1, boundary); assert.equal(f.writer.statistics().saves, saves)
      assert.throws(() => f.writer.sealStableJSON('fullAppUi.focus', pending), /successful publication/)
      assert.equal(Object.isFrozen(pending), false)
      if (boundary === 'rename-after') {
        assert.notDeepEqual(readFileSync(f.filename), before)
        storageV2RoundTrip(f)
        assert.equal(readFullAppEvidence(f.filename).storage.checkpoint, saves + 1, 'The renamed checkpoint is self-contained before memory commit')
      } else {
        assert.deepEqual(readFileSync(f.filename), before)
        assert.deepEqual(storageJSON(readFullAppEvidence(f.filename).report), beforeValues)
      }
      observations.push({ boundary, injected: reached, inMemorySaves: f.writer.statistics().saves, diskCheckpoint: readFullAppEvidence(f.filename).storage.checkpoint })
    } finally { f.cleanup() }
  }
  const first = storageV2Case()
  try {
    const failure = new Error('v2 deliberate first creation partial')
    storageV2Fault('writeFileSync', originalWrite => function (target, data, ...rest) {
      if (target === first.filename) { originalWrite(target, Buffer.from(data).subarray(0, 11), ...rest); throw failure }
      return originalWrite(target, data, ...rest)
    }, () => assert.throws(() => first.writer.save(), error => error === failure))
    assert.equal(first.writer.statistics().saves, 0)
    assert.throws(() => readFullAppEvidence(first.filename), SyntaxError)
    assert.throws(() => createFullAppEvidenceWriter(first.filename, first.report, { storageVersion: 2 }), /existing evidence report/)
    observations.push({ boundary: 'first-partial-creation', priorCheckpoint: null, rejected: true })
  } finally { first.cleanup() }
  t.diagnostic(JSON.stringify(observations))
})

test('v2 C07 a real unreferenced failed-publication orphan is outside closure but extra and duplicate references are refused', () => {
  const f = storageV2Case()
  try {
    const value = { retained: true }; f.report.fullAppUi.focus = [value]; f.writer.save(); f.writer.sealStableJSON('fullAppUi.focus', value)
    const before = readFileSync(f.filename), priorClosure = readFullAppEvidence(f.filename).storage.parts
    storageMkdir(f.filename + '.next')
    assert.throws(() => f.writer.save(), /EEXIST/)
    assert.ok(storageStat(f.filename + '.next').isDirectory(), 'Foreign staging evidence is never removed')
    assert.deepEqual(readFileSync(f.filename), before)
    assert.equal(storageV2FS.readdirSync(f.filename + '.parts').filter(file => file.startsWith('stable-')).length, 1)
    const prior = storageV2RoundTrip(f); assert.deepEqual(prior.storage.parts, priorClosure); assert.equal(prior.storage.parts.count, 0)
    rmSync(f.filename + '.next', { recursive: true }); f.writer.save()
    assert.equal(readFullAppEvidence(f.filename).storage.parts.count, 1)
    const current = storageV2Descriptor(f)
    current.manifest.stableReceipts.collections.push(storageJSON(current.descriptor)); storageWriteManifest(f, current.manifest)
    assert.throws(() => readFullAppEvidence(f.filename), /collection/i)
  } finally { f.cleanup() }
})

test('v2 C08 complete receipts rehash actual closure and reject unsaved live changes or stale accepted bytes', () => {
  const f = storageV2Case()
  try {
    storageV2Published(f); f.report.fullAppUi.complete = true; f.report.complete = true; f.writer.save()
    const accepted = { complete: true, report: fullAppEvidenceFingerprint(f.filename), storage: f.writer.receipt() }
    assert.equal(accepted.storage.storageVersion, 2); assert.equal(accepted.storage.parts.count, 1)
    assert.deepEqual(storageJSON(readFullAppEvidence(f.filename, { accepted }).report), storageJSON(f.report))
    f.report.liveFailure = { newValue: true }
    assert.throws(() => f.writer.receipt(), /changed after its last complete checkpoint/)
    f.writer.save()
    assert.throws(() => readFullAppEvidence(f.filename, { accepted }), /Accepted manifest bytes differ/)
    const fresh = { complete: true, report: fullAppEvidenceFingerprint(f.filename), storage: f.writer.receipt() }
    const wrong = storageJSON(fresh); wrong.storage.parts.count++
    assert.throws(() => readFullAppEvidence(f.filename, { accepted: wrong }), /closure differs/)
    const ref = storageV2Descriptor(f).descriptor.entries[0].ref, data = readFileSync(storagePartPath(f, ref)); data[data.length - 1] = 32
    writeFileSync(storagePartPath(f, ref), data)
    assert.throws(() => f.writer.receipt(), /digest differs/)
    assert.throws(() => readFullAppEvidence(f.filename, { accepted: fresh }), /digest differs/)
  } finally { f.cleanup() }
  const inline = storageV2Case()
  try {
    const value = { complete: true, retained: { text: 'same published JSON value' } }
    inline.report.fullAppUi.focus = [value]; inline.report.fullAppUi.complete = true; inline.report.complete = true
    inline.writer.save()
    const before = readFileSync(inline.filename), saves = inline.writer.statistics().saves
    assert.equal(inline.writer.sealStableJSON('fullAppUi.focus', value), true)
    const receipt = inline.writer.receipt()
    assert.equal(receipt.storageVersion, 2); assert.equal(receipt.parts.count, 0, 'A private seal alone does not publish a part')
    assert.deepEqual(readFileSync(inline.filename), before); assert.equal(inline.writer.statistics().saves, saves)
    assert.deepEqual(storageV2FS.readdirSync(inline.filename + '.parts'), [])
    inline.report.fullAppUi.focus[0] = storageJSON(value)
    assert.deepEqual(inline.writer.receipt(), receipt, 'Same JSON values with a new object identity retain original receipt semantics')
    inline.report.fullAppUi.focus[0].retained.text = 'actually unpublished mutation'
    assert.throws(() => inline.writer.receipt(), /changed after its last complete checkpoint/)
    assert.deepEqual(readFileSync(inline.filename), before); assert.equal(inline.writer.statistics().saves, saves)
  } finally { inline.cleanup() }
})

test('v2 C09 the actual capture producer and unchanged canonical validator consume mixed inline and sealed receipt evidence', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'notepad-storage-v2-producer-')), filename = path.join(directory, 'full-app-ui-installed.json')
  const ledger = ledgerFixture(), ui = uiFixture('projects', ledger), route = ledger.groups.projects.routes[0], matrix = clone(FULL_APP_MATRIX[0])
  const previous = ui.scenes.find(scene => scene.stateId === 'ready' && scene.theme === matrix.theme && scene.viewport.width === matrix.viewport.width)
  ui.scenes.splice(ui.scenes.indexOf(previous), 1)
  const report = storageReport(); report.fullAppUi = ui
  const writer = createFullAppEvidenceWriter(filename, report, { storageVersion: 2 })
  try {
    writer.save()
    for (const receipt of ui.focus) assert.equal(writer.sealStableJSON('fullAppUi.focus', receipt), true)
    writer.save()
    const early = JSON.parse(readFileSync(filename, 'utf8')); assert.equal(early.storageVersion, 2)
    assert.ok(early.stableReceipts.collections.find(item => item.path === 'fullAppUi.focus').entries.some(item => item.mode === 'part'))
    for (const scene of ui.scenes) writer.sealScene(scene)
    const nativeContract = serializedSweepContract(route.root, matrix), captures = [], budgets = []
    const shared = createFullAppUiShared({ evaluate: nativeContract.evaluate, report, routes: [route], matrix, evidenceStore: writer,
      windowReceipt: { nativeWindow: true, viewport: clone(matrix.viewport), requested: clone(matrix.viewport) },
      click: async () => { throw Error('Unexpected pointer input in v2 storage contract') },
      cdp: { send: async () => { throw Error('Unexpected keyboard input in v2 storage contract') } },
      until: async (check, label, ...extra) => { budgets.push(extra); const value = await check(); assert.ok(value, label); return value },
      save: () => writer.save(), capture: async (name, guard) => {
        if (guard) await guard()
        const bytes = png(matrix.viewport.width, matrix.viewport.height), image = { filename: name, bytes: bytes.length, sha256: hash(bytes) }
        writeFileSync(path.join(directory, name), bytes); captures.push(image); return image
      } })
    const scene = await shared.captureState({ routeId: route.id, stateId: 'ready', anchors: ['#owned-select'] })
    assert.equal(scene, ui.scenes.at(-1)); assert.equal(Object.isFrozen(scene), true)
    assert.equal(scene.images.length, 3); assert.equal(captures.length, 3)
    assert.ok(budgets.every(value => value.length === 0))
    assert.equal(validateFullAppUiEvidence(ui, ledger), ui)
    const loaded = readFullAppEvidence(filename)
    assert.deepEqual(storageJSON(loaded.report), storageJSON(report))
    assert.equal(validateFullAppUiEvidence(loaded.report.fullAppUi, ledger), loaded.report.fullAppUi)
    assert.ok(loaded.statistics().reads.stableParts > 0)
    const missing = storageJSON(loaded.report.fullAppUi)
    missing.scenes.at(-1).rawSamples = missing.scenes.at(-1).rawSamples.filter(sample => sample.phase !== 'after-capture')
    assert.throws(() => validateFullAppUiEvidence(missing, ledger))
    const validatorWithGitSources = readFileSync(new URL('./full-app-ui-evidence.mjs', import.meta.url), 'utf8')
    // Invert only the two source bindings appended for the immutable Git batch.
    // Their exact final position and reversible insertion leave every historical
    // release/paint/decorator hash guard below unchanged.
    const verifierDeclaration = 'export const FULL_APP_VERIFIER_SOURCE_FILES = Object.freeze([\n'
    const addedGitSources = "  'scripts/full-app-ui-git-sources.mjs', 'scripts/full-app-ui-git-sources.node.mjs',\n"
    const retainedPaintSources = "  'scripts/full-app-ui-capture-paint.mjs', 'scripts/full-app-ui-capture-paint.node.mjs',\n"
    const verifierBoundary = '])\nexport const FULL_APP_MATRIX = Object.freeze('
    const previousVerifierTail = retainedPaintSources + verifierBoundary
    const currentVerifierTail = retainedPaintSources + addedGitSources + verifierBoundary
    const restoreGitSourceBindings = source => {
      const current = source.replace(/\r\n/g, '\n')
      assert.equal(current.split(verifierDeclaration).length - 1, 1)
      assert.equal(current.split(addedGitSources).length - 1, 1)
      assert.equal(current.split(currentVerifierTail).length - 1, 1)
      assert.equal(current.split(previousVerifierTail).length - 1, 0)
      for (const entry of ["'scripts/full-app-ui-git-sources.mjs'", "'scripts/full-app-ui-git-sources.node.mjs'"]) {
        assert.equal(current.split(entry).length - 1, 1)
      }
      const start = current.indexOf(verifierDeclaration), boundary = current.indexOf(verifierBoundary, start)
      assert.ok(boundary > start)
      assert.equal(current.indexOf(currentVerifierTail) + currentVerifierTail.length,
        boundary + verifierBoundary.length, 'Git source bindings must remain the exact final verifier-list insertion')
      const previous = current.replace(currentVerifierTail, previousVerifierTail)
      assert.equal(previous.split(addedGitSources).length - 1, 0)
      assert.equal(previous.split(previousVerifierTail).length - 1, 1)
      assert.equal(previous.replace(previousVerifierTail, currentVerifierTail), current)
      return previous
    }
    const currentValidatorSource = restoreGitSourceBindings(validatorWithGitSources)
    const currentWithGitLF = validatorWithGitSources.replace(/\r\n/g, '\n')
    for (const newline of ['\n', '\r\n']) {
      const source = currentWithGitLF.replace(/\n/g, newline)
      assert.equal(restoreGitSourceBindings(source), currentValidatorSource)
      const added = addedGitSources.replace(/\n/g, newline), paint = retainedPaintSources.replace(/\n/g, newline)
      const declaration = verifierDeclaration.replace(/\n/g, newline)
      for (const changed of [
        source.replace(added, ''), source.replace(added, added + added),
        source.replace(added, added.replace('git-sources.mjs', 'git-sources-changed.mjs')),
        source.replace(added, added.replace('git-sources.node.mjs', 'git-sources-changed.node.mjs')),
        source.replace(added, "  'scripts/full-app-ui-git-sources.node.mjs', 'scripts/full-app-ui-git-sources.mjs'," + newline),
        source.replace(added, '  ' + added), source.replace(added, added.replace(',' + newline, newline)),
        source.replace(paint + added, added + paint), source.replace(added, '') + added,
        source.replace(added, '').replace(declaration, declaration + added),
        source + "'scripts/full-app-ui-git-sources.mjs'" + newline,
        source + "'scripts/full-app-ui-git-sources.node.mjs'" + newline,
      ]) {
        assert.notEqual(changed, source)
        assert.throws(() => restoreGitSourceBindings(changed), { code: 'ERR_ASSERTION' })
      }
    }
    // Invert only the two explicit release-version assertions; all original
    // canonical source hashes below remain byte-for-byte historical guards.
    const releaseStatements = [
      "commit(pin.product); commit(verifierCommit); assert.equal(pin.current.version, '4.249.3')",
      "assert.equal(report.version, '4.249.3'); commit(report.productCommit); commit(report.productTree); commit(report.verifierCommit)",
    ]
    const restoreReleaseVersion = source => {
      const current = source.replace(/\r\n/g, '\n')
      let original = current
      for (const statement of releaseStatements) {
        const previous = statement.replace("'4.249.3'", "'4.249.0'")
        assert.equal(original.split(statement).length - 1, 1)
        assert.equal(original.split(previous).length - 1, 0)
        original = original.replace(statement, previous)
      }
      let inverse = original
      for (const statement of [...releaseStatements].reverse()) {
        const previous = statement.replace("'4.249.3'", "'4.249.0'")
        assert.equal(inverse.split(previous).length - 1, 1)
        inverse = inverse.replace(previous, statement)
      }
      assert.equal(inverse, current)
      return original
    }
    const validatorSource = restoreReleaseVersion(currentValidatorSource)
    // Git's Windows checkout may use CRLF; only that representation is normalized.
    const currentOwnedSearch = "'scripts/full-app-ui-owned-search.node.mjs'"
    const originalOwnedSearch = "'scripts/full-app-ui-owned-search.test.mjs'"
    const canonicalValidatorHash = source => {
      const canonical = source.replace(/\r\n/g, '\n')
      const addedPaintSources = "  'scripts/full-app-ui-capture-paint.mjs', 'scripts/full-app-ui-capture-paint.node.mjs',\n"
      assert.equal(canonical.split(addedPaintSources).length - 1, 1)
      const prePaintSource = canonical.replace(addedPaintSources, '')
      assert.equal(hash(prePaintSource), '0b78ed5c7ebc9c43cfd11a84da2d3123a2c1ee446c30ab7a00b0b478316199e1')
      const addedDecoratorSources = "  'scripts/full-app-ui-decorator-keyboard.mjs', 'scripts/full-app-ui-decorator-keyboard.node.mjs',\n"
      assert.equal(prePaintSource.split(addedDecoratorSources).length - 1, 1)
      const originalSources = prePaintSource.replace(addedDecoratorSources, '')
      assert.equal(hash(originalSources), '2997fd8943dc91678c7544628912406eda03bc5255dc8a752ed529bcc7a39317')
      assert.equal(canonical.split(currentOwnedSearch).length - 1, 1)
      assert.equal(canonical.split(originalOwnedSearch).length - 1, 0)
      return hash(originalSources.replace(currentOwnedSearch, originalOwnedSearch))
    }
    const expectedValidatorHash = '60039c19b8b8c58a20d1ac42e2b066a18d7ce87c5bd21149da319d5504baf92b'
    assert.equal(canonicalValidatorHash(validatorSource), expectedValidatorHash)
    const lfSource = validatorSource.replace(/\r\n/g, '\n')
    assert.equal(hash(lfSource), '9da6e7ef65382881a9a69ddd6653da27f7179552febe39f45acca0ff7c970954')
    for (const source of [lfSource, lfSource.replace(/\n/g, '\r\n')]) {
      assert.equal(canonicalValidatorHash(source), expectedValidatorHash)
      const changedSource = source.replace('width: 704', 'width: 705')
      assert.notEqual(changedSource, source)
      assert.throws(() => assert.equal(canonicalValidatorHash(changedSource), expectedValidatorHash), { code: 'ERR_ASSERTION' })
    }
    const currentLf = currentValidatorSource.replace(/\r\n/g, '\n')
    for (const current of [currentLf, currentLf.replace(/\n/g, '\r\n')]) {
      assert.equal(hash(restoreReleaseVersion(current)), '9da6e7ef65382881a9a69ddd6653da27f7179552febe39f45acca0ff7c970954')
      for (const statement of releaseStatements) {
        for (const replacement of ['', statement + '\n' + statement,
          statement.replace("'4.249.3'", "'4.249.4'"), statement.replace("'4.249.3'", "'4.249.0'"),
          statement.replace('assert.equal(', 'assert.equal( ')]) {
          const changed = current.replace(statement, replacement)
          assert.notEqual(changed, current)
          assert.throws(() => restoreReleaseVersion(changed), { code: 'ERR_ASSERTION' })
        }
      }
      const changed = current.replace('width: 704', 'width: 705')
      assert.notEqual(changed, current)
      assert.throws(() => assert.equal(hash(restoreReleaseVersion(changed)),
        '9da6e7ef65382881a9a69ddd6653da27f7179552febe39f45acca0ff7c970954'), { code: 'ERR_ASSERTION' })
    }
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
