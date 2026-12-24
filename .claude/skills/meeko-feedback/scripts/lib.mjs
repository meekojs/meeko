// Pure logic for meeko-feedback: constants, normalization, sanitizing, argument parsing,
// body construction and decisions over data already fetched (no network, no gh).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// ---------------------------------------------------------------- constants

export const REPO = process.env.MEEKO_FEEDBACK_REPO || 'meekojs/meeko';
export const REPO_OWNER = REPO.split('/')[0];
export const REPO_NAME = REPO.split('/')[1];
export const PROJECT_TITLE = process.env.MEEKO_FEEDBACK_PROJECT || 'MeekoJS';
export const NPM_PACKAGE = '@meekojs/meeko';
export const SECURITY_ADVISORY_URL = 'https://github.com/meekojs/meeko/security/advisories/new';
export const AUTH_REFRESH_COMMAND = 'gh auth refresh -h github.com -s project';

/** @type {Readonly<Record<string, string[]>>} */
export const TYPE_LABELS = Object.freeze({
  bug: ['bug'],
  feature: ['feature'],
  enhancement: ['enhancement'],
  performance: ['performance'],
  regression: ['regression', 'bug'],
  dx: ['dx'],
  docs: ['documentation'],
});
export const PRIORITIES = Object.freeze(['critical', 'high', 'medium', 'low']);
export const TRIAGE_LABEL = 'needs-triage';
export const DUPLICATE_LABEL = 'duplicate';
export const COMPONENTS = Object.freeze([
  'compiler', 'runtime', 'server', 'router', 'forms', 'auth', 'rpc', 'ui', 'icon', 'i18n', 'cli',
  'eslint-plugin', 'prettier-plugin', 'vscode', 'devtools', 'docs', 'skill', 'deploy', 'ci', 'dashboard', 'other',
]);
export const STATUSES = Object.freeze(['Backlog', 'Ready', 'In Progress', 'In Review', 'Done', 'Released']);
export const STATUS_BACKLOG = 'Backlog';
export const STATUS_IN_PROGRESS = 'In Progress';
export const STATUS_DONE = 'Done';
export const STATUS_RELEASED = 'Released';
export const FIELD = Object.freeze({
  status: 'Status', priority: 'Priority', component: 'Component',
  targetVersion: 'Target Version', releasedVersion: 'Released Version', effort: 'Effort',
});
// No "Type" field: GitHub reserves that name, and the type labels (bug, feature…) already carry it.
/** Single-select field options created by `project-setup` (Status and Component are derived from the lists above). */
export const FIELD_OPTIONS = Object.freeze({
  [FIELD.priority]: ['Critical', 'High', 'Medium', 'Low'],
  [FIELD.component]: COMPONENTS,
  [FIELD.effort]: ['XS', 'S', 'M', 'L', 'XL'],
});
export const TEXT_FIELDS = Object.freeze([FIELD.targetVersion, FIELD.releasedVersion]);
/** Status options with the colors and descriptions written by `project-setup`. */
export const STATUS_OPTIONS = Object.freeze([
  { name: 'Backlog', color: 'GRAY', description: 'Pendiente de priorizar' },
  { name: 'Ready', color: 'BLUE', description: 'Listo para trabajar' },
  { name: 'In Progress', color: 'YELLOW', description: 'En curso (reclamado)' },
  { name: 'In Review', color: 'ORANGE', description: 'PR abierto en revisión' },
  { name: 'Done', color: 'GREEN', description: 'Fusionado, aún sin publicar' },
  { name: 'Released', color: 'PURPLE', description: 'Publicado en npm' },
]);

export const FP_LENGTH = 12;
export const MARKER_VERSION = 1;
export const CLAIM_TTL_MS = 24 * 60 * 60 * 1000;
export const SIMILAR_WORDS = 5;
export const MAX_DUP_PAGES = 3;

export const EXIT = Object.freeze({ OK: 0, ERROR: 1, USAGE: 2, DUPLICATES: 3, BLOCKED: 4, CLAIMED: 5 });

const FP_MARKER_RE = /<!-- meeko-feedback:fp=([0-9a-f]{12}) v=\d+ -->/;
const CLAIM_RE = /<!-- meeko-claim agent=(\S+) branch=(\S+) at=(\S+) -->/;
const UNCLAIM_RE = /<!-- meeko-unclaim agent=(\S+) at=(\S+) -->/;
const STOPWORDS = new Set((
  'a al algo con como cual cuando de del donde el ella en es esta este esto la las lo los mas me mi no para pero por que se si sin sobre su sus un una uno y ya ' +
  'about after all also and any are because been before but can could does doing for from has have into its not only should that the their then there these this those when where which while will with would'
).split(/\s+/));

// ------------------------------------------------------------------- errors

export class CliError extends Error {
  /** @param {string} message @param {number} [exitCode] @param {Record<string, unknown>} [data] */
  constructor(message, exitCode = EXIT.ERROR, data = {}) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
    this.data = data;
  }
}
export const usageError = (message) => new CliError(message, EXIT.USAGE);

// ----------------------------------------------------- normalization / hashes

const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');

/** Lowercase, no diacritics, no quotes/backticks/punctuation, collapsed spaces. @param {string} title */
export function normalizeTitle(title) {
  return title
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[`'"‘’“”«»]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Deterministic 12-hex fingerprint of a report. @param {string} title @param {string} component */
export function fingerprint(title, component) {
  return sha256Hex(`${normalizeTitle(title)}|${component}`).slice(0, FP_LENGTH);
}

/** Up to `max` most significant words of a title (stopwords removed, longest first, original order kept). @param {string} title @param {number} [max] */
export function significantWords(title, max = SIMILAR_WORDS) {
  const unique = [...new Set(normalizeTitle(title).split(' '))].filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const keep = new Set([...unique].sort((a, b) => b.length - a.length).slice(0, max));
  return unique.filter((w) => keep.has(w));
}

export const fingerprintMarker = (fp) => `<!-- meeko-feedback:fp=${fp} v=${MARKER_VERSION} -->`;
export const hasFingerprint = (body, fp) => (body ?? '').match(FP_MARKER_RE)?.[1] === fp;

/** Hash identifying a comment: the explicit key, or the whitespace/case-normalized body. @param {string} body @param {string} [key] */
export function commentHash(body, key) {
  const basis = key ? `key:${key}` : `body:${body.toLowerCase().replace(/\s+/g, ' ').trim()}`;
  return sha256Hex(basis).slice(0, FP_LENGTH);
}
export const commentMarker = (hash) => `<!-- meeko-feedback:c=${hash} -->`;
export const hasCommentMarker = (body, hash) => (body ?? '').includes(commentMarker(hash));

// ---------------------------------------------------------------- sanitizing

const SECRET_PATTERNS = [
  ['token de GitHub (gh*_)', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['token de GitHub (github_pat_)', /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ['clave tipo sk-', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['clave de AWS (AKIA)', /\bAKIA[0-9A-Z]{16}\b/],
  ['token de Slack (xox)', /\bxox[bap]-[A-Za-z0-9-]{10,}/],
  ['clave privada (BEGIN PRIVATE KEY)', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['JWT', /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/],
  ['asignación password/secret/token', /\b(?:password|secret|token)\s*=\s*["']?(?![<${*.\s"'])[^\s"'&]{3,}/i],
  ['URL con credenciales', /:\/\/[^\s/:@]+:[^\s/@]+@/],
];

/** Name of the first secret pattern found in `text` (never the value), or null. @param {string} text @returns {string|null} */
export function findSecret(text) {
  return SECRET_PATTERNS.find(([, re]) => re.test(text))?.[0] ?? null;
}

const PATH_PATTERNS = [
  /\/mnt\/[a-z]\/Users\/[^/\s"'`]+/gi,
  /[A-Za-z]:[\\/]Users[\\/][^\\/\s"'`]+/g,
  /\/home\/[^/\s"'`]+/g,
  /\/Users\/[^/\s"'`]+/g,
];

/** Replaces personal home directories with `~`. @param {string} text */
export function redactPaths(text) {
  return PATH_PATTERNS.reduce((acc, re) => acc.replace(re, '~'), text);
}

/**
 * Aborts (exit 4) when a secret is present, otherwise returns the text with personal paths redacted.
 * @param {string} text @param {string} what name of the field, for the error message
 */
export function sanitize(text, what) {
  const pattern = findSecret(text);
  if (pattern) throw new CliError(`Bloqueado: ${what} contiene un posible secreto (${pattern}). Quítalo y vuelve a intentarlo.`, EXIT.BLOCKED, { pattern, field: what });
  return redactPaths(text);
}

// ------------------------------------------------------------- argument parsing

const OPTIONS = {
  json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, 'dry-run': { type: 'boolean' }, 'force-new': { type: 'boolean' },
  state: { type: 'string' }, limit: { type: 'string' }, type: { type: 'string' }, title: { type: 'string' },
  component: { type: 'string' }, priority: { type: 'string' }, 'body-file': { type: 'string' }, version: { type: 'string' },
  source: { type: 'string' }, key: { type: 'string' }, agent: { type: 'string' }, branch: { type: 'string' }, status: { type: 'string' },
};
/** Allowed positional counts per command (after the command name). */
export const COMMANDS = Object.freeze({
  doctor: [0, 0], search: [1, Infinity], report: [0, 0], comment: [1, 1], status: [1, 1], 'fixed-in': [1, 1],
  board: [0, 0], claim: [1, 1], unclaim: [1, 1], 'set-status': [2, 2], release: [1, 1], 'project-setup': [0, 0],
});

/**
 * Parses argv into `{command, positionals, flags}`; throws a usage error (exit 2) on any problem.
 * @param {string[]} argv
 * @returns {{command: string|undefined, positionals: string[], flags: Record<string, any>}}
 */
export function parseArgv(argv) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw usageError(`Uso incorrecto: ${err.message}`);
  }
  const [command, ...positionals] = parsed.positionals;
  const flags = parsed.values;
  if (command && !flags.help) {
    const range = COMMANDS[command];
    if (!range) throw usageError(`Comando desconocido: ${command}`);
    if (positionals.length < range[0] || positionals.length > range[1]) throw usageError(`Número de argumentos incorrecto para «${command}».`);
  }
  if (flags.state !== undefined && !['open', 'closed', 'all'].includes(flags.state)) throw usageError('--state debe ser open, closed o all.');
  if (flags.limit !== undefined && !/^[1-9]\d{0,3}$/.test(flags.limit)) throw usageError('--limit debe ser un entero positivo.');
  return { command, positionals, flags };
}

/** @param {string} raw e.g. "12" or "#12" */
export function parseIssueNumber(raw) {
  if (!/^#?[1-9]\d*$/.test(raw)) throw usageError(`Número de issue no válido: ${raw}`);
  return Number(raw.replace('#', ''));
}

/**
 * Validates and normalizes the options of `report`.
 * @param {Record<string, any>} flags
 * @returns {{type: string, title: string, component: string, priority: string, version?: string, source?: string}}
 */
export function validateReportFlags(flags) {
  const { type, title, component, priority } = flags;
  if (type === 'security') throw new CliError(`Los problemas de seguridad no se reportan como issue público. Usa el informe privado: ${SECURITY_ADVISORY_URL}`, EXIT.BLOCKED, { advisoryUrl: SECURITY_ADVISORY_URL });
  if (!type || !(type in TYPE_LABELS)) throw usageError(`--type obligatorio. Valores: ${Object.keys(TYPE_LABELS).join(', ')}`);
  if (!title?.trim()) throw usageError('--title es obligatorio.');
  if (!COMPONENTS.includes(component)) throw usageError(`--component obligatorio. Valores: ${COMPONENTS.join(', ')}`);
  if (!PRIORITIES.includes(priority)) throw usageError(`--priority obligatorio. Valores: ${PRIORITIES.join(', ')}`);
  return { type, title: title.trim(), component, priority, version: flags.version, source: flags.source };
}

/** Labels for a new issue. @param {string} type @param {string} priority */
export const labelsFor = (type, priority) => [...TYPE_LABELS[type], `priority:${priority}`, TRIAGE_LABEL];

// --------------------------------------------------------------- body building

/**
 * Final issue body: user text + metadata block + fingerprint marker.
 * @param {string} userBody @param {{version: string, component: string, priority: string, source?: string}} meta @param {string} fp
 */
export function buildBody(userBody, { version, component, priority, source }, fp) {
  const lines = [
    `- **Versión de Meeko:** ${version}`,
    `- **Componente:** ${component}`,
    `- **Prioridad sugerida:** ${priority}`,
    ...(source ? [`- **Origen:** ${source}`] : []),
  ];
  return `${userBody.trim()}\n\n---\n${lines.join('\n')}\n\n${fingerprintMarker(fp)}\n`;
}

/** Comment body plus its dedupe marker. @param {string} body @param {string} hash */
export const buildCommentBody = (body, hash) => `${body.trim()}\n\n${commentMarker(hash)}\n`;

// ------------------------------------------------------- reconciliation (pure)

/**
 * Among REST issue items carrying the fingerprint, picks the canonical one (lowest open number,
 * or lowest overall when none is open) and lists the extra open duplicates.
 * @param {Array<{number: number, state: string, body?: string|null, pull_request?: unknown}>} issues
 * @param {string} fp
 * @returns {{canonical: object|null, duplicates: object[], matches: object[]}}
 */
export function pickCanonical(issues, fp) {
  const matches = issues.filter((i) => !i.pull_request && hasFingerprint(i.body, fp)).sort((a, b) => a.number - b.number);
  const open = matches.filter((i) => i.state === 'open');
  const canonical = open[0] ?? matches[0] ?? null;
  return { canonical, duplicates: open.filter((i) => i !== canonical), matches };
}

/**
 * Decides who holds an issue claim. Oldest live claim (GitHub creation order) wins; claims older than
 * the TTL and claims followed by an unclaim of the same agent are ignored.
 * @param {Array<{id: number, body?: string|null, created_at: string, user?: {login?: string}}>} comments
 * @param {number} now epoch ms
 * @returns {{winner: object|null, active: object[]}}
 */
export function resolveClaim(comments, now) {
  const ordered = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const live = new Map();
  for (const c of ordered) {
    const claim = c.body?.match(CLAIM_RE);
    const unclaim = c.body?.match(UNCLAIM_RE);
    const createdMs = Date.parse(c.created_at);
    if (claim) {
      const prev = live.get(claim[1]);
      if (prev && createdMs - prev.createdMs < CLAIM_TTL_MS) continue;
      live.set(claim[1], { agent: claim[1], branch: claim[2], at: claim[3], commentId: c.id, createdAt: c.created_at, createdMs, login: c.user?.login });
    } else if (unclaim) {
      live.delete(unclaim[1]);
    }
  }
  const active = [...live.values()].filter((c) => now - c.createdMs < CLAIM_TTL_MS);
  return { winner: active[0] ?? null, active };
}

const safeToken = (value) => String(value || '-').replace(/[^\w.@/-]/g, '_');
export const claimMarker = (agent, branch, at) => `<!-- meeko-claim agent=${safeToken(agent)} branch=${safeToken(branch)} at=${at} -->`;
export const unclaimMarker = (agent, at) => `<!-- meeko-unclaim agent=${safeToken(agent)} at=${at} -->`;
export { safeToken };

// ------------------------------------------------------------ versions & tags

const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)$/;
export const isSemver = (v) => /^\d+\.\d+\.\d+$/.test(v);
export const tagFor = (version) => `v${version}`;

/** Stable release tags (vX.Y.Z) sorted ascending by version. @param {string[]} names */
export function sortReleaseTags(names) {
  const key = (n) => n.match(TAG_RE).slice(1).map(Number);
  return names.filter((n) => TAG_RE.test(n)).sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
  });
}

/** A commit is contained in a tag when `compare <tag>...<sha>` reports behind/identical. @param {string} status */
export const isContainedStatus = (status) => status === 'behind' || status === 'identical';

/**
 * First element for which an async predicate holds, assuming it is monotonic (false...false true...true).
 * @template T @param {T[]} items @param {(item: T) => Promise<boolean>|boolean} predicate @returns {Promise<T|null>}
 */
export async function firstTrue(items, predicate) {
  let [lo, hi] = [0, items.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (await predicate(items[mid])) hi = mid; else lo = mid + 1;
  }
  return items[lo] ?? null;
}

/** Highest lifecycle stage of an issue given its PRs and release info. @param {{prs: Array<{state: string}>, tag: string|null, onNpm: boolean}} info */
export function lifecycleStage({ prs, tag, onNpm }) {
  if (tag && onNpm) return 'disponible';
  if (tag) return 'publicada';
  if (prs.some((p) => p.state === 'MERGED')) return 'fusionada';
  if (prs.some((p) => p.state === 'OPEN')) return 'implementada';
  return 'sin-pr';
}

/** Walks up from `startDir` looking for node_modules/@meekojs/meeko/package.json. @returns {string|null} installed version */
export function detectInstalledVersion(startDir = process.cwd()) {
  for (let dir = resolve(startDir); ; dir = dirname(dir)) {
    const file = join(dir, 'node_modules', '@meekojs', 'meeko', 'package.json');
    if (existsSync(file)) {
      try { return JSON.parse(readFileSync(file, 'utf8')).version ?? null; } catch { return null; }
    }
    if (dirname(dir) === dir) return null;
  }
}

// ---------------------------------------------------------------- misc helpers

/** Unique issues by number, keeping the first occurrence. @template {{number: number}} T @param {T[][]} lists */
export function mergeByNumber(...lists) {
  const map = new Map();
  for (const item of lists.flat()) if (!map.has(item.number)) map.set(item.number, item);
  return [...map.values()];
}

/** Case-insensitive lookup of a Project item field value (gh lowercases the first letter of keys). */
export function fieldValue(item, name) {
  const key = Object.keys(item).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : item[key];
}

export const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Minimum gap between two Project mutations: a burst of writes trips GitHub's secondary rate limit (#663). */
export const MUTATION_GAP_MS = 1000;

/**
 * Returns a function that resolves once at least `gapMs` have passed since the previous call it let through.
 * `now` and `sleep` are injectable for tests.
 * @param {number} gapMs @param {{now?: () => number, sleep?: (ms: number) => Promise<void>}} [clock]
 */
export function createPacer(gapMs, { now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  let last = -Infinity;
  return async () => {
    const wait = last + gapMs - now();
    if (wait > 0) await sleep(wait);
    last = now();
  };
}
