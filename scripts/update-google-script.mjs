/*
 * Makes apps-script/ live: sends the files to the Apps Script project, makes a version of them, and points the web app at it,
 * so its URL stays the same. Run by .github/workflows/update-google-script.yml; the README says how to save GOOGLE_SIGN_IN.
 * It uses no packages, so no other code sees the sign-in. The logs are public: never print the sign-in or a deployment id.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const DESCRIPTION = 'Spending Tracker API'
const SIGN_IN_AGAIN = 'Save a new one as the README says, under "Changing the Apps Script later".'

/** The project's id and its files, the way Google wants them. */
export function readProject(dir) {
  const read = (name) => readFileSync(new URL(name, dir), 'utf8')
  return {
    scriptId: JSON.parse(read('.clasp.json')).scriptId,
    files: [
      { name: 'appsscript', type: 'JSON', source: read('appsscript.json') },
      ...readdirSync(dir).filter((name) => name.endsWith('.js')).sort()
        .map((name) => ({ name: name.slice(0, -3), type: 'SERVER_JS', source: read(name) })),
    ],
  }
}

/** Google may drop the line break at the end of a file and keeps its own order, so neither counts as a change. */
const sameFiles = (a, b) => {
  const text = (files) => JSON.stringify(files.map((f) => [f.name, f.type, f.source.trimEnd()]).sort((x, y) => (x[0] < y[0] ? -1 : 1)))
  return text(a) === text(b)
}

async function accessToken(signIn, fetch) {
  let saved
  try { saved = JSON.parse(signIn).tokens.default } catch { /* said below, without the text itself */ }
  if (!saved?.refresh_token) throw new Error(`The secret GOOGLE_SIGN_IN is missing, or isn't the whole .clasprc.json file. ${SIGN_IN_AGAIN}`)
  const { client_id, client_secret, refresh_token } = saved
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
  })
  const answer = await response.json().catch(() => ({}))
  if (answer.error === 'invalid_grant') throw new Error(`Google no longer accepts the saved sign-in. ${SIGN_IN_AGAIN}`)
  if (!response.ok) throw new Error(`Signing in to Google failed: ${response.status} ${answer.error ?? ''}`)
  return answer.access_token
}

/** Returns the number of the new version, or null when the web app already runs these files. A run that broke off can simply be repeated. */
export async function updateGoogleScript({ project: { scriptId, files }, signIn, fetch = globalThis.fetch }) {
  const token = await accessToken(signIn, fetch)
  const google = async (method, path, body) => {
    const response = await fetch(`https://script.googleapis.com/v1/projects/${scriptId}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    const answer = await response.json().catch(() => ({}))
    if (response.ok) return answer
    const reason = String(answer.error?.message ?? '').replace(/AKfy[\w-]+/g, '***')
    throw new Error(`Google refused ${method} ${path.split(/[/?]/)[0]}: ${response.status} ${reason}`)
  }

  // The one without a version is Google's own test deployment (@HEAD).
  const { deployments = [] } = await google('GET', 'deployments?pageSize=50')
  const live = deployments.filter((d) => d.deploymentConfig?.versionNumber)
  const found = live.length === 1 ? live : live.filter((d) => d.deploymentConfig.description === DESCRIPTION)
  if (found.length !== 1) throw new Error(`Found ${found.length} deployments with the description "${DESCRIPTION}", and there must be exactly one.`)
  const [{ deploymentId, deploymentConfig }] = found

  const running = await google('GET', `content?versionNumber=${deploymentConfig.versionNumber}`)
  if (sameFiles(running.files, files)) return null

  await google('PUT', 'content', { files })
  const { versionNumber } = await google('POST', 'versions', { description: DESCRIPTION })
  await google('PUT', `deployments/${deploymentId}`, {
    deploymentConfig: { scriptId, versionNumber, manifestFileName: 'appsscript', description: DESCRIPTION },
  })
  return versionNumber
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const version = await updateGoogleScript({
      project: readProject(new URL('../apps-script/', import.meta.url)),
      signIn: process.env.GOOGLE_SIGN_IN ?? '',
    })
    console.log(version === null ? 'The Google script is already up to date.' : `The Google script is updated: version ${version} is live.`)
  } catch (error) {
    console.log(`::error::${error.message}`)
    process.exitCode = 1
  }
}
