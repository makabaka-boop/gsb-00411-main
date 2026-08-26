import { RuleGroup, AstGroupNode, SqlResult, ESQuery } from '../types';
import { config } from '../config';
import { getSnapshot, FieldConfigSnapshot } from './field-config';
import { normalizeQuery } from './normalize';
import { validateQuery, ValidationLimits } from './validate';
import { buildAst } from './ast';
import { astToSql } from './sql';
import { astToEs } from './es';

/**
 * 转换链路门面（pipeline）
 * ------------------------------------------------------------------
 * 组合各独立阶段，形成单向、无环的数据流：
 *
 *   input(unknown)
 *     -> normalize   (规范化 + 危险键拦截)
 *     -> validate    (类型/操作符/值形状/上限/空组/非有限数, 结合配置快照)
 *     -> buildAst    (不可变树形 AST)
 *     -> astToSql / astToEs (纯函数输出)
 *
 * 每一步都产出全新的不可变数据，阶段之间零副作用。
 */

function currentLimits(): ValidationLimits {
  return {
    maxDepth: config.maxQueryDepth,
    maxRulesPerGroup: config.maxRulesPerGroup,
    maxTotalNodes: config.maxTotalNodes,
  };
}

/**
 * 规范化 + 校验，返回干净的 RuleGroup。
 * 关键：在链路开始处取一次配置快照，整条链路使用同一份快照，
 * 因此即使配置在处理途中被热更新，本次请求也看到一致、完整的配置。
 */
export function validateAndSanitizeQuery(
  input: unknown,
  snapshot: FieldConfigSnapshot = getSnapshot()
): RuleGroup {
  const normalized = normalizeQuery(input);
  return validateQuery(normalized, snapshot, currentLimits());
}

/** 从原始输入构建 AST（规范化 -> 校验 -> AST）。 */
export function buildAstFromInput(
  input: unknown,
  snapshot: FieldConfigSnapshot = getSnapshot()
): AstGroupNode {
  const group = validateAndSanitizeQuery(input, snapshot);
  return buildAst(group);
}

/** 完整链路：输入 -> SQL。 */
export function convertInputToSql(
  input: unknown,
  table: string = config.defaultTableName,
  snapshot: FieldConfigSnapshot = getSnapshot()
): SqlResult {
  const ast = buildAstFromInput(input, snapshot);
  return astToSql(ast, table);
}

/** 完整链路：输入 -> ES DSL。 */
export function convertInputToEs(
  input: unknown,
  snapshot: FieldConfigSnapshot = getSnapshot()
): { query: ESQuery } {
  const ast = buildAstFromInput(input, snapshot);
  return astToEs(ast);
}

export { buildAst, astToSql, astToEs, normalizeQuery, validateQuery };
