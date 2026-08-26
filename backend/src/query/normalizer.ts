import xss from 'xss';
import { AppError, ErrorCode } from '../errors';
import { NormalizedCondition, NormalizedGroup, NormalizedValue } from './types';

// 原型污染风险键
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// XSS 过滤配置（与历史行为保持一致：白名单为空，剥离标签与 script 体）
const xssOptions = {
  whiteList: {} as Record<string, never>,
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// 拒绝危险对象键（原型污染防护）
function assertSafeKeys(obj: Record<string, unknown>, path: string): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new AppError(
        ErrorCode.INVALID_INPUT,
        `检测到危险对象键: ${key}`,
        400,
        `${path}.${key}`
      );
    }
  }
}

function sanitizeString(value: string): string {
  return xss(value, xssOptions);
}

// 规范化值：字符串做 XSS 清理；标量原样保留（有限性/类型在校验阶段判定）；
// 数组递归且元素必须是标量；对象/布尔/函数等一律拒绝。
function normalizeValue(value: unknown, path: string): NormalizedValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint' || typeof value === 'boolean' || typeof value === 'function') {
    throw new AppError(ErrorCode.INVALID_VALUE, '字段值类型不合法', 400, path);
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => {
      if (item !== null && typeof item === 'object') {
        throw new AppError(ErrorCode.INVALID_VALUE, '数组值的元素必须是标量', 400, `${path}[${i}]`);
      }
      return normalizeValue(item, `${path}[${i}]`);
    });
  }
  throw new AppError(ErrorCode.INVALID_VALUE, '字段值不能是对象', 400, path);
}

function looksLikeGroup(obj: Record<string, unknown>): boolean {
  return 'combinator' in obj || 'rules' in obj;
}

function normalizeNode(
  obj: Record<string, unknown>,
  path: string
): NormalizedCondition | NormalizedGroup {
  assertSafeKeys(obj, path);

  if (looksLikeGroup(obj)) {
    if (!Array.isArray(obj.rules)) {
      throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, 'rules 必须是数组', 400, `${path}.rules`);
    }
    if (typeof obj.combinator !== 'string') {
      throw new AppError(ErrorCode.INVALID_COMBINATOR, undefined, 400, `${path}.combinator`);
    }
    const rules = obj.rules.map((child, i) => {
      const childPath = `${path}.rules[${i}]`;
      if (!isPlainObject(child)) {
        throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '规则节点必须是对象', 400, childPath);
      }
      return normalizeNode(child, childPath);
    });
    return deepFreeze({ combinator: obj.combinator, rules });
  }

  // 条件节点
  if (typeof obj.field !== 'string' || obj.field.length === 0) {
    throw new AppError(ErrorCode.INVALID_FIELD, '字段名必须是非空字符串', 400, `${path}.field`);
  }
  if (typeof obj.operator !== 'string' || obj.operator.length === 0) {
    throw new AppError(ErrorCode.INVALID_OPERATOR, '操作符必须是非空字符串', 400, `${path}.operator`);
  }
  const value = normalizeValue(obj.value, `${path}.value`);
  return deepFreeze({ field: obj.field, operator: obj.operator, value });
}

// 递归冻结，保证规范化产物不可变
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

/**
 * 输入规范化：未知 JSON -> 结构干净、键安全、字符串已消毒、深度冻结的规范化树。
 * 不修改原始输入（始终构建新对象）。
 */
export function normalizeInput(raw: unknown): NormalizedGroup {
  if (!isPlainObject(raw)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '查询必须是条件组对象', 400, '$');
  }
  const node = normalizeNode(raw, '$');
  if (!('rules' in node)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '根节点必须是条件组', 400, '$');
  }
  return node;
}
