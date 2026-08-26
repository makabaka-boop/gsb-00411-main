// 兼容门面：字段配置的加载/热更新/查询统一由 query/fields-store 提供。
// 保留历史导出名，HTTP 层与既有调用方式不变。
import {
  FieldConfig,
  FieldConfigStore,
  OperatorConfig,
  getFieldConfigStore,
} from './query/fields-store';

export type { FieldOption, FieldConfig, OperatorConfig, FieldsConfig, ConfigSnapshot } from './query/fields-store';

function store(): FieldConfigStore {
  return getFieldConfigStore();
}

// 首次加载字段配置（已加载则返回当前快照）
export function loadFieldsConfig(): {
  fields: readonly FieldConfig[];
  operators: readonly OperatorConfig[];
} {
  const snapshot = store().getSnapshot();
  return { fields: snapshot.fields, operators: snapshot.operators };
}

// 热更新：重新读取配置文件，失败时保留上一份有效配置
export function reloadFieldsConfig(): { ok: true; version: number } | { ok: false; error: string } {
  return store().reload();
}

export function getFields(): readonly FieldConfig[] {
  return store().getFields();
}

export function getOperators(): readonly OperatorConfig[] {
  return store().getOperators();
}

export function getValidFieldNames(): string[] {
  return store().getFields().map((f) => f.name);
}

export function getValidOperatorNames(): string[] {
  return store().getOperators().map((o) => o.name);
}
