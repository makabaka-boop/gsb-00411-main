import { normalizeInput } from '../query/normalizer';
import { countNodes, groupDepth, toAst, walkAst } from '../query/ast';

describe('ast 树形转换', () => {
  it('应为节点打上 kind 判别标签并冻结', () => {
    const normalized = normalizeInput({
      combinator: 'and',
      rules: [
        { field: 'username', operator: '=', value: 'x' },
        { combinator: 'or', rules: [{ field: 'age', operator: '>', value: 1 }] },
      ],
    });
    const ast = toAst(normalized);

    expect(ast.kind).toBe('group');
    expect(ast.combinator).toBe('and');
    expect(ast.children).toHaveLength(2);
    expect(ast.children[0].kind).toBe('condition');
    expect(ast.children[1].kind).toBe('group');
    expect((ast.children[1] as unknown as { children: unknown[] }).children).toHaveLength(1);
    expect(Object.isFrozen(ast)).toBe(true);
    expect(Object.isFrozen(ast.children)).toBe(true);
  });

  it('countNodes 应统计条件组与条件节点总数', () => {
    const flat = toAst(
      normalizeInput({
        combinator: 'and',
        rules: [
          { field: 'a', operator: '=', value: 1 },
          { field: 'b', operator: '=', value: 2 },
        ],
      })
    );
    expect(countNodes(flat)).toBe(3);

    const nested = toAst(
      normalizeInput({
        combinator: 'and',
        rules: [
          { field: 'a', operator: '=', value: 1 },
          {
            combinator: 'or',
            rules: [
              { field: 'b', operator: '=', value: 2 },
              { combinator: 'and', rules: [{ field: 'c', operator: '=', value: 3 }] },
            ],
          },
        ],
      })
    );
    // 3 个组 + 3 个条件
    expect(countNodes(nested)).toBe(6);
  });

  it('groupDepth 应按根组为 0 计算嵌套深度', () => {
    const flat = toAst(normalizeInput({ combinator: 'and', rules: [{ field: 'a', operator: '=', value: 1 }] }));
    expect(groupDepth(flat)).toBe(0);

    let raw: Record<string, unknown> = { combinator: 'and', rules: [{ field: 'a', operator: '=', value: 1 }] };
    for (let i = 0; i < 3; i++) {
      raw = { combinator: 'and', rules: [raw] };
    }
    const deep = toAst(normalizeInput(raw));
    expect(groupDepth(deep)).toBe(3);
  });

  it('walkAst 应按深度优先前序遍历并给出节点路径', () => {
    const ast = toAst(
      normalizeInput({
        combinator: 'and',
        rules: [
          { field: 'a', operator: '=', value: 1 },
          { combinator: 'or', rules: [{ field: 'b', operator: '=', value: 2 }] },
        ],
      })
    );
    const paths: string[] = [];
    walkAst(ast, (_node, path) => paths.push(path));
    expect(paths).toEqual(['$', '$.rules[0]', '$.rules[1]', '$.rules[1].rules[0]']);
  });
});
