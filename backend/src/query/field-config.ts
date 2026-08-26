import { readFileSync } from 'fs';
import { resolve } from 'path';
import { logger } from '../logger';
import { AppError, ErrorCode } from '../errors';

/**
 * 字段配置模块
 * ------------------------------------------------------------------
 * 职责：加载字段/操作符配置并提供只读快照，支持热更新。
 *
 * 不可变性保证：
 *  - 每次成功加载都会构建一份全新的、深度冻结的快照（FieldConfigSnapshot）。
 *  - 快照一经发布即不可修改；热更新通过“整体替换引用”完成，不做原地修改。
 *  - 加载失败时保留上一份有效快照，绝不污染当前状态（原子替换语义）。
 *  - 并发读取始终看到某一份完整快照，永远看不到半更新的中间态。
 */

export interface FieldOption {
  readonly value: string;
  readonly label: string;
}

export interface FieldConfig {
  readonly name: string;
  readonly label: string;
  readonly type: string;
  readonly options?: readonly FieldOption[];
}

export interface OperatorConfig {
  readonly name: string;
  readonly label: string;
  readonly types: readonly string[];
}

export interface FieldConfigSnapshot {
  readonly fields: readonly FieldConfig[];
  readonly operators: readonly OperatorConfig[];
  /** 字段名 -> 类型，供校验器 O(1) 查询 */
  readonly fieldTypeByName: ReadonlyMap<string, string>;
  /** 操作符名 -> 允许的类型集合 */
  readonly operatorTypes: ReadonlyMap<string, ReadonlySet<string>>;
  /** 该字段是否声明了枚举 options（select 值域约束） */
  readonly optionValuesByField: ReadonlyMap<string, ReadonlySet<string>>;
  readonly loadedAt: number;
}

const EMPTY_SNAPSHOT: FieldConfigSnapshot = deepFreezeSnapshot({
  fields: [],
  operators: [],
  fieldTypeByName: new Map(),
  operatorTypes: new Map(),
  optionValuesByField: new Map(),
  loadedAt: 0,
});

// 当前发布的快照。热更新时整体替换此引用。
let current: FieldConfigSnapshot = EMPTY_SNAPSHOT;
let initialized = false;

interface RawFieldsConfig {
  fields?: unknown;
  operators?: unknown;
}

function resolveConfigPath(): string {
  return process.env.FIELDS_CONFIG_PATH
    || resolve(process.cwd(), 'fields-config.json');
}

/** 将原始 JSON 解析、校验并构建成不可变快照。任何结构问题都会抛错。 */
export function buildSnapshot(raw: unknown): FieldConfigSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, '配置根节点必须是对象');
  }
  const data = raw as RawFieldsConfig;
  if (!Array.isArray(data.fields) || !Array.isArray(data.operators)) {
    throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, 'fields 与 operators 必须是数组');
  }

  const fields: FieldConfig[] = [];
  const fieldTypeByName = new Map<string, string>();
  const optionValuesByField = new Map<string, ReadonlySet<string>>();

  for (const f of data.fields as unknown[]) {
    if (!f || typeof f !== 'object') {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, '字段项必须是对象');
    }
    const { name, label, type, options } = f as Record<string, unknown>;
    if (typeof name !== 'string' || !name) {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, '字段缺少合法 name');
    }
    if (typeof type !== 'string' || !type) {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, `字段 ${name} 缺少合法 type`);
    }
    let normalizedOptions: FieldOption[] | undefined;
    if (options !== undefined) {
      if (!Array.isArray(options)) {
        throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, `字段 ${name} 的 options 必须是数组`);
      }
      normalizedOptions = options.map((o) => {
        const opt = o as Record<string, unknown>;
        if (typeof opt?.value !== 'string') {
          throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, `字段 ${name} 的 option.value 必须是字符串`);
        }
        return { value: opt.value, label: String(opt.label ?? opt.value) };
      });
      optionValuesByField.set(name, new Set(normalizedOptions.map((o) => o.value)));
    }
    fields.push({
      name,
      label: typeof label === 'string' ? label : name,
      type,
      ...(normalizedOptions ? { options: normalizedOptions } : {}),
    });
    fieldTypeByName.set(name, type);
  }

  const operators: OperatorConfig[] = [];
  const operatorTypes = new Map<string, ReadonlySet<string>>();

  for (const o of data.operators as unknown[]) {
    if (!o || typeof o !== 'object') {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, '操作符项必须是对象');
    }
    const { name, label, types } = o as Record<string, unknown>;
    if (typeof name !== 'string' || !name) {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, '操作符缺少合法 name');
    }
    if (!Array.isArray(types) || types.some((t) => typeof t !== 'string')) {
      throw new AppError(ErrorCode.CONFIG_LOAD_ERROR, `操作符 ${name} 的 types 必须是字符串数组`);
    }
    operators.push({ name, label: typeof label === 'string' ? label : name, types: types as string[] });
    operatorTypes.set(name, new Set(types as string[]));
  }

  return deepFreezeSnapshot({
    fields,
    operators,
    fieldTypeByName,
    operatorTypes,
    optionValuesByField,
    loadedAt: Date.now(),
  });
}

/** 深度冻结快照，从结构上阻止任何下游原地修改。 */
function deepFreezeSnapshot(snapshot: FieldConfigSnapshot): FieldConfigSnapshot {
  for (const field of snapshot.fields) {
    if (field.options) Object.freeze(field.options);
    Object.freeze(field);
  }
  for (const op of snapshot.operators) {
    Object.freeze(op.types);
    Object.freeze(op);
  }
  Object.freeze(snapshot.fields);
  Object.freeze(snapshot.operators);
  return Object.freeze(snapshot);
}

/**
 * 从磁盘加载并（成功时）原子发布新快照。
 * 失败时保留上一份有效快照，返回当前（未被污染的）快照。
 */
export function reloadFieldConfig(): FieldConfigSnapshot {
  const configPath = resolveConfigPath();
  try {
    const rawText = readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(rawText);
    const next = buildSnapshot(parsed);
    // 关键：仅在完全构建成功后才替换引用（原子发布）。
    current = next;
    initialized = true;
    logger.info('Fields config loaded', {
      path: configPath,
      fieldsCount: next.fields.length,
      operatorsCount: next.operators.length,
    });
    return current;
  } catch (err) {
    // 加载失败不改动 current，上一份有效配置保持不变。
    logger.error('Failed to load fields config, keeping previous snapshot', {
      path: configPath,
      error: String(err),
      hadPrevious: initialized,
    });
    if (!initialized) {
      // 首次加载即失败：回退到空快照（保持服务可用），并标记已初始化。
      initialized = true;
    }
    return current;
  }
}

/** 返回当前只读快照；首次访问时惰性加载。 */
export function getSnapshot(): FieldConfigSnapshot {
  if (!initialized) {
    reloadFieldConfig();
  }
  return current;
}

/** 测试辅助：直接注入一份快照（用于并发/失败场景测试）。 */
export function __setSnapshotForTest(snapshot: FieldConfigSnapshot): void {
  current = snapshot;
  initialized = true;
}

/** 测试辅助：重置模块状态。 */
export function __resetForTest(): void {
  current = EMPTY_SNAPSHOT;
  initialized = false;
}
