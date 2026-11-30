/* Reading receipts and voice notes with Gemini (spec §7.5).
 * Pure functions are exported at the bottom for the Vitest tests; Apps Script ignores that line. */

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models/'
const PARSE_KINDS = ['photo', 'file', 'voice']
const MAX_KNOWN_ITEMS = 300
const MAX_KNOWN_STORES = 100

// Apps Script shares one global scope, so Sheet.js's lists are visible here. Under Node (tests) load them.
function lists_() {
  if (typeof CATEGORY_LIST !== 'undefined')
    return { categories: CATEGORY_LIST, units: UNIT_LIST, payments: PAYMENT_METHOD_LIST, currencies: CURRENCY_LIST }
  const S = require('./Sheet.js')
  return { categories: S.CATEGORY_LIST, units: S.UNIT_LIST, payments: S.PAYMENT_METHOD_LIST, currencies: S.CURRENCY_LIST }
}

function codedError_(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/** Checks the parse request and returns it with a cleaned-up context. */
function checkParseData(data) {
  if (!data || PARSE_KINDS.indexOf(data.kind) < 0) throw codedError_('BAD_REQUEST', 'kind must be photo, file or voice.')
  if (typeof data.mime !== 'string' || !data.mime) throw codedError_('BAD_REQUEST', 'mime is missing.')
  if (typeof data.base64 !== 'string' || !data.base64) throw codedError_('BAD_REQUEST', 'base64 is missing.')
  const c = data.context || {}
  if (typeof c.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(c.today))
    throw codedError_('BAD_REQUEST', 'context.today must be YYYY-MM-DD.')
  const strings = function (v, max) {
    return Array.isArray(v) ? v.filter(function (s) { return typeof s === 'string' && s }).slice(0, max) : []
  }
  return {
    kind: data.kind,
    mime: data.mime,
    base64: data.base64,
    context: {
      today: c.today,
      default_currency: lists_().currencies.indexOf(c.default_currency) >= 0 ? c.default_currency : 'IQD',
      known_items: strings(c.known_items, MAX_KNOWN_ITEMS),
      known_stores: strings(c.known_stores, MAX_KNOWN_STORES),
    },
  }
}

const PARSE_INTROS = {
  photo: 'This is a photo of a paper receipt.',
  file: 'This file is a receipt: a screenshot, a scan or a PDF.',
  voice: 'This is a spoken English description of purchases.',
}

/** The instructions sent with every capture. Follows the rules in spec §7.5. */
function parsePrompt(kind, context) {
  const L = lists_()
  return [
    PARSE_INTROS[kind] + ' Turn it into the purchase draft described by the JSON schema.',
    '',
    'Context:',
    '- Today is ' + context.today + ' (Iraq, Asia/Baghdad).',
    '- Currencies: IQD (Iraqi dinar) or USD. Use USD for "$" or dollars, and IQD for dinars, "IQD" or "د.ع". ' +
      'If the currency is not clear, return null and the app uses ' + context.default_currency + '.',
    '- Categories: ' + L.categories.join(', ') + '.',
    '- Units: pc (piece), kg, g, l, ml, pack. Use pc when nothing else fits.',
    '- Payment methods: cash, card, fib (FIB), zaincash (ZainCash), qi (Qi Card), other. Return null when it is not shown or said.',
    '- Item names already used: ' + JSON.stringify(context.known_items),
    '- Stores already used: ' + JSON.stringify(context.known_stores),
    '',
    'Rules:',
    '- Item names: translate each item name to a short, singular English name, like "Onion". ' +
      'Reuse a known item name when it is the same product. Reuse a known store name when it is the same store.',
    '- original_text: the item name as printed or spoken when it differs from the English name (for example Arabic); otherwise null.',
    '- Numbers: IQD has no decimals, so "3.000" and "3,000" both mean three thousand. ' +
      'Convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩ and ۰۱۲۳۴۵۶۷۸۹) to normal digits.',
    '- quantity is how many units were bought (1 if not shown). unit_price is the price of one unit and line_total is what was paid ' +
      'for the line. Return null for a price that is not shown; the app works it out.',
    '- Spoken prices: a single amount said after an item is the line total, unless the user says "each", "per kilo", "a kilo" ' +
      'or similar, which make it the unit price.',
    '- A discount is a line with a negative line_total.',
    '- receipt_total: the total printed on the receipt, or null if there is none.',
    '- Dates: return the purchase date as YYYY-MM-DD. If there is no date, return null and the app uses today. ' +
      'Work out relative dates like "yesterday" from today\'s date.',
    '- Honesty: never invent items. Anything that cannot be read goes into warnings, as a short English sentence.',
  ].join('\n')
}

/** The JSON schema Gemini must answer in (spec §7.5). */
function draftSchema_() {
  const L = lists_()
  const nullable = function (type) { return { type: [type, 'null'] } }
  return {
    type: 'object',
    properties: {
      store: nullable('string'),
      date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      currency: { type: ['string', 'null'], enum: L.currencies.concat([null]) },
      payment_method: { type: ['string', 'null'], enum: L.payments.concat([null]) },
      receipt_total: nullable('number'),
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            item: { type: 'string' },
            original_text: nullable('string'),
            quantity: { type: 'number' },
            unit: { type: 'string', enum: L.units.slice() },
            unit_price: nullable('number'),
            line_total: nullable('number'),
            category: { type: 'string', enum: L.categories.slice() },
          },
          required: ['item', 'original_text', 'quantity', 'unit', 'unit_price', 'line_total', 'category'],
        },
      },
      warnings: { type: 'array', items: { type: 'string' } },
    },
    required: ['store', 'date', 'currency', 'payment_method', 'receipt_total', 'items', 'warnings'],
  }
}

/** The generateContent request body for one capture. */
function buildParseRequest(kind, mime, base64, context) {
  return {
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: mime, data: base64 } },
        { text: parsePrompt(kind, context) },
      ],
    }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: draftSchema_() },
  }
}

/** The answer text from a generateContent response (thought parts left out). */
function modelTextFromResponse(response) {
  const candidate = response && response.candidates && response.candidates[0]
  const parts = (candidate && candidate.content && candidate.content.parts) || []
  const text = parts
    .filter(function (p) { return typeof p.text === 'string' && !p.thought })
    .map(function (p) { return p.text })
    .join('')
  if (!text.trim()) {
    const reason = (candidate && candidate.finishReason) ||
      (response && response.promptFeedback && response.promptFeedback.blockReason) || 'empty'
    throw codedError_('AI_FAILED', 'AI_FAILED: the AI returned no answer (' + reason + ').')
  }
  return text
}

function parseModelText(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  try {
    if (!s) throw new Error('empty')
    return JSON.parse(s)
  } catch (e) {
    throw codedError_('AI_FAILED', 'AI_FAILED')
  }
}

function toNumber_(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const s = v.replace(/[^0-9.-]/g, '')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function cleanText_(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function isCalendarDate_(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Turns whatever the model returned into a ParsedDraft the app can trust the shape of. */
function normalizeParsed(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw codedError_('AI_FAILED', 'AI_FAILED: the AI answer was not an object.')
  const L = lists_()
  const oneOf = function (v, list) { return list.indexOf(v) >= 0 ? v : null }
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter(function (i) { return i && typeof i === 'object' && cleanText_(i.item) })
    .map(function (i) {
      return {
        item: cleanText_(i.item),
        original_text: cleanText_(i.original_text),
        quantity: toNumber_(i.quantity),
        unit: L.units.indexOf(i.unit) >= 0 ? i.unit : 'pc',
        unit_price: toNumber_(i.unit_price),
        line_total: toNumber_(i.line_total),
        category: L.categories.indexOf(i.category) >= 0 ? i.category : 'Other',
      }
    })
  return {
    store: cleanText_(raw.store),
    date: isCalendarDate_(raw.date) ? raw.date : null,
    currency: oneOf(raw.currency, L.currencies),
    payment_method: oneOf(raw.payment_method, L.payments),
    receipt_total: toNumber_(raw.receipt_total),
    items: items,
    warnings: Array.isArray(raw.warnings) ? raw.warnings.map(cleanText_).filter(Boolean) : [],
  }
}

/** Model text → draft. A draft with no items counts as a failed read, so it can be retried or typed in. */
function draftFromModelText(text) {
  const draft = normalizeParsed(parseModelText(text))
  if (!draft.items.length)
    throw codedError_('AI_FAILED', 'AI_FAILED: no items found' + (draft.warnings.length ? ': ' + draft.warnings.join(' ') : '.'))
  return draft
}

function classifyGeminiError(status, body) {
  return status === 429 || /RESOURCE_EXHAUSTED/.test(String(body)) ? 'RATE_LIMIT' : 'AI_FAILED'
}

/* ---------- Apps Script wrappers (not unit-tested) ---------- */

/** Sends one generateContent request and returns the model's text. Retries once after a 5xx. */
function callGemini(request) {
  const props = PropertiesService.getScriptProperties()
  const key = props.getProperty('GEMINI_API_KEY')
  const model = String(props.getProperty('GEMINI_MODEL') || '').replace(/^models\//, '')
  if (!key || !model) throw new Error('Set GEMINI_API_KEY and GEMINI_MODEL in Script Properties.')
  const url = GEMINI_API + encodeURIComponent(model) + ':generateContent'
  const options = {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { 'x-goog-api-key': key },
    payload: JSON.stringify(request),
    muteHttpExceptions: true,
  }
  let response = UrlFetchApp.fetch(url, options)
  if (response.getResponseCode() >= 500) {
    Utilities.sleep(2000)
    response = UrlFetchApp.fetch(url, options)
  }
  const status = response.getResponseCode()
  const body = response.getContentText()
  if (status !== 200) throw codedError_(classifyGeminiError(status, body), 'Gemini ' + status + ': ' + body.slice(0, 300))
  return modelTextFromResponse(JSON.parse(body))
}

/** The `parse` action: capture in, draft out. Nothing is saved; the user reviews the draft in the app. */
function parseCapture(data) {
  const d = checkParseData(data)
  return { draft: draftFromModelText(callGemini(buildParseRequest(d.kind, d.mime, d.base64, d.context))) }
}

if (typeof module !== 'undefined') module.exports = { checkParseData, parsePrompt, buildParseRequest, modelTextFromResponse, parseModelText, normalizeParsed, draftFromModelText, classifyGeminiError }
