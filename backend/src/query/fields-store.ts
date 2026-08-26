import { readFileSync, watch, FSWatcher } from 'fs';
import { resolve } from 'path';
import { AppError, ErrorCode } from '../errors';
import { logger } from '../logger';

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

export interface FieldsConfig {
  readonly fields: readonly FieldConfig[];
  readonly operators: readonly OperatorConfig[];
}

// 不可变配置快照：读取方在请求开始时获取一次引用，整个请求期间视图一致
export interface ConfigSnapshot {
  readonly version: number;
  readonly fields: readonly FieldConfig[];
  readonly operators: readonly OperatorConfig[];
  readonly fieldMap: ReadonlyMap<string, FieldConfig>;
  readonly operatorMap: ReadonlyMap<string, OperatorConfig>;
}

const ALLOWED_TYPES = new Set(['text', 'number', 'date', 'select']);
const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export type ConfigReader = (filePath: string) => string;
export type ConfigWatcherFactory = (filePath: string, onChange: () => void) => FSWatcher;

export interface FieldConfigStoreOptions {
  readonly filePath: string;
  readonly reader?: ConfigReader;
  readonly watcherFactory?: ConfigWatcherFactory;
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
  } else {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function configError(details: string): AppError {
  return new AppError(ErrorCode.CONFIG_ERROR, details, 500);
}

/**
 * 解析并校验字段配置内容。任何不合法都抛 CONFIG_ERROR；
 * 返回的配置深度冻结。格式与 fields-config.json 保持一致。
 */
export function parseFieldsConfig(raw: unknown): FieldsConfig {
  if (!isPlainObject(raw)) {
    throw configError('配置必须是对象');
  }
  if (!Array.isArray(raw.fields) || raw.fields.length === 0) {
    throw configError('fields 必须是非空数组');
  }
  if (!Array.isArray(raw.operators) || raw.operators.length === 0) {
    throw configError('operators 必须是非空数组');
  }

  const fieldNames = new Set<string>();
  const fields: FieldConfig[] = raw.fields.map((item: unknown, index: number) => {
    if (!isPlainObject(item)) throw configError(`fields[${index}] 必须是对象`);
    const { name, label, type, options } = item;
    if (typeof name !== 'string' || !IDENTIFIER_PATTERN.test(name)) {
      throw configError(`fields[${index}].name 非法: ${String(name)}`);
    }
    if (fieldNames.has(name)) throw configError(`字段名重复: ${name}`);
    fieldNames.add(name);
    if (typeof label !== 'string' || label.length === 0) {
      throw configError(`fields[${index}].label 必须是非空字符串`);
    }
    if (typeof type !== 'string' || !ALLOWED_TYPES.has(type)) {
      throw configError(`fields[${index}].type 非法: ${String(type)}`);
    }
    let frozenOptions: FieldOption[] | undefined;
    if (options !== undefined) {
      if (!Array.isArray(options)) throw configError(`fields[${index}].options 必须是数组`);
      const optionValues = new Set<string>();
      frozenOptions = options.map((opt: unknown, optIndex: number) => {
        if (!isPlainObject(opt)) throw configError(`fields[${index}].options[${optIndex}] 必须是对象`);
        if (typeof opt.value !== 'string' || opt.value.length === 0) {
          throw configError(`fields[${index}].options[${optIndex}].value 非法`);
        }
        if (optionValues.has(opt.value)) {
          throw configError(`字段 ${name} 的选项值重复: ${opt.value}`);
        }
        optionValues.add(opt.value);
        if (typeof opt.label !== 'string' || opt.label.length === 0) {
          throw configError(`fields[${index}].options[${optIndex}].label 非法`);
        }
        return { value: opt.value, label: opt.label };
      });
    }
    return frozenOptions ? { name, label, type, options: frozenOptions } : { name, label, type };
  });

  const operatorNames = new Set<string>();
  const operators: OperatorConfig[] = raw.operators.map((item: unknown, index: number) => {
    if (!isPlainObject(item)) throw configError(`operators[${index}] 必须是对象`);
    const { name, label, types } = item;
    if (typeof name !== 'string' || name.length === 0) {
      throw configError(`operators[${index}].name 必须是非空字符串`);
    }
    if (operatorNames.has(name)) throw configError(`操作符名重复: ${name}`);
    operatorNames.add(name);
    if (typeof label !== 'string' || label.length === 0) {
      throw configError(`operators[${index}].label 必须是非空字符串`);
    }
    if (!Array.isArray(types) || types.length === 0) {
      throw configError(`operators[${index}].types 必须是非空数组`);
    }
    for (const t of types) {
      if (typeof t !== 'string' || !ALLOWED_TYPES.has(t)) {
        throw configError(`operators[${index}].types 包含非法类型: ${String(t)}`);
      }
    }
    return { name, label, types: types.slice() };
  });

  return deepFreeze({ fields, operators });
}

function buildSnapshot(config: FieldsConfig, version: number): ConfigSnapshot {
  const fieldMap = new Map<string, FieldConfig>();
  for (const field of config.fields) fieldMap.set(field.name, field);
  const operatorMap = new Map<string, OperatorConfig>();
  for (const operator of config.operators) operatorMap.set(operator.name, operator);
  return Object.freeze({
    version,
    fields: config.fields,
    operators: config.operators,
    fieldMap,
    operatorMap,
  });
}

const defaultReader: ConfigReader = (filePath: string) => readFileSync(filePath, 'utf-8');

const defaultWatcherFactory: ConfigWatcherFactory = (filePath, onChange) =>
  watch(filePath, { persistent: false }, () => onChange());

/**
 * 字段配置存储：
 * - load() 同步完成 读取->解析->校验->构建索引->冻结，最后一步原子替换 snapshot 引用；
 * - 加载/校验失败时抛错且保留上一份有效配置，绝不污染；
 * - 读取方在请求开始获取 snapshot 引用，并发请求不会看到半更新状态。
 */
export class FieldConfigStore {
  private snapshot: ConfigSnapshot | null = null;
  private version = 0;
  private watcher: FSWatcher | null = null;
  private watchDebounce: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: FieldConfigStoreOptions) {}

  // （重新）加载配置。失败时保留旧快照并抛错。
  load(): ConfigSnapshot {
    const raw = this.options.reader
      ? this.options.reader(this.options.filePath)
      : defaultReader(this.options.filePath);

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw configError(`配置文件 JSON 解析失败: ${String(err)}`);
    }

    // 先完整构建下一代快照（全部成功才走到赋值），任何失败都不影响当前快照
    const config = parseFieldsConfig(parsed);
    const next = buildSnapshot(config, this.version + 1);

    // 原子发布：单线程内引用赋值不可分割，读者要么看到旧快照，要么看到新快照
    this.snapshot = next;
    this.version = next.version;
    return next;
  }

  // 热更新入口：失败不抛，返回结果供调用方记录
  reload(): { ok: true; version: number } | { ok: false; error: string } {
    try {
      const snap = this.load();
      logger.info('Fields config hot-reloaded', { version: snap.version, path: this.options.filePath });
      return { ok: true, version: snap.version };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      logger.error('Fields config reload failed, keeping previous valid config', {
        path: this.options.filePath,
        error,
      });
      return { ok: false, error };
    }
  }

  // 获取当前有效快照；从未成功加载时尝试一次加载，仍失败则抛 CONFIG_ERROR
  getSnapshot(): ConfigSnapshot {
    if (!this.snapshot) {
      this.load();
    }
    if (!this.snapshot) {
      throw new AppError(ErrorCode.CONFIG_ERROR, '字段配置尚未成功加载', 500);
    }
    return this.snapshot;
  }

  getFields(): readonly FieldConfig[] {
    return this.getSnapshot().fields;
  }

  getOperators(): readonly OperatorConfig[] {
    return this.getSnapshot().operators;
  }

  // 启动文件监听（热更新），防抖 100ms
  startWatching(): void {
    if (this.watcher) return;
    const factory = this.options.watcherFactory ?? defaultWatcherFactory;
    try {
      this.watcher = factory(this.options.filePath, () => {
        if (this.watchDebounce) clearTimeout(this.watchDebounce);
        this.watchDebounce = setTimeout(() => {
          this.watchDebounce = null;
          this.reload();
        }, 100);
        this.watchDebounce.unref?.();
      });
      this.watcher.on('error', (err) => {
        logger.error('Fields config watcher error', { error: String(err) });
        this.stopWatching();
      });
      logger.info('Fields config watcher started', { path: this.options.filePath });
    } catch (err) {
      logger.error('Failed to start fields config watcher', { error: String(err) });
    }
  }

  stopWatching(): void {
    if (this.watchDebounce) {
      clearTimeout(this.watchDebounce);
      this.watchDebounce = null;
    }
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }
}

// 进程级单例
let defaultStore: FieldConfigStore | null = null;

export function getFieldConfigStore(): FieldConfigStore {
  if (!defaultStore) {
    const filePath =
      process.env.FIELDS_CONFIG_PATH || resolve(process.cwd(), 'fields-config.json');
    defaultStore = new FieldConfigStore({ filePath });
  }
  return defaultStore;
}
