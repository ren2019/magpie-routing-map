import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
assert.equal(pkg.name, 'magpie-routing-map')
assert.equal(pkg.repository.url, 'git+https://github.com/ren2019/magpie-routing-map.git')
assert.match(pkg.version, /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)
if (process.env.GITHUB_EVENT_NAME === 'push') {
  assert.equal(process.env.GITHUB_REF, `refs/tags/npm-v${pkg.version}`)
}
console.log(`version=${pkg.version}`)
console.log(`channel=${pkg.version.includes('-') ? 'next' : 'latest'}`)
