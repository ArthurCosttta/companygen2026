import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __SCHEMAS_DIR = path.dirname(fileURLToPath(import.meta.url));
const schemaCache = new Map();

export const CG1_SCHEMA_KINDS = [
  'catalog',
  'brief-input',
  'proposal',
  'approved-brief',
  'manifest',
  'inspector-input',
  'delta',
  'repair-envelope',
  'publication',
  'whatsapp',
  'image-briefs',
  'catalog-enrichment',
];

function loadSchemaFile(fileName) {
  const safeName = path.basename(fileName);
  const fullPath = path.join(__SCHEMAS_DIR, safeName);
  if (!existsSync(fullPath)) {
    throw new Error(`Schema CG/1.0 não encontrado: ${safeName}`);
  }
  if (!schemaCache.has(fullPath)) {
    schemaCache.set(fullPath, JSON.parse(readFileSync(fullPath, 'utf8')));
  }
  return schemaCache.get(fullPath);
}

function resolveJsonPointer(rootDoc, pointer) {
  if (!pointer || pointer === '#') return rootDoc;
  const clean = pointer.replace(/^#\//, '');
  let cur = rootDoc;
  for (const part of clean.split('/')) {
    const decoded = part.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur && typeof cur === 'object' && decoded in cur) {
      cur = cur[decoded];
    } else {
      return null;
    }
  }
  return cur;
}

function resolveRef(refStr, currentSchemaFile, rootSchema) {
  const [filePart, hashPart] = String(refStr || '').split('#');
  const targetFile = filePart ? path.basename(filePart) : currentSchemaFile;
  const targetRoot = filePart ? loadSchemaFile(targetFile) : rootSchema;
  const resolved = resolveJsonPointer(targetRoot, hashPart ? `#${hashPart}` : '#');
  return { node: resolved, schemaFile: targetFile, rootSchema: targetRoot };
}

function matchesSingleType(val, typeName) {
  if (typeName === 'null') return val === null;
  if (typeName === 'array') return Array.isArray(val);
  if (typeName === 'object') return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  if (typeName === 'integer') return typeof val === 'number' && Number.isInteger(val);
  if (typeName === 'number') return typeof val === 'number' && Number.isFinite(val);
  return typeof val === typeName;
}

function validateNode(value, schema, currentFile, rootSchema, dataPath, errors, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 32 || errors.length >= 25) return;

  if (schema.$ref) {
    const target = resolveRef(schema.$ref, currentFile, rootSchema);
    if (!target.node) {
      errors.push({ path: dataPath, code: 'BROKEN_REF', message: `$ref inválido: ${schema.$ref}` });
      return;
    }
    validateNode(value, target.node, target.schemaFile, target.rootSchema, dataPath, errors, depth + 1);
    return;
  }

  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    const anyPassed = schema.anyOf.some((branch) => {
      const subErrors = [];
      validateNode(value, branch, currentFile, rootSchema, dataPath, subErrors, depth + 1);
      return subErrors.length === 0;
    });
    if (!anyPassed) {
      errors.push({ path: dataPath, code: 'ANY_OF_MISMATCH', message: `Valor em ${dataPath} não corresponde a nenhum formato permitido` });
    }
    return;
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    let matches = 0;
    for (const branch of schema.oneOf) {
      const subErrors = [];
      validateNode(value, branch, currentFile, rootSchema, dataPath, subErrors, depth + 1);
      if (subErrors.length === 0) matches += 1;
    }
    if (matches !== 1) {
      errors.push({ path: dataPath, code: 'ONE_OF_MISMATCH', message: `Valor em ${dataPath} deveria corresponder a exatamente 1 esquema (correspondeu a ${matches})` });
    }
    return;
  }

  if (schema.type !== undefined) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    const okType = allowedTypes.some((t) => matchesSingleType(value, t));
    if (!okType) {
      errors.push({
        path: dataPath,
        code: 'TYPE_MISMATCH',
        message: `Esperado ${allowedTypes.join('|')} em ${dataPath}`,
      });
      return;
    }
  }

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    errors.push({ path: dataPath, code: 'CONST_MISMATCH', message: `Esperado constante ${JSON.stringify(schema.const)} em ${dataPath}` });
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    errors.push({ path: dataPath, code: 'ENUM_MISMATCH', message: `Valor não permitido em ${dataPath}` });
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push({ path: dataPath, code: 'MIN_LENGTH', message: `Mínimo ${schema.minLength} caracteres em ${dataPath}` });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push({ path: dataPath, code: 'MAX_LENGTH', message: `Máximo ${schema.maxLength} caracteres em ${dataPath}` });
    }
    if (schema.pattern) {
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) {
        errors.push({ path: dataPath, code: 'PATTERN_MISMATCH', message: `Padrão inválido em ${dataPath}` });
      }
    }
  }

  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push({ path: dataPath, code: 'MINIMUM', message: `Valor abaixo de ${schema.minimum} em ${dataPath}` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push({ path: dataPath, code: 'MAXIMUM', message: `Valor acima de ${schema.maximum} em ${dataPath}` });
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push({ path: dataPath, code: 'MIN_ITEMS', message: `Mínimo ${schema.minItems} itens em ${dataPath}` });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push({ path: dataPath, code: 'MAX_ITEMS', message: `Máximo ${schema.maxItems} itens em ${dataPath}` });
    }
    if (schema.items) {
      for (let i = 0; i < value.length && errors.length < 25; i += 1) {
        validateNode(value[i], schema.items, currentFile, rootSchema, `${dataPath}[${i}]`, errors, depth + 1);
      }
    }
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!(reqKey in value)) {
          errors.push({ path: `${dataPath}.${reqKey}`, code: 'MISSING_REQUIRED', message: `Campo obrigatório ausente: ${dataPath}.${reqKey}` });
        }
      }
    }
    const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
    for (const [k, propVal] of Object.entries(value)) {
      if (errors.length >= 25) break;
      if (k in props) {
        validateNode(propVal, props[k], currentFile, rootSchema, `${dataPath}.${k}`, errors, depth + 1);
      } else if (schema.additionalProperties === false) {
        errors.push({ path: `${dataPath}.${k}`, code: 'UNKNOWN_PROPERTY', message: `Propriedade não permitida em ${dataPath}: ${k}` });
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateNode(propVal, schema.additionalProperties, currentFile, rootSchema, `${dataPath}.${k}`, errors, depth + 1);
      }
    }
  }
}

/**
 * Valida qualquer payload da trilha CG/1.0 contra shared/schemas/cg1/<kind>.schema.json.
 */
export function validateCg1Artifact(kind, data) {
  if (!CG1_SCHEMA_KINDS.includes(kind)) {
    return {
      ok: false,
      kind,
      errors: [{ path: '$', code: 'UNKNOWN_SCHEMA_KIND', message: `Schema CG/1.0 desconhecido: ${kind}` }],
    };
  }
  const schemaFile = `${kind}.schema.json`;
  const rootSchema = loadSchemaFile(schemaFile);
  const errors = [];
  validateNode(data, rootSchema, schemaFile, rootSchema, '$', errors, 0);
  return {
    ok: errors.length === 0,
    kind,
    schemaFile,
    errors,
  };
}
