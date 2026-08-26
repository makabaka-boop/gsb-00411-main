import { readFileSync, promises as fsPromises, watch, FSWatcher } from 'fs';
import { resolve } from 'path';
import { logger } from './logger';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldConfig {
  name: string;
  label: string;
  type: string;
  options?: FieldOption[];
}

export interface OperatorConfig {
  name: string;
  label: string;
  types: string[];
}

export interface FieldsConfigData {
  fields: FieldConfig[];
  operators: OperatorConfig[];
}

// 深冻结：快照一旦发布不可变，任何并发读取都不会看到被篡改的配置
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

const EMPTY_CONFIG: FieldsConfigData = deepFreeze({ fields: [], operators: [] });

// 解析并校验配置文件结构；任何一步失败都抛错，由调用方决定保留旧快照
function parseFieldsConfig(raw: string): FieldsConfigData {
  const data = JSON.parse(raw) as FieldsConfigData;

  if (!data || typeof data !== 'object' || !Array.isArray(data.fields) || !Array.isArray(data.operators)) {
    throw new Error('配置必须包含 fields 与 operators 数组');
  }

  for (const field of data.fields) {
    if (!field || typeof field.name !== 'string' || typeof field.label !== 'string' || typeof field.type !== 'string') {
      throw new Error('字段配置缺少 name/label/type');
    }
    if (field.options !== undefined) {
      if (!Array.isArray(field.options) || field.options.some(o => !o || typeof o.value !== 'string' || typeof o.label !== 'string')) {
        throw new Error(`字段 ${field.name} 的 options 结构无效`);
      }
    }
  }

  for (const operator of data.operators) {
    if (!operator || typeof operator.name !== 'string' || typeof operator.label !== 'string'
      || !Array.isArray(operator.types) || operator.types.some(t => typeof t !== 'string')) {
      throw new Error('操作符配置缺少 name/label/types');
    }
  }

  return data;
}

/**
 * 字段配置存储：加载 + 热更新。
 * 新配置完整解析、校验、冻结后才原子替换快照引用；
 * 加载/热更新失败保留上一份有效配置，读取方永远看到完整快照。
 */
export class FieldConfigStore {
  private snapshot: FieldsConfigData = EMPTY_CONFIG;
  private loaded = false;
  private fsWatcher: FSWatcher | null = null;
  private watchTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly configPath: string) {}

  // 同步加载（启动或首次访问时调用）；失败保留旧快照并返回 false
  loadSync(): boolean {
    try {
      const raw = readFileSync(this.configPath, 'utf-8');
      return this.publish(raw, 'loaded');
    } catch (err) {
      logger.error('Failed to load fields config, keeping previous snapshot', { path: this.configPath, error: String(err) });
      return false;
    }
  }

  // 异步热更新；失败保留旧快照并返回 false
  async reload(): Promise<boolean> {
    try {
      const raw = await fsPromises.readFile(this.configPath, 'utf-8');
      return this.publish(raw, 'reloaded');
    } catch (err) {
      logger.error('Failed to reload fields config, keeping previous snapshot', { path: this.configPath, error: String(err) });
      return false;
    }
  }

  // 完整构建下一个快照后才一次性替换引用（原子发布）
  private publish(raw: string, action: string): boolean {
    const next = deepFreeze(parseFieldsConfig(raw));
    this.snapshot = next;
    this.loaded = true;
    logger.info(`Fields config ${action}`, { path: this.configPath, fieldsCount: next.fields.length, operatorsCount: next.operators.length });
    return true;
  }

  getSnapshot(): FieldsConfigData {
    if (!this.loaded) {
      this.loadSync();
    }
    return this.snapshot;
  }

  getFields(): FieldConfig[] {
    return this.getSnapshot().fields;
  }

  getOperators(): OperatorConfig[] {
    return this.getSnapshot().operators;
  }

  // 监听配置文件变化并热更新（防抖合并连续写入事件）
  watch(debounceMs = 200): void {
    if (this.fsWatcher) return;
    try {
      this.fsWatcher = watch(this.configPath, () => {
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => {
          void this.reload();
        }, debounceMs);
      });
      this.fsWatcher.unref();
      logger.info('Watching fields config for changes', { path: this.configPath });
    } catch (err) {
      logger.error('Failed to watch fields config', { path: this.configPath, error: String(err) });
    }
  }

  unwatch(): void {
    if (this.watchTimer) {
      clearTimeout(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.fsWatcher) {
      this.fsWatcher.close();
      this.fsWatcher = null;
    }
  }
}

const defaultConfigPath = process.env.FIELDS_CONFIG_PATH
  || resolve(process.cwd(), 'fields-config.json');

export const defaultFieldsConfigStore = new FieldConfigStore(defaultConfigPath);

export function loadFieldsConfig(): FieldsConfigData {
  return defaultFieldsConfigStore.getSnapshot();
}

export function getFields(): FieldConfig[] {
  return defaultFieldsConfigStore.getFields();
}

export function getOperators(): OperatorConfig[] {
  return defaultFieldsConfigStore.getOperators();
}

export function getValidFieldNames(): string[] {
  return getFields().map(f => f.name);
}

export function getValidOperatorNames(): string[] {
  return getOperators().map(o => o.name);
}

export function reloadFieldsConfig(): Promise<boolean> {
  return defaultFieldsConfigStore.reload();
}

export function watchFieldsConfig(): void {
  defaultFieldsConfigStore.watch();
}
