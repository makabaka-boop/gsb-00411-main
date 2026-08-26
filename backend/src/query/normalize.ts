import { AppError, ErrorCode } from '../errors';

/**
 * 输入规范化模块
 * ------------------------------------------------------------------
 * 职责：把来自 HTTP 的未知输入转成一份干净、可预测的普通对象树。
 *
 * 不可变性：不修改传入对象，始终返回全新的普通对象（无原型链继承），
 * 从源头杜绝原型污染，并为后续阶段提供确定的结构。
 */

// 危险对象键：防止原型污染
const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export type NormalizedValue = string | number | boolean | null | Array<string | number | boolean | null>;

export interface NormalizedRule {
  field: unknown;
  operator: unknown;
  value: NormalizedValue | undefined;
}

export interface NormalizedGroup {
  combinator: unknown;
  rules: Array<NormalizedRule | NormalizedGroup>;
}

export function isNormalizedGroup(
  node: NormalizedRule | NormalizedGroup
): node is NormalizedGroup {
  return typeof node === 'object' && node !== null && 'combinator' in node && 'rules' in node;
}

/** 在任意深度上检测危险键，一旦发现立即抛错并给出路径。 */
function assertNoDangerousKeys(obj: object, path: string): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new AppError(ErrorCode.DANGEROUS_KEY, `包含危险键: ${key}`, 400, path);
    }
  }
}

function normalizeScalar(value: unknown): NormalizedValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') {
    return value as NormalizedValue;
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const it = typeof item;
      if (item === null || it === 'string' || it === 'number' || it === 'boolean') {
        return item as string | number | boolean | null;
      }
      // 数组元素不允许是对象/嵌套数组
      throw new AppError(ErrorCode.INVALID_VALUE, '数组值只能包含标量元素');
    });
  }
  // 其它类型（对象等）不是合法值
  throw new AppError(ErrorCode.INVALID_VALUE, '字段值类型非法');
}

function normalizeNode(
  node: unknown,
  path: string,
  depth: number
): NormalizedRule | NormalizedGroup {
  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '节点必须是对象', 400, path);
  }
  assertNoDangerousKeys(node, path);
  const obj = node as Record<string, unknown>;

  // 判定为规则组：拥有 combinator 或 rules 字段
  if ('combinator' in obj || 'rules' in obj) {
    const rawRules = obj.rules;
    if (!Array.isArray(rawRules)) {
      throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, 'rules 必须是数组', 400, path);
    }
    const rules = rawRules.map((child, i) =>
      normalizeNode(child, `${path}.rules[${i}]`, depth + 1)
    );
    // 使用 null 原型对象，隔离原型链
    const group: NormalizedGroup = Object.assign(Object.create(null), {
      combinator: typeof obj.combinator === 'string' ? obj.combinator.toLowerCase() : obj.combinator,
      rules,
    });
    return group;
  }

  // 否则视为规则
  const rule: NormalizedRule = Object.assign(Object.create(null), {
    field: obj.field,
    operator: obj.operator,
    value: normalizeScalar(obj.value),
  });
  return rule;
}

/**
 * 规范化查询输入。
 * @returns 全新的规范化对象树（不共享任何引用）。
 */
export function normalizeQuery(input: unknown): NormalizedGroup {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '查询必须是对象', 400, 'root');
  }
  const normalized = normalizeNode(input, 'root', 0);
  if (!isNormalizedGroup(normalized)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '查询根节点必须是条件组', 400, 'root');
  }
  return normalized;
}
