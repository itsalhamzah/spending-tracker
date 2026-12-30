import { readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
// @ts-expect-error plain JavaScript, because GitHub runs it without a build
import { readProject, updateGoogleScript } from '../../scripts/update-google-script.mjs'

const file = (name: string, source: string) => ({ name, type: 'SERVER_JS', source })
const deployment = (deploymentId: string, versionNumber?: number, description?: string) => ({ deploymentId, deploymentConfig: { versionNumber, description } })
const signIn = JSON.stringify({ tokens: { default: { client_id: 'id', client_secret: 'cs', refresh_token: 'good' } } })
const project = { scriptId: 'S', files: [file('Code', 'new\n'), file('Quiet', 'quiet\n')] }

/** A pretend Apps Script project: its versions, its deployments, and every change asked of it. */
function pretendGoogle({ versions = { 7: [file('Code', 'old')] } as Record<number, object[]>, deployments = [deployment('AKfyHEAD'), deployment('AKfyLive', 7, 'Spending Tracker API')], fail = '' } = {}) {
  const changes: string[] = []
  let head: object[] = []
  const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status })
  const fetch = async (url: string, init: { method: string; headers?: Record<string, string>; body?: string | URLSearchParams }) => {
    if (url === 'https://oauth2.googleapis.com/token')
      return new URLSearchParams(init.body).get('refresh_token') === 'good' ? answer({ access_token: 'T' }) : answer({ error: 'invalid_grant' }, 400)
    expect(init.headers?.Authorization).toBe('Bearer T')
    const call = `${init.method} ${url.replace('https://script.googleapis.com/v1/projects/S/', '')}`
    if (init.method !== 'GET') changes.push(call)
    if (fail && call.startsWith(fail)) return answer({ error: { message: 'No access to AKfyLive.' } }, 403)
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    if (call === 'GET deployments?pageSize=50') return answer({ deployments })
    if (call.startsWith('GET content?versionNumber=')) return answer({ files: versions[Number(call.split('=')[1])] })
    if (call === 'PUT content') { head = body.files; return answer({}) }
    if (call === 'POST versions') { versions[8] = head; return answer({ versionNumber: 8 }) }
    const found = deployments.find((d) => call === `PUT deployments/${d.deploymentId}`)
    if (!found) return answer({ error: { message: 'Not found' } }, 404)
    found.deploymentConfig = body.deploymentConfig
    return answer(found)
  }
  return { fetch, changes, versions, deployments }
}
const update = (google: ReturnType<typeof pretendGoogle>, saved = signIn) => updateGoogleScript({ project, signIn: saved, fetch: google.fetch })

test('the files become a new version, and the same deployment runs it, so the URL stays', async () => {
  const google = pretendGoogle()
  expect(await update(google)).toBe(8)
  expect(google.versions[8]).toEqual(project.files)
  expect(google.deployments[1]).toEqual({
    deploymentId: 'AKfyLive',
    deploymentConfig: { scriptId: 'S', versionNumber: 8, manifestFileName: 'appsscript', description: 'Spending Tracker API' },
  })
  expect(google.changes).toEqual(['PUT content', 'POST versions', 'PUT deployments/AKfyLive'])
})

test('nothing is changed when the web app already runs these files, in any order and without the last line break', async () => {
  const google = pretendGoogle({ versions: { 7: [file('Quiet', 'quiet'), file('Code', 'new')] } })
  expect(await update(google)).toBeNull()
  expect(google.changes).toEqual([])
})

test('a run that broke off before the web app was switched is finished by the next one', async () => {
  const google = pretendGoogle()
  await expect(update({ ...google, fetch: async (url, init) => (url.includes('deployments/') ? new Response('{}', { status: 500 }) : google.fetch(url, init)) })).rejects.toThrow('500')
  expect(google.deployments[1].deploymentConfig.versionNumber).toBe(7)
  expect(await update(google)).toBe(8)
  expect(google.deployments[1].deploymentConfig.versionNumber).toBe(8)
})

test('the web app is found without its description if it is the only one, and by it among several', async () => {
  const alone = pretendGoogle({ deployments: [deployment('AKfyHEAD'), deployment('AKfyLive', 7)] })
  await update(alone)
  expect(alone.changes).toContain('PUT deployments/AKfyLive')

  const several = pretendGoogle({ deployments: [deployment('AKfyOther', 3, 'Test'), deployment('AKfyLive', 7, 'Spending Tracker API')] })
  await update(several)
  expect(several.changes).toContain('PUT deployments/AKfyLive')

  const unclear = pretendGoogle({ deployments: [deployment('AKfyOther', 3), deployment('AKfyLive', 7)] })
  await expect(update(unclear)).rejects.toThrow('Found 0 deployments')
  expect(unclear.changes).toEqual([])
})

test('a sign-in that is missing, cut short or expired says what to do, and shows nothing of it', async () => {
  for (const saved of ['', signIn.slice(0, -5), '{"tokens":{}}'])
    await expect(update(pretendGoogle(), saved)).rejects.toThrow(/^The secret GOOGLE_SIGN_IN is missing, or isn't the whole \.clasprc\.json file\. Save a new one[^{]*$/)
  await expect(update(pretendGoogle(), signIn.replace('good', 'old'))).rejects.toThrow(/^Google no longer accepts the saved sign-in\. Save a new one/)
})

test('an error says why, without the deployment id', async () => {
  await expect(update(pretendGoogle({ fail: 'PUT deployments' }))).rejects.toThrow(/^Google refused PUT deployments: 403 No access to \*\*\*\.$/)
})

test('it sends every script file of this repo and the manifest, and nothing else', () => {
  const dir = pathToFileURL(`${process.cwd()}/apps-script/`)
  const { scriptId, files } = readProject(dir)
  expect(scriptId).toMatch(/^[\w-]{50,}$/)
  const names = files.map((f: { name: string; type: string }) => `${f.name}.${f.type === 'JSON' ? 'json' : 'js'}`)
  expect(names.sort()).toEqual(readdirSync(dir).filter((n) => !n.startsWith('.') && n !== 'package.json').sort())
})
