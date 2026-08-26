import { RuleGroup, Rule, ASTNode, isRuleGroup } from './types';

export type ASTVisitor<T> = {
  visitRule?: (rule: Rule, path: string, parent: RuleGroup | null, index: number) => T;
  visitGroup?: (group: RuleGroup, path: string, parent: RuleGroup | null, index: number) => T;
};

export function traverseAST(
  root: RuleGroup,
  visitor: ASTVisitor<void>,
  parent: RuleGroup | null = null,
  path: string = '',
  index: number = -1
): void {
  if (visitor.visitGroup) {
    visitor.visitGroup(root, path, parent, index);
  }

  for (let i = 0; i < root.rules.length; i++) {
    const node = root.rules[i];
    const childPath = path ? `${path}.rules[${i}]` : `rules[${i}]`;

    if (isRuleGroup(node)) {
      traverseAST(node, visitor, root, childPath, i);
    } else if (visitor.visitRule) {
      visitor.visitRule(node, childPath, root, i);
    }
  }
}

export function mapAST<T>(
  root: RuleGroup,
  visitor: ASTVisitor<T>
): T[] {
  const results: T[] = [];

  traverseAST(root, {
    visitRule: (rule, path, parent, index) => {
      if (visitor.visitRule) {
        results.push(visitor.visitRule(rule, path, parent, index));
      }
    },
    visitGroup: (group, path, parent, index) => {
      if (visitor.visitGroup) {
        results.push(visitor.visitGroup(group, path, parent, index));
      }
    },
  });

  return results;
}

export function cloneAST<T extends ASTNode>(node: T): T {
  if (isRuleGroup(node)) {
    return {
      combinator: node.combinator,
      rules: node.rules.map(child => cloneAST(child)),
    } as T;
  }

  let clonedValue: Rule['value'];
  if (Array.isArray(node.value)) {
    clonedValue = [...node.value] as Array<string | number>;
  } else {
    clonedValue = node.value;
  }

  return {
    field: node.field,
    operator: node.operator,
    value: clonedValue,
  } as T;
}

export function flattenRules(group: RuleGroup): Rule[] {
  const rules: Rule[] = [];
  traverseAST(group, {
    visitRule: (rule) => {
      rules.push(rule);
    },
  });
  return rules;
}

export interface NodeInfo {
  node: ASTNode;
  path: string;
  depth: number;
  parent: RuleGroup | null;
  index: number;
}

export function collectNodes(
  group: RuleGroup,
  depth: number = 0,
  parent: RuleGroup | null = null,
  path: string = '',
  index: number = -1
): NodeInfo[] {
  const result: NodeInfo[] = [
    { node: group, path, depth, parent, index },
  ];

  for (let i = 0; i < group.rules.length; i++) {
    const child = group.rules[i];
    const childPath = path ? `${path}.rules[${i}]` : `rules[${i}]`;

    if (isRuleGroup(child)) {
      result.push(...collectNodes(child, depth + 1, group, childPath, i));
    } else {
      result.push({ node: child, path: childPath, depth, parent: group, index: i });
    }
  }

  return result;
}
