import xss from 'xss';
import { RuleGroup } from './types';
import { config } from './config';
import { logger } from './logger';
import { getSnapshot } from './query/field-config';
import { normalizeQuery } from './query/normalize';
import { validateQuery } from './query/validate';

/**
 * 兼容门面：保留 validateAndSanitizeQuery / sanitizeValue 的对外语义，
 * 内部委托给 query/normalize + query/validate。
 */

const xssOptions = {
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script'],
};

// 清理字符串值（保留原有独立导出）
export function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return xss(value, xssOptions);
  }
  if (Array.isArray(value)) {
    return value.map((v) => sanitizeValue(v));
  }
  return value;
}

// 清理并验证查询
export function validateAndSanitizeQuery(query: unknown): RuleGroup {
  const snapshot = getSnapshot();
  const normalized = normalizeQuery(query);
  const validated = validateQuery(normalized, snapshot, {
    maxDepth: config.maxQueryDepth,
    maxRulesPerGroup: config.maxRulesPerGroup,
    maxTotalNodes: config.maxTotalNodes,
  });
  logger.debug('Query validated successfully', { rulesCount: validated.rules.length });
  return validated;
}
