import { buildAst } from '../query/ast';
import { RuleGroup, isAstGroup } from '../types';

describe('buildAst', () => {
  const query: RuleGroup = {
    combinator: 'and',
    rules: [
      { field: 'age', operator: '>', value: 18 },
      {
        combinator: 'or',
        rules: [
          { field: 'status', operator: '=', value: 'active' },
          { field: 'status', operator: '=', value: 'inactive' },
        ],
      },
    ],
  };

  it('应构建带路径的树形 AST', () => {
    const ast = buildAst(query);
    expect(ast.type).toBe('group');
    expect(ast.path).toBe('root');
    expect(ast.children[0].path).toBe('root.rules[0]');
    expect(ast.children[1].path).toBe('root.rules[1]');
    const group = ast.children[1];
    expect(isAstGroup(group)).toBe(true);
    if (isAstGroup(group)) {
      expect(group.children[0].path).toBe('root.rules[1].rules[0]');
    }
  });

  it('AST 节点应被冻结（不可变）', () => {
    const ast = buildAst(query);
    expect(Object.isFrozen(ast)).toBe(true);
    expect(Object.isFrozen(ast.children)).toBe(true);
    expect(Object.isFrozen(ast.children[0])).toBe(true);
  });

  it('不修改入参', () => {
    const before = JSON.stringify(query);
    buildAst(query);
    expect(JSON.stringify(query)).toBe(before);
  });

  it('同一输入重复构建结构相同', () => {
    expect(buildAst(query)).toEqual(buildAst(query));
  });
});
