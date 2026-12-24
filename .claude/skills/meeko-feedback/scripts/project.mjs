// GitHub Project (v2) operations. Every function may throw MissingScopeError (no `project` scope)
// or ProjectMissingError; `tryProject` turns those into warnings so callers can degrade.
import { MissingScopeError, run, runJson } from './gh.mjs';
import {
  AUTH_REFRESH_COMMAND, FIELD, FIELD_OPTIONS, PROJECT_TITLE, REPO_NAME, REPO_OWNER, STATUS_BACKLOG, STATUS_OPTIONS,
  MUTATION_GAP_MS, TEXT_FIELDS, capitalize, createPacer,
} from './lib.mjs';

const OWNER = REPO_OWNER;
const MAX_ITEMS = 500;
/** Every Project write waits its turn, so a loop over many issues does not burst (#663). */
const paceMutation = createPacer(MUTATION_GAP_MS);

export class ProjectMissingError extends Error {
  constructor() {
    super(`No existe el Project «${PROJECT_TITLE}» de ${OWNER}. Créalo con: meeko-feedback project-setup`);
    this.name = 'ProjectMissingError';
  }
}

let cachedProject;

/** The Project of the repo owner, or null if it does not exist. */
export async function findProject() {
  if (cachedProject !== undefined) return cachedProject;
  const data = await runJson(['project', 'list', '--owner', OWNER, '--format', 'json', '--limit', '100']);
  cachedProject = data?.projects?.find((p) => p.title === PROJECT_TITLE) ?? null;
  return cachedProject;
}

export async function requireProject() {
  const project = await findProject();
  if (!project) throw new ProjectMissingError();
  return project;
}

/** @param {number} number project number */
export async function listFields(number) {
  const data = await runJson(['project', 'field-list', String(number), '--owner', OWNER, '--format', 'json', '--limit', '100']);
  return data?.fields ?? [];
}

/** Project items (raw JSON from gh). @param {number} [limit] */
export async function listItems(limit = MAX_ITEMS) {
  const { number } = await requireProject();
  const data = await runJson(['project', 'item-list', String(number), '--owner', OWNER, '--format', 'json', '--limit', String(limit)]);
  return data?.items ?? [];
}

/** Adds an issue/PR URL to the Project (idempotent). @param {string} url */
export async function ensureItem(url) {
  const { number } = await requireProject();
  await paceMutation();
  await run(['project', 'item-add', String(number), '--owner', OWNER, '--url', url]);
}

/**
 * Sets a field on the Project item of an issue. Text and single-select fields both use --value. Adds the issue to
 * the Project first unless `ensure` is false (for items that come from `listItems`, which are already there).
 */
export async function setItemField(url, field, value, { ensure = true } = {}) {
  const { number } = await requireProject();
  if (ensure) await ensureItem(url);
  await paceMutation();
  await run(['project', 'item-edit', String(number), '--owner', OWNER, '--url', url, '--field', field, '--value', value]);
}

/**
 * Runs a Project operation, converting a missing scope / missing Project / failure into a warning.
 * @template T @param {() => Promise<T>} fn @param {string[]} warnings @returns {Promise<T|null>}
 */
export async function tryProject(fn, warnings) {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof MissingScopeError
      ? `Falta el scope «project»: no se actualizó el tablero. Ejecuta: ${AUTH_REFRESH_COMMAND}`
      : `Project no actualizado: ${err.message.split('\n')[0]}`;
    if (!warnings.includes(msg)) warnings.push(msg);
    return null;
  }
}

/** Adds a new issue to the Project with Status=Backlog and its Priority and Component. */
export async function addIssueToProject(url, { priority, component }, warnings) {
  const done = await tryProject(async () => {
    await ensureItem(url);
    const values = [
      [FIELD.status, STATUS_BACKLOG], [FIELD.priority, capitalize(priority)],
      [FIELD.component, component],
    ];
    for (const [field, value] of values) await setItemField(url, field, value);
    return true;
  }, warnings);
  return done === true;
}

// ------------------------------------------------------------ project-setup

const GRAPHQL_UPDATE_FIELD = `mutation($fieldId: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]!) {
  updateProjectV2Field(input: {fieldId: $fieldId, singleSelectOptions: $options}) {
    projectV2Field { ... on ProjectV2SingleSelectField { id options { id name } } }
  }
}`;

/** Desired non-Status fields as `{name, type, options?}`. */
export function desiredFields() {
  return [
    ...Object.entries(FIELD_OPTIONS).map(([name, options]) => ({ name, type: 'SINGLE_SELECT', options: [...options] })),
    ...TEXT_FIELDS.map((name) => ({ name, type: 'TEXT' })),
  ];
}

const sameOptions = (field, names) => JSON.stringify(field?.options?.map((o) => o.name)) === JSON.stringify(names);

/**
 * Idempotent Project setup. With `dryRun` only reads and returns the plan.
 * @param {{dryRun: boolean}} options
 * @returns {Promise<{actions: string[], warnings: string[]}>}
 */
export async function setupProject({ dryRun }) {
  const actions = [];
  const warnings = [];
  const step = async (text, fn) => {
    actions.push(text);
    if (!dryRun) await fn();
  };

  let project = null;
  try {
    project = await findProject();
  } catch (err) {
    if (!dryRun || !(err instanceof MissingScopeError)) throw err;
    warnings.push(`No se pudo leer el estado actual (falta el scope «project»; ${AUTH_REFRESH_COMMAND}). El plan asume que no existe nada.`);
  }

  if (!project) {
    await step(`Crear Project privado «${PROJECT_TITLE}» bajo ${OWNER} y enlazarlo a ${REPO_OWNER}/${REPO_NAME}`, async () => {
      const created = await runJson(['project', 'create', '--owner', OWNER, '--title', PROJECT_TITLE, '--format', 'json']);
      project = created;
      await run(['project', 'edit', String(created.number), '--owner', OWNER, '--visibility', 'PRIVATE']);
      await run(['project', 'link', String(created.number), '--owner', OWNER, '--repo', REPO_NAME]);
    });
  } else {
    await step(`Enlazar el Project #${project.number} al repo (si no lo estaba)`, () =>
      run(['project', 'link', String(project.number), '--owner', OWNER, '--repo', REPO_NAME]).catch((e) => {
        if (!/already/i.test(e.message)) throw e;
      }));
  }

  const fields = project ? await listFields(project.number) : [];
  for (const wanted of desiredFields()) {
    if (fields.some((f) => f.name === wanted.name)) continue;
    const args = ['project', 'field-create', String(project?.number), '--owner', OWNER, '--name', wanted.name, '--data-type', wanted.type];
    if (wanted.options) args.push('--single-select-options', wanted.options.join(','));
    await step(`Crear campo ${wanted.type === 'TEXT' ? 'de texto' : 'single-select'} «${wanted.name}»`, () => run(args));
  }

  const statusNames = STATUS_OPTIONS.map((o) => o.name);
  const status = fields.find((f) => f.name === FIELD.status);
  if (!project || !status || !sameOptions(status, statusNames)) {
    await step(`Sustituir las opciones de Status por: ${statusNames.join(', ')} (los items con una opción eliminada pierden su valor)`, async () => {
      const body = JSON.stringify({ query: GRAPHQL_UPDATE_FIELD, variables: { fieldId: status.id, options: STATUS_OPTIONS } });
      await run(['api', 'graphql', '--input', '-'], { input: body });
    });
  }
  warnings.push('No automatizable por API: crear vistas (tablero/tabla) y activar los workflows integrados del Project. Hazlo en la web.');
  return { actions, warnings };
}
