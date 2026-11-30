// Resolve immutable source objects in one Git process. This does not read or
// accept working-tree bytes; the caller retains its original byte/status gates.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

function validateRequests(requests) {
  assert.ok(Array.isArray(requests) && requests.length > 0 && requests.length <= 1024, 'A bounded source object request list is required')
  for (const request of requests) {
    assert.ok(request && ['blob', 'tree'].includes(request.type), 'A source object must declare its expected Git type')
    assert.equal(typeof request.expression, 'string')
    const match = /^([a-f0-9]{40})(?:\^\{tree\}|:([A-Za-z0-9_./-]+))$/.exec(request.expression)
    assert.ok(match, 'Only an immutable commit tree or exact source path may be resolved')
    if (match[2] === undefined) assert.equal(request.type, 'tree', 'A commit tree cannot be accepted as a source blob')
    else assert.ok(!match[2].split('/').some(part => part === '' || part === '.' || part === '..'), 'A source path cannot escape or alias its pinned location')
  }
}

export function parseGitSourceObjects(requests, output) {
  validateRequests(requests)
  assert.equal(typeof output, 'string')
  // Keep blank, missing and extra records visible. The echoed input ordinal
  // binds each returned object to its exact request, including duplicate blobs.
  const normalized = output.replace(/\r\n/g, '\n')
  assert.ok(normalized.endsWith('\n'), 'Git source object output is truncated')
  const lines = normalized.slice(0, -1).split('\n')
  assert.equal(lines.length, requests.length, 'Git source object reply count differs')
  const objects = new Map()
  for (let index = 0; index < requests.length; index++) {
    const request = requests[index], match = /^([a-f0-9]{40}) (blob|tree) ([0-9]+)$/.exec(lines[index])
    assert.ok(match, 'Git did not resolve a complete source object: ' + request.expression)
    assert.equal(match[3], String(index), 'Git source object replies changed request order')
    assert.equal(match[2], request.type, 'Git source object type differs: ' + request.expression)
    if (objects.has(request.expression)) assert.equal(objects.get(request.expression), match[1], 'Repeated immutable source object changed')
    objects.set(request.expression, match[1])
  }
  return objects
}

export function readGitSourceObjects(root, requests) {
  validateRequests(requests)
  const input = requests.map((request, index) => request.expression + ' ' + index + '\n').join('')
  const output = execFileSync('git', ['-C', root, 'cat-file', '--batch-check=%(objectname) %(objecttype) %(rest)'],
    { input, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 })
  return parseGitSourceObjects(requests, output)
}
