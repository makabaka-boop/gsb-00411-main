import { AppError, ErrorCode } from '../errors';
import { countNodes } from './ast';
import { ConfigSnapshot, FieldConfig } from './fields-store';
import {
  ConditionNode,
  FieldType,
  GroupNode,
  isArrayValueOperator,
  isNoValueOperator,
  QueryLimits,
  TypedConditionNode,
  TypedGroupNode,
  TypedValue,
  BETWEEN_OPERATOR,
} from './types';

const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const NUMERIC_STRING_PATTERN = /^-?(?:\d+\.?\d*|\.\d+)$/;

function fail(code: ErrorCode, details: string, path: string): never {
  throw new AppError(code, details, 400, path);
}

function truncate(value: unknown, max = 32): string {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// select 字段枚举值校验
function checkAllowedOptions(
  fieldConfig: FieldConfig,
  values: readonly string[],
  path: string
): void {
  if (!fieldConfig.options || fieldConfig.options.length === 0) return;
  const allowed = new Set(fieldConfig.options.map((o) => o.value));
  for (const value of values) {
    if (!allowed.has(value)) {
      fail(
        ErrorCode.INVALID_VALUE,
        `字段 ${fieldConfig.name} 不接受值: ${truncate(value)}`,
        path
      );
    }
  }
}

// 按字段类型校验并纠正标量值（数字字段接受可转换的数字字符串并转为 number）
function coerceScalar(
  value: unknown,
  fieldType: FieldType,
  path: string
): string | number {
  if (value === null || value === undefined) {
    fail(ErrorCode.INVALID_VALUE, '字段值不能为空', path);
  }

  if (fieldType === 'number') {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        fail(ErrorCode.INVALID_VALUE, '数值必须是有限数（拒绝 NaN/Infinity）', path);
      }
      return value;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!NUMERIC_STRING_PATTERN.test(trimmed) || !Number.isFinite(Number(trimmed))) {
        fail(ErrorCode.INVALID_VALUE, `数字字段需要数值，收到: ${truncate(value)}`, path);
      }
      return Number(trimmed);
    }
    fail(ErrorCode.INVALID_VALUE, '数字字段的值必须是数字', path);
  }

  if (fieldType === 'date') {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        fail(ErrorCode.INVALID_VALUE, '时间戳必须是有限数', path);
      }
      return value;
    }
    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }
    fail(ErrorCode.INVALID_VALUE, '日期字段的值必须是非空字符串或有限时间戳', path);
  }

  // text / select
  if (typeof value !== 'string') {
    fail(ErrorCode.INVALID_VALUE, `${fieldType} 字段的值必须是字符串`, path);
  }
  if (value.length === 0) {
    fail(ErrorCode.INVALID_VALUE, '字段值不能为空字符串', path);
  }
  return value;
}

function validateCondition(
  node: ConditionNode,
  snapshot: ConfigSnapshot,
  path: string
): TypedConditionNode {
  const fieldConfig = snapshot.fieldMap.get(node.field);
  if (!fieldConfig) {
    fail(ErrorCode.INVALID_FIELD, `不支持的字段: ${node.field}`, `${path}.field`);
  }
  if (!IDENTIFIER_PATTERN.test(node.field)) {
    fail(ErrorCode.INVALID_FIELD, `字段名包含非法字符: ${node.field}`, `${path}.field`);
  }

  const operatorConfig = snapshot.operatorMap.get(node.operator);
  if (!operatorConfig) {
    fail(ErrorCode.INVALID_OPERATOR, `不支持的操作符: ${node.operator}`, `${path}.operator`);
  }
  if (!operatorConfig.types.includes(fieldConfig.type)) {
    fail(
      ErrorCode.INVALID_OPERATOR,
      `操作符 ${node.operator} 不适用于字段类型 ${fieldConfig.type}（字段 ${node.field}）`,
      `${path}.operator`
    );
  }

  const fieldType = fieldConfig.type as FieldType;
  const base = Object.freeze({
    kind: 'condition' as const,
    field: node.field,
    operator: node.operator,
    fieldType,
  });

  // 无值操作符：值被规范化为 null，不产生参数
  if (isNoValueOperator(node.operator)) {
    return Object.freeze({ ...base, value: null });
  }

  let value: TypedValue;

  if (node.operator === BETWEEN_OPERATOR) {
    if (!Array.isArray(node.value) || node.value.length !== 2) {
      fail(ErrorCode.INVALID_VALUE, 'between 操作符需要恰好两个值的数组', `${path}.value`);
    }
    const min = coerceScalar(node.value[0], fieldType, `${path}.value[0]`);
    const max = coerceScalar(node.value[1], fieldType, `${path}.value[1]`);
    if (fieldType === 'number' && (min as number) > (max as number)) {
      fail(ErrorCode.INVALID_VALUE, 'between 的最小值不能大于最大值', `${path}.value`);
    }
    value = Object.freeze([min, max]);
  } else if (isArrayValueOperator(node.operator)) {
    if (!Array.isArray(node.value)) {
      fail(ErrorCode.INVALID_VALUE, 'in/not_in 操作符需要数组值', `${path}.value`);
    }
    if (node.value.length === 0) {
      fail(ErrorCode.INVALID_VALUE, 'in/not_in 值列表不能为空', `${path}.value`);
    }
    value = Object.freeze(
      node.value.map((item, i) =>
        coerceScalar(item, fieldType, `${path}.value[${i}]`)
      )
    );
    if (fieldType === 'select') {
      checkAllowedOptions(fieldConfig, value as readonly string[], `${path}.value`);
    }
  } else {
    if (Array.isArray(node.value)) {
      fail(ErrorCode.INVALID_VALUE, '该操作符不接受数组值', `${path}.value`);
    }
    value = coerceScalar(node.value, fieldType, `${path}.value`);
    if (fieldType === 'select') {
      checkAllowedOptions(fieldConfig, [value as string], `${path}.value`);
    }
  }

  return Object.freeze({ ...base, value });
}

function validateGroup(
  node: GroupNode,
  snapshot: ConfigSnapshot,
  limits: QueryLimits,
  depth: number,
  path: string
): TypedGroupNode {
  if (node.combinator !== 'and' && node.combinator !== 'or') {
    fail(
      ErrorCode.INVALID_COMBINATOR,
      `无效的组合器: ${String(node.combinator)}，必须是 and 或 or`,
      `${path}.combinator`
    );
  }

  if (depth > limits.maxDepth) {
    fail(ErrorCode.QUERY_TOO_DEEP, `嵌套深度 ${depth} 超过最大限制 ${limits.maxDepth}`, path);
  }

  if (node.children.length === 0) {
    fail(ErrorCode.EMPTY_QUERY, path === '$' ? '查询条件不能为空' : '条件组不能为空', path);
  }

  if (node.children.length > limits.maxRulesPerGroup) {
    fail(
      ErrorCode.TOO_MANY_RULES,
      `单组规则数 ${node.children.length} 超过上限 ${limits.maxRulesPerGroup}`,
      path
    );
  }

  const children = Object.freeze(
    node.children.map((child, i) => {
      const childPath = `${path}.rules[${i}]`;
      return child.kind === 'group'
        ? validateGroup(child, snapshot, limits, depth + 1, childPath)
        : validateCondition(child, snapshot, childPath);
    })
  );

  return Object.freeze({
    kind: 'group',
    combinator: node.combinator,
    children,
  });
}

/**
 * 类型与操作符校验：遍历 AST，按字段配置校验字段/操作符/值形状，
 * 同时完成数字字符串纠正，产出不可变的类型化 AST。
 * 任何违例抛 AppError（带节点路径）。
 */
export function validateAst(
  root: GroupNode,
  snapshot: ConfigSnapshot,
  limits: QueryLimits
): TypedGroupNode {
  const totalNodes = countNodes(root);
  if (totalNodes > limits.maxNodes) {
    throw new AppError(
      ErrorCode.TOO_MANY_NODES,
      `节点总数 ${totalNodes} 超过上限 ${limits.maxNodes}`,
      400,
      '$'
    );
  }
  return validateGroup(root, snapshot, limits, 0, '$');
}
