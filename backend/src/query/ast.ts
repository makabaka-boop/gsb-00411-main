import { Rule, RuleGroup, AstNode, AstGroupNode, isRuleGroup } from '../types';

/**
 * AST 构建模块
 * ------------------------------------------------------------------
 * 职责：把已校验的 RuleGroup 转成带路径信息的不可变树形 AST。
 *
 * AST 是 SQL / ES 输出阶段的唯一输入源，二者共享同一棵树，从而保证：
 *  - 同一输入重复转换结果稳定（纯函数，无隐藏状态）；
 *  - 每个节点带确定的 path，便于错误定位与调试。
 *
 * 不可变性：递归构建全新节点并逐层冻结，不修改入参。
 */

function buildRule(rule: Rule, path: string): AstNode {
  return Object.freeze({
    type: 'rule' as const,
    field: rule.field,
    operator: rule.operator,
    value: rule.value,
    path,
  });
}

function buildGroup(group: RuleGroup, path: string): AstGroupNode {
  const children = group.rules.map((child, i) => {
    const childPath = `${path}.rules[${i}]`;
    return isRuleGroup(child) ? buildGroup(child, childPath) : buildRule(child, childPath);
  });
  return Object.freeze({
    type: 'group' as const,
    combinator: group.combinator,
    children: Object.freeze(children) as AstNode[],
    path,
  });
}

/** 从已校验的 RuleGroup 构建不可变 AST。根节点路径为 "root"。 */
export function buildAst(group: RuleGroup): AstGroupNode {
  return buildGroup(group, 'root');
}
