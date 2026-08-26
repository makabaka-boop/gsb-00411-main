import { RuleGroup } from '../types';
import { config } from '../config';
import { logger } from '../logger';
import { defaultFieldsConfigStore, FieldsConfigData } from '../fields-loader';
import { normalizeQuery } from './normalize';
import { validateQuery, QueryLimits } from './validate';
import { toAST, GroupNode } from './ast';

export interface AnalyzeOptions {
  // 注入配置快照（默认取存储当前快照）；同一次分析只读取一次，保证请求内一致
  configData?: FieldsConfigData;
  limits?: QueryLimits;
}

export interface AnalyzedQuery {
  // 规范化后的规则树（新对象，不共享入参引用）
  group: RuleGroup;
  // 不可变 AST
  ast: GroupNode;
}

/**
 * 表达式转换管线：输入规范化 → 类型与操作符校验 → 树形 AST 转换。
 * 数据单向流动，每一步产出新对象，不修改输入。
 */
export function analyzeQuery(input: unknown, options: AnalyzeOptions = {}): AnalyzedQuery {
  const configData = options.configData ?? defaultFieldsConfigStore.getSnapshot();
  const limits = options.limits ?? {
    maxDepth: config.maxQueryDepth,
    maxRulesPerGroup: config.maxRulesPerGroup,
    maxNodes: config.maxQueryNodes,
  };

  const group = normalizeQuery(input);
  validateQuery(group, configData, limits);
  const ast = toAST(group, configData);

  logger.debug('Query analyzed successfully', { rulesCount: group.rules.length });
  return { group, ast };
}
