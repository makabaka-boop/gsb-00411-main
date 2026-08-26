import { RuleGroup, Rule } from './query-engine/types';
import { normalizeQuery } from './query-engine/normalizer';
import { createValidationContext, validateQueryOrThrow } from './query-engine/validator';
import { getFieldConfigStore } from './fields-loader';
import { config } from './config';
import { logger } from './logger';
import { mapEngineError } from './compat';

export { Rule, RuleGroup, isRuleGroup } from './query-engine/types';

export function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    const xss = require('xss');
    return xss(value, {
      whiteList: {},
      stripIgnoreTag: true,
      stripIgnoreTagBody: ['script'],
    });
  }
  if (Array.isArray(value)) {
    return value.map(v => sanitizeValue(v));
  }
  return value;
}

export function validateAndSanitizeQuery(query: unknown): RuleGroup {
  try {
    const ast = normalizeQuery(query, { allowEmptyGroup: false });

    const store = getFieldConfigStore();
    const ctx = createValidationContext(
      store.getFieldMap(),
      store.getOperatorMap(),
      {
        maxDepth: config.maxQueryDepth,
        maxNodes: config.maxRulesPerGroup * 10,
        maxRulesPerGroup: config.maxRulesPerGroup,
      }
    );

    validateQueryOrThrow(ast, ctx);

    logger.debug('Query validated successfully', {
      rulesCount: countRules(ast),
    });

    return ast;
  } catch (err) {
    throw mapEngineError(err);
  }
}

function countRules(group: RuleGroup): number {
  let count = 0;
  for (const rule of group.rules) {
    if ('combinator' in rule && 'rules' in rule) {
      count += countRules(rule as RuleGroup);
    } else {
      count++;
    }
  }
  return count;
}
