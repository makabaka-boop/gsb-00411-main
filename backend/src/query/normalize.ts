import xss from 'xss';
import { Rule, RuleGroup, isRuleGroup } from '../types';
import { AppError, ErrorCode } from '../errors';

// XSS 过滤配置
const xssOptions = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
};

// 清理字符串值
export function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return xss(value, xssOptions);
  }
  if (Array.isArray(value)) {
    return value.map(v => sanitizeValue(v));
  }
  return value;
}

/**
 * 输入规范化：深拷贝并清洗输入查询，返回全新对象。
 * 绝不修改入参（不可变数据流），结构合法性由 validateQuery 负责判定。
 */
export function normalizeQuery(input: unknown): RuleGroup {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(ErrorCode.INVALID_QUERY_STRUCTURE, '查询必须是对象');
  }
  return normalizeGroup(input as RuleGroup);
}

function normalizeGroup(group: RuleGroup): RuleGroup {
  const { combinator, rules } = group;
  return {
    combinator,
    rules: Array.isArray(rules) ? rules.map(normalizeNode) : rules,
  };
}

function normalizeNode(node: Rule | RuleGroup): Rule | RuleGroup {
  if (node && typeof node === 'object' && !Array.isArray(node) && isRuleGroup(node)) {
    return normalizeGroup(node);
  }
  // 规则节点：拷贝并清洗值；畸形节点原样拷贝，交由校验器报错
  const rule = { ...(node as Rule) };
  rule.value = sanitizeValue(rule.value) as Rule['value'];
  return rule;
}
