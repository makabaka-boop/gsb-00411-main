import xss from 'xss';
import { Rule, RuleGroup, FieldValue } from '../types';
import { AppError, ErrorCode } from '../errors';
import { FieldConfigSnapshot } from './field-config';
import {
  NormalizedGroup,
  NormalizedRule,
  isNormalizedGroup,
  NormalizedValue,
} from './normalize';

/**
 * 校验模块
 * ------------------------------------------------------------------
 * 职责：对规范化后的查询做语义校验，并产出一份干净、已净化的 RuleGroup。
 *
 * 校验项：
 *  - 拒绝未知字段、非法逻辑符（combinator）
 *  - 拒绝超深嵌套、超节点总数、单组超规则数
 *  - 拒绝空条件组
 *  - 按字段类型校验操作符是否适用
 *  - 按操作符校验值形状（标量/数组/长度/非空）
 *  - 拒绝非有限数值；对 select 校验枚举值域
 *  - 对字符串值做 XSS 净化
 *
 * 不可变性：不修改入参，返回全新的 RuleGroup。所有错误都携带节点路径。
 */

export interface ValidationLimits {
  maxDepth: number;
  maxRulesPerGroup: number;
  maxTotalNodes: number;
}

const NO_VALUE_OPERATORS = new Set(['is_null', 'is_not_null']);
const ARRAY_OPERATORS = new Set(['in', 'not_in']);
const NUMERIC_TYPES = new Set(['number']);

const xssOptions = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
};

function sanitizeString(value: string): string {
  return xss(value, xssOptions);
}

/** 校验单个标量是否与字段类型相容，并返回净化后的值。 */
function validateScalar(
  raw: string | number | boolean | null,
  fieldType: string,
  path: string
): string | number {
  if (raw === null || typeof raw === 'boolean') {
    throw new AppError(ErrorCode.INVALID_VALUE, `字段值类型与 ${fieldType} 不匹配`, 400, path);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw new AppError(ErrorCode.INVALID_VALUE, '数值必须是有限数', 400, path);
    }
    return raw;
  }
  // string
  const str = sanitizeString(raw);
  if (NUMERIC_TYPES.has(fieldType)) {
    // 数值型字段允许数字字符串，但必须能解析为有限数
    if (str.trim() === '' || !Number.isFinite(Number(str))) {
      throw new AppError(ErrorCode.INVALID_VALUE, `字段类型 ${fieldType} 需要有限数值`, 400, path);
    }
  }
  return str;
}

function validateRule(
  rule: NormalizedRule,
  snapshot: FieldConfigSnapshot,
  path: string
): Rule {
  // 字段名
  if (!rule.field || typeof rule.field !== 'string') {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名不能为空', 400, path);
  }
  const fieldType = snapshot.fieldTypeByName.get(rule.field);
  if (fieldType === undefined) {
    throw new AppError(ErrorCode.INVALID_FIELD, `不支持的字段: ${rule.field}`, 400, path);
  }

  // 操作符存在性
  if (!rule.operator || typeof rule.operator !== 'string') {
    throw new AppError(ErrorCode.INVALID_OPERATOR, '操作符不能为空', 400, path);
  }
  const allowedTypes = snapshot.operatorTypes.get(rule.operator);
  if (!allowedTypes) {
    throw new AppError(ErrorCode.INVALID_OPERATOR, `不支持的操作符: ${rule.operator}`, 400, path);
  }
  // 操作符是否适用于该字段类型
  if (!allowedTypes.has(fieldType)) {
    throw new AppError(
      ErrorCode.INVALID_OPERATOR,
      `操作符 ${rule.operator} 不适用于字段类型 ${fieldType}`,
      400,
      path
    );
  }

  const optionValues = snapshot.optionValuesByField.get(rule.field);

  // 无值操作符
  if (NO_VALUE_OPERATORS.has(rule.operator)) {
    return Object.freeze({ field: rule.field, operator: rule.operator, value: '' });
  }

  const value: NormalizedValue | undefined = rule.value;
  if (value === undefined || value === null) {
    throw new AppError(ErrorCode.INVALID_VALUE, '字段值不能为空', 400, path);
  }

  // 数组类操作符
  if (ARRAY_OPERATORS.has(rule.operator)) {
    if (!Array.isArray(value)) {
      throw new AppError(ErrorCode.INVALID_VALUE, `${rule.operator} 操作符需要数组值`, 400, path);
    }
    if (value.length === 0) {
      throw new AppError(ErrorCode.INVALID_VALUE, `${rule.operator} 值列表不能为空`, 400, path);
    }
    const validated = value.map((v, i) => {
      const sv = validateScalar(v, fieldType, `${path}.value[${i}]`);
      if (optionValues && !optionValues.has(String(sv))) {
        throw new AppError(ErrorCode.INVALID_VALUE, `值 ${sv} 不在允许的选项中`, 400, `${path}.value[${i}]`);
      }
      return sv;
    });
    return Object.freeze({ field: rule.field, operator: rule.operator, value: coerceArray(validated) });
  }

  // between：长度为 2 的数组
  if (rule.operator === 'between') {
    if (!Array.isArray(value) || value.length !== 2) {
      throw new AppError(ErrorCode.INVALID_VALUE, 'between 操作符需要两个值', 400, path);
    }
    const validated = value.map((v, i) => validateScalar(v, fieldType, `${path}.value[${i}]`));
    return Object.freeze({ field: rule.field, operator: rule.operator, value: coerceArray(validated) });
  }

  // 其余：标量
  if (Array.isArray(value)) {
    throw new AppError(ErrorCode.INVALID_VALUE, `操作符 ${rule.operator} 不接受数组值`, 400, path);
  }
  const scalar = validateScalar(value, fieldType, path);
  if (optionValues && !optionValues.has(String(scalar))) {
    throw new AppError(ErrorCode.INVALID_VALUE, `值 ${scalar} 不在允许的选项中`, 400, path);
  }
  return Object.freeze({ field: rule.field, operator: rule.operator, value: scalar });
}

/** 将 (string|number)[] 收敛为 string[] 或 number[]，保持 FieldValue 类型契约。 */
function coerceArray(arr: (string | number)[]): FieldValue {
  if (arr.every((v) => typeof v === 'number')) return arr as number[];
  return arr.map((v) => String(v));
}

interface Counter {
  nodes: number;
}

function validateGroup(
  group: NormalizedGroup,
  snapshot: FieldConfigSnapshot,
  limits: ValidationLimits,
  depth: number,
  path: string,
  counter: Counter
): RuleGroup {
  if (depth > limits.maxDepth) {
    throw new AppError(ErrorCode.QUERY_TOO_DEEP, `最大嵌套深度: ${limits.maxDepth}`, 400, path);
  }

  // 逻辑符
  if (group.combinator !== 'and' && group.combinator !== 'or') {
    throw new AppError(ErrorCode.INVALID_COMBINATOR, undefined, 400, path);
  }

  if (!Array.isArray(group.rules)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, 'rules 必须是数组', 400, path);
  }
  // 拒绝空条件组
  if (group.rules.length === 0) {
    throw new AppError(ErrorCode.EMPTY_QUERY, '条件组不能为空', 400, path);
  }
  if (group.rules.length > limits.maxRulesPerGroup) {
    throw new AppError(ErrorCode.TOO_MANY_RULES, `单组最多 ${limits.maxRulesPerGroup} 条规则`, 400, path);
  }

  counter.nodes += 1; // 计入本组
  if (counter.nodes > limits.maxTotalNodes) {
    throw new AppError(ErrorCode.TOO_MANY_NODES, `最多 ${limits.maxTotalNodes} 个节点`, 400, path);
  }

  const rules = group.rules.map((child, i) => {
    const childPath = `${path}.rules[${i}]`;
    if (isNormalizedGroup(child)) {
      return validateGroup(child, snapshot, limits, depth + 1, childPath, counter);
    }
    counter.nodes += 1;
    if (counter.nodes > limits.maxTotalNodes) {
      throw new AppError(ErrorCode.TOO_MANY_NODES, `最多 ${limits.maxTotalNodes} 个节点`, 400, childPath);
    }
    return validateRule(child, snapshot, childPath);
  });

  return Object.freeze({ combinator: group.combinator, rules: Object.freeze(rules) }) as RuleGroup;
}

/**
 * 校验并净化查询，返回全新的（冻结的）RuleGroup。
 */
export function validateQuery(
  group: NormalizedGroup,
  snapshot: FieldConfigSnapshot,
  limits: ValidationLimits
): RuleGroup {
  const counter: Counter = { nodes: 0 };
  return validateGroup(group, snapshot, limits, 0, 'root', counter);
}
