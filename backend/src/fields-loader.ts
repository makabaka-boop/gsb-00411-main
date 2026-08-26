import {
  getSnapshot,
  reloadFieldConfig,
  FieldConfig,
  OperatorConfig,
  FieldOption,
} from './query/field-config';

/**
 * 兼容门面：保留原有导出签名，内部委托给 query/field-config。
 * 现有调用方（index.ts、validator.ts）无需改动。
 */

export type { FieldConfig, OperatorConfig, FieldOption };

/** 加载（或返回已加载的）字段配置。等价于触发一次热加载并返回结果。 */
export function loadFieldsConfig(): { fields: readonly FieldConfig[]; operators: readonly OperatorConfig[] } {
  const snapshot = getSnapshot();
  return { fields: snapshot.fields, operators: snapshot.operators };
}

/** 触发配置热更新（重新从磁盘加载并原子发布）。 */
export function reloadFieldsConfig(): void {
  reloadFieldConfig();
}

export function getFields(): readonly FieldConfig[] {
  return getSnapshot().fields;
}

export function getOperators(): readonly OperatorConfig[] {
  return getSnapshot().operators;
}

export function getValidFieldNames(): string[] {
  return getFields().map((f) => f.name);
}

export function getValidOperatorNames(): string[] {
  return getOperators().map((o) => o.name);
}
