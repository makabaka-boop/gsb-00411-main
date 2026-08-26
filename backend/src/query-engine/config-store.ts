import { readFileSync, watchFile, unwatchFile } from 'fs';
import { resolve } from 'path';
import { FieldsConfigData, FieldConfig, OperatorConfig, FieldType } from './types';

export class ConfigLoadError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message);
    this.name = 'ConfigLoadError';
  }
}

const VALID_FIELD_TYPES: ReadonlySet<FieldType> = new Set(['text', 'number', 'date', 'select']);

function validateConfigData(data: unknown): FieldsConfigData {
  if (!data || typeof data !== 'object') {
    throw new ConfigLoadError('配置必须是对象');
  }

  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.fields)) {
    throw new ConfigLoadError('fields 必须是数组');
  }
  if (!Array.isArray(obj.operators)) {
    throw new ConfigLoadError('operators 必须是数组');
  }

  const fields: FieldConfig[] = [];
  const fieldNames = new Set<string>();

  for (let i = 0; i < obj.fields.length; i++) {
    const f = obj.fields[i] as Record<string, unknown>;
    if (!f || typeof f !== 'object') {
      throw new ConfigLoadError(`fields[${i}] 必须是对象`);
    }
    if (typeof f.name !== 'string' || !f.name) {
      throw new ConfigLoadError(`fields[${i}].name 必须是非空字符串`);
    }
    if (fieldNames.has(f.name)) {
      throw new ConfigLoadError(`字段名重复: ${f.name}`);
    }
    if (typeof f.label !== 'string') {
      throw new ConfigLoadError(`fields[${i}].label 必须是字符串`);
    }
    if (typeof f.type !== 'string' || !VALID_FIELD_TYPES.has(f.type as FieldType)) {
      throw new ConfigLoadError(`fields[${i}].type 无效: ${f.type}`);
    }

    const field: FieldConfig = {
      name: f.name,
      label: f.label,
      type: f.type as FieldType,
    };

    if (f.options !== undefined) {
      if (!Array.isArray(f.options)) {
        throw new ConfigLoadError(`fields[${i}].options 必须是数组`);
      }
      field.options = f.options.map((opt: unknown, j: number) => {
        const o = opt as Record<string, unknown>;
        if (!o || typeof o !== 'object') {
          throw new ConfigLoadError(`fields[${i}].options[${j}] 必须是对象`);
        }
        if (typeof o.value !== 'string') {
          throw new ConfigLoadError(`fields[${i}].options[${j}].value 必须是字符串`);
        }
        if (typeof o.label !== 'string') {
          throw new ConfigLoadError(`fields[${i}].options[${j}].label 必须是字符串`);
        }
        return { value: o.value, label: o.label };
      });
    }

    fieldNames.add(f.name);
    fields.push(field);
  }

  const operators: OperatorConfig[] = [];
  const operatorNames = new Set<string>();

  for (let i = 0; i < obj.operators.length; i++) {
    const op = obj.operators[i] as Record<string, unknown>;
    if (!op || typeof op !== 'object') {
      throw new ConfigLoadError(`operators[${i}] 必须是对象`);
    }
    if (typeof op.name !== 'string' || !op.name) {
      throw new ConfigLoadError(`operators[${i}].name 必须是非空字符串`);
    }
    if (operatorNames.has(op.name)) {
      throw new ConfigLoadError(`操作符名重复: ${op.name}`);
    }
    if (typeof op.label !== 'string') {
      throw new ConfigLoadError(`operators[${i}].label 必须是字符串`);
    }
    if (!Array.isArray(op.types)) {
      throw new ConfigLoadError(`operators[${i}].types 必须是数组`);
    }

    const types: FieldType[] = [];
    for (let j = 0; j < op.types.length; j++) {
      const t = op.types[j];
      if (typeof t !== 'string' || !VALID_FIELD_TYPES.has(t as FieldType)) {
        throw new ConfigLoadError(`operators[${i}].types[${j}] 无效: ${t}`);
      }
      types.push(t as FieldType);
    }

    operatorNames.add(op.name);
    operators.push({
      name: op.name,
      label: op.label,
      types,
    });
  }

  return { fields, operators };
}

export interface FieldConfigStore {
  getConfig(): FieldsConfigData;
  getFields(): FieldConfig[];
  getOperators(): OperatorConfig[];
  getFieldMap(): ReadonlyMap<string, FieldConfig>;
  getOperatorMap(): ReadonlyMap<string, OperatorConfig>;
  getValidFieldNames(): string[];
  getValidOperatorNames(): string[];
  reload(): void;
}

export function createFieldConfigStore(
  configPath?: string,
  logger?: { info: (msg: string, meta?: Record<string, unknown>) => void; error: (msg: string, meta?: Record<string, unknown>) => void; warn: (msg: string, meta?: Record<string, unknown>) => void }
): FieldConfigStore & { close(): void; startWatching(): void } {
  const resolvedPath = configPath || resolve(process.cwd(), 'fields-config.json');

  let currentConfig: FieldsConfigData = { fields: [], operators: [] };
  let initialized = false;
  let watching = false;

  const fieldMap = new Map<string, FieldConfig>();
  const operatorMap = new Map<string, OperatorConfig>();

  function rebuildMaps(): void {
    fieldMap.clear();
    operatorMap.clear();
    for (const f of currentConfig.fields) {
      fieldMap.set(f.name, { ...f, options: f.options ? [...f.options] : undefined });
    }
    for (const op of currentConfig.operators) {
      operatorMap.set(op.name, { ...op, types: [...op.types] });
    }
  }

  function loadFromFile(): FieldsConfigData {
    const raw = readFileSync(resolvedPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return validateConfigData(parsed);
  }

  function initialize(): void {
    if (initialized) return;
    try {
      currentConfig = loadFromFile();
      rebuildMaps();
      initialized = true;
      logger?.info('字段配置加载成功', {
        path: resolvedPath,
        fieldsCount: currentConfig.fields.length,
        operatorsCount: currentConfig.operators.length,
      });
    } catch (err) {
      logger?.error('字段配置初始加载失败，使用空配置', {
        path: resolvedPath,
        error: err instanceof Error ? err.message : String(err),
      });
      currentConfig = { fields: [], operators: [] };
      rebuildMaps();
      initialized = true;
    }
  }

  function reload(): void {
    try {
      const newConfig = loadFromFile();
      const newFieldMap = new Map<string, FieldConfig>();
      const newOperatorMap = new Map<string, OperatorConfig>();

      for (const f of newConfig.fields) {
        newFieldMap.set(f.name, { ...f, options: f.options ? [...f.options] : undefined });
      }
      for (const op of newConfig.operators) {
        newOperatorMap.set(op.name, { ...op, types: [...op.types] });
      }

      currentConfig = newConfig;
      fieldMap.clear();
      operatorMap.clear();
      for (const [k, v] of newFieldMap) fieldMap.set(k, v);
      for (const [k, v] of newOperatorMap) operatorMap.set(k, v);

      logger?.info('字段配置热更新成功', {
        path: resolvedPath,
        fieldsCount: newConfig.fields.length,
        operatorsCount: newConfig.operators.length,
      });
    } catch (err) {
      logger?.error('字段配置热更新失败，保留上一份有效配置', {
        path: resolvedPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function startWatching(): void {
    if (watching) return;
    try {
      watchFile(resolvedPath, { interval: 1000 }, () => {
        reload();
      });
      watching = true;
      logger?.info('字段配置文件监听已启动', { path: resolvedPath });
    } catch (err) {
      logger?.warn('无法监听字段配置文件', {
        path: resolvedPath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function close(): void {
    if (watching) {
      try {
        unwatchFile(resolvedPath);
      } catch {
        // ignore
      }
      watching = false;
    }
  }

  initialize();

  return {
    getConfig(): FieldsConfigData {
      return {
        fields: currentConfig.fields.map(f => ({ ...f, options: f.options ? [...f.options] : undefined })),
        operators: currentConfig.operators.map(op => ({ ...op, types: [...op.types] })),
      };
    },
    getFields(): FieldConfig[] {
      return currentConfig.fields.map(f => ({ ...f, options: f.options ? [...f.options] : undefined }));
    },
    getOperators(): OperatorConfig[] {
      return currentConfig.operators.map(op => ({ ...op, types: [...op.types] }));
    },
    getFieldMap(): ReadonlyMap<string, FieldConfig> {
      return new Map(fieldMap);
    },
    getOperatorMap(): ReadonlyMap<string, OperatorConfig> {
      return new Map(operatorMap);
    },
    getValidFieldNames(): string[] {
      return currentConfig.fields.map(f => f.name);
    },
    getValidOperatorNames(): string[] {
      return currentConfig.operators.map(op => op.name);
    },
    reload,
    close,
    startWatching,
  };
}

export function loadFieldsConfigFromPath(configPath: string): FieldsConfigData {
  const raw = readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw);
  return validateConfigData(parsed);
}
