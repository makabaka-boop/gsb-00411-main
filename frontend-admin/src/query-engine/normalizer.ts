import { RuleGroup, Rule, Combinator, isRuleGroup } from './types';

export class NormalizationError extends Error {
  constructor(
    message: string,
    public path: string,
    public code: string = 'NORMALIZATION_ERROR'
  ) {
    super(message);
    this.name = 'NormalizationError';
  }
}

const DANGEROUS_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

export function sanitizeString(value: string): string {
  return value
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/on\w+\s*=/gi, '');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function checkDangerousKeys(obj: Record<string, unknown>, path: string): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new NormalizationError(
        `检测到危险对象键: ${key}`,
        path ? `${path}.${key}` : key,
        'DANGEROUS_KEY'
      );
    }
  }
}

function deepClone<T>(value: T, path: string = ''): T {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new NormalizationError(
        `数值必须是有限数，收到: ${value}`,
        path,
        'NON_FINITE_NUMBER'
      );
    }
    return value;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      deepClone(item, path ? `${path}[${idx}]` : `[${idx}]`)
    ) as unknown as T;
  }

  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new NormalizationError(
        '检测到危险对象键: __proto__',
        path ? `${path}.__proto__` : '__proto__',
        'DANGEROUS_KEY'
      );
    }
    checkDangerousKeys(value as Record<string, unknown>, path);
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      result[key] = deepClone(
        (value as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key
      );
    }
    return result as T;
  }

  throw new NormalizationError(
    `不支持的值类型: ${typeof value}`,
    path,
    'UNSUPPORTED_TYPE'
  );
}

function normalizeCombinator(value: unknown, path: string): Combinator {
  if (typeof value !== 'string') {
    throw new NormalizationError('combinator 必须是字符串', path, 'INVALID_COMBINATOR');
  }
  const lower = value.toLowerCase().trim();
  if (lower !== 'and' && lower !== 'or') {
    throw new NormalizationError(
      `无效的组合器: ${value}，必须是 and 或 or`,
      path,
      'INVALID_COMBINATOR'
    );
  }
  return lower as Combinator;
}

function normalizeRuleValue(
  value: unknown,
  operator: string,
  path: string
): string | number | boolean | null | Array<string | number> {
  const noValueOperators = ['is_null', 'is_not_null'];

  if (noValueOperators.includes(operator)) {
    return null;
  }

  if (value === undefined || value === null) {
    throw new NormalizationError('值不能为 null 或 undefined', path, 'INVALID_VALUE');
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new NormalizationError('数值必须是有限数', path, 'NON_FINITE_NUMBER');
    }
    return value;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    if (operator === 'between' && value.length !== 2) {
      throw new NormalizationError(
        'between 操作符需要恰好 2 个值',
        path,
        'INVALID_VALUE_SHAPE'
      );
    }

    const result: Array<string | number> = [];
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      if (typeof item === 'string') {
        result.push(sanitizeString(item));
      } else if (typeof item === 'number') {
        if (!Number.isFinite(item)) {
          throw new NormalizationError(
            '数组中的数值必须是有限数',
            `${path}[${i}]`,
            'NON_FINITE_NUMBER'
          );
        }
        result.push(item);
      } else if (item === null || item === undefined) {
        throw new NormalizationError(
          '数组中不能包含 null 或 undefined',
          `${path}[${i}]`,
          'INVALID_VALUE'
        );
      } else {
        throw new NormalizationError(
          `数组元素类型无效: ${typeof item}`,
          `${path}[${i}]`,
          'INVALID_VALUE_SHAPE'
        );
      }
    }
    return result;
  }

  throw new NormalizationError(
    `不支持的值类型: ${typeof value}`,
    path,
    'INVALID_VALUE_SHAPE'
  );
}

function normalizeRule(raw: Record<string, unknown>, path: string): Rule {
  const field = raw.field;
  if (typeof field !== 'string' || !field.trim()) {
    throw new NormalizationError('field 必须是非空字符串', `${path}.field`, 'INVALID_FIELD');
  }

  const operator = raw.operator;
  if (typeof operator !== 'string' || !operator.trim()) {
    throw new NormalizationError('operator 必须是非空字符串', `${path}.operator`, 'INVALID_OPERATOR');
  }

  const value = normalizeRuleValue(raw.value, operator, `${path}.value`);

  return {
    field: field.trim(),
    operator: operator.trim(),
    value,
  };
}

function isRawRuleGroup(node: unknown): boolean {
  return !!node && typeof node === 'object' && !Array.isArray(node) &&
    ('combinator' in node || 'rules' in node);
}

function normalizeNode(raw: unknown, path: string): Rule | RuleGroup {
  if (!isPlainObject(raw)) {
    throw new NormalizationError(
      '查询节点必须是对象',
      path,
      'INVALID_QUERY_STRUCTURE'
    );
  }

  checkDangerousKeys(raw, path);

  if (isRawRuleGroup(raw)) {
    return normalizeGroup(raw, path);
  }

  return normalizeRule(raw, path);
}

function normalizeGroup(raw: Record<string, unknown>, path: string): RuleGroup {
  const combinator = normalizeCombinator(
    raw.combinator,
    path ? `${path}.combinator` : 'combinator'
  );

  if (!Array.isArray(raw.rules)) {
    throw new NormalizationError(
      'rules 必须是数组',
      path ? `${path}.rules` : 'rules',
      'INVALID_QUERY_STRUCTURE'
    );
  }

  const rules: (Rule | RuleGroup)[] = [];
  for (let i = 0; i < raw.rules.length; i++) {
    const childPath = path ? `${path}.rules[${i}]` : `rules[${i}]`;
    const child = raw.rules[i];
    if (child === null || child === undefined || typeof child !== 'object') {
      throw new NormalizationError(
        '规则节点必须是对象',
        childPath,
        'INVALID_QUERY_STRUCTURE'
      );
    }
    rules.push(normalizeNode(child, childPath));
  }

  return { combinator, rules };
}

export interface NormalizeOptions {
  allowEmptyGroup?: boolean;
}

export function normalizeQuery(
  input: unknown,
  options: NormalizeOptions = {}
): RuleGroup {
  if (input === null || input === undefined || typeof input !== 'object') {
    throw new NormalizationError(
      '查询必须是对象',
      '',
      'INVALID_QUERY_STRUCTURE'
    );
  }

  if (Array.isArray(input)) {
    throw new NormalizationError(
      '查询根节点不能是数组',
      '',
      'INVALID_QUERY_STRUCTURE'
    );
  }

  const cloned = deepClone(input as Record<string, unknown>);
  const group = normalizeGroup(cloned, '');

  if (!options.allowEmptyGroup && group.rules.length === 0) {
    throw new NormalizationError(
      '条件组不能为空',
      'rules',
      'EMPTY_CONDITION_GROUP'
    );
  }

  return group;
}

export function countNodes(group: RuleGroup): number {
  let count = 1;
  for (const node of group.rules) {
    if (isRuleGroup(node)) {
      count += countNodes(node);
    } else {
      count += 1;
    }
  }
  return count;
}

export function getMaxDepth(group: RuleGroup, currentDepth: number = 0): number {
  let max = currentDepth;
  for (const node of group.rules) {
    if (isRuleGroup(node)) {
      const childDepth = getMaxDepth(node, currentDepth + 1);
      if (childDepth > max) max = childDepth;
    }
  }
  return max;
}
