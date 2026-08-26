import {
  AstNode,
  ConditionNode,
  GroupNode,
  NormalizedCondition,
  NormalizedGroup,
} from './types';

function buildCondition(node: NormalizedCondition): ConditionNode {
  return Object.freeze({
    kind: 'condition',
    field: node.field,
    operator: node.operator,
    value: node.value,
  });
}

function buildGroup(node: NormalizedGroup): GroupNode {
  const children = node.rules.map((child) =>
    'rules' in child ? buildGroup(child) : buildCondition(child)
  );
  return Object.freeze({
    kind: 'group',
    // 组合器合法性在类型校验阶段判定，这里先保留原值
    combinator: node.combinator as GroupNode['combinator'],
    children: Object.freeze(children),
  });
}

/**
 * 树形 AST 转换：规范化线格式树 -> 带 kind 判别标签的不可变 AST。
 * 纯函数，不修改输入。
 */
export function toAst(group: NormalizedGroup): GroupNode {
  return buildGroup(group);
}

// 统计节点总数（条件组 + 条件）
export function countNodes(node: AstNode): number {
  if (node.kind === 'condition') return 1;
  return 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0);
}

// 条件组嵌套深度：根组为 0（仅统计嵌套的条件组层级，条件节点不计）
export function groupDepth(node: AstNode): number {
  if (node.kind === 'condition') return 0;
  const nestedGroups = node.children.filter((child): child is GroupNode => child.kind === 'group');
  if (nestedGroups.length === 0) return 0;
  return 1 + Math.max(...nestedGroups.map((child) => groupDepth(child)));
}

// 深度优先遍历（前序）
export function walkAst(
  node: AstNode,
  visit: (node: AstNode, path: string) => void,
  path: string = '$'
): void {
  visit(node, path);
  if (node.kind === 'group') {
    node.children.forEach((child, i) => {
      walkAst(child, visit, `${path}.rules[${i}]`);
    });
  }
}
