import { analyzeQuery } from '../pipeline';
import { convertToES } from '../es';
import { testConfig, testLimits } from './fixtures';

function toES(input: unknown) {
  const { ast } = analyzeQuery(input, { configData: testConfig, limits: testLimits });
  return convertToES(ast);
}

describe('convertToES：操作符映射', () => {
  it('等值转 term，不等转 must_not term', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'active' }] }).query)
      .toEqual({ bool: { must: [{ term: { status: 'active' } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'status', operator: '!=', value: 'banned' }] }).query)
      .toEqual({ bool: { must: [{ bool: { must_not: [{ term: { status: 'banned' } }] } }] } });
  });

  it('contains/not_contains 转 match / must_not match', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'username', operator: 'contains', value: 'test' }] }).query)
      .toEqual({ bool: { must: [{ match: { username: 'test' } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'username', operator: 'not_contains', value: 'spam' }] }).query)
      .toEqual({ bool: { must: [{ bool: { must_not: [{ match: { username: 'spam' } }] } }] } });
  });

  it('starts_with/ends_with 转 wildcard', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'username', operator: 'starts_with', value: 'adm' }] }).query)
      .toEqual({ bool: { must: [{ wildcard: { username: { value: 'adm*' } } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'username', operator: 'ends_with', value: '.com' }] }).query)
      .toEqual({ bool: { must: [{ wildcard: { username: { value: '*.com' } } }] } });
  });

  it('比较操作符转 range', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'age', operator: '>', value: 18 }] }).query)
      .toEqual({ bool: { must: [{ range: { age: { gt: 18 } } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'age', operator: '<=', value: 30 }] }).query)
      .toEqual({ bool: { must: [{ range: { age: { lte: 30 } } }] } });
  });

  it('in/not_in 转 terms / must_not terms', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }] }).query)
      .toEqual({ bool: { must: [{ terms: { status: ['active', 'inactive'] } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'status', operator: 'not_in', value: ['banned'] }] }).query)
      .toEqual({ bool: { must: [{ bool: { must_not: [{ terms: { status: ['banned'] } }] } }] } });
  });

  it('between 转 range gte/lte，数值字符串归一化为 number', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'age', operator: 'between', value: ['18', '30'] }] }).query)
      .toEqual({ bool: { must: [{ range: { age: { gte: 18, lte: 30 } } }] } });
  });

  it('is_null/is_not_null 转 must_not exists / exists', () => {
    expect(toES({ combinator: 'and', rules: [{ field: 'email', operator: 'is_null', value: '' }] }).query)
      .toEqual({ bool: { must: [{ bool: { must_not: [{ exists: { field: 'email' } }] } }] } });
    expect(toES({ combinator: 'and', rules: [{ field: 'email', operator: 'is_not_null', value: '' }] }).query)
      .toEqual({ bool: { must: [{ exists: { field: 'email' } }] } });
  });
});

describe('convertToES：组合与稳定性', () => {
  it('OR 组合转 should 且 minimum_should_match 为 1', () => {
    const result = toES({
      combinator: 'or',
      rules: [{ field: 'status', operator: '=', value: 'active' }, { field: 'status', operator: '=', value: 'inactive' }],
    });
    expect(result.query).toEqual({
      bool: {
        should: [{ term: { status: 'active' } }, { term: { status: 'inactive' } }],
        minimum_should_match: 1,
      },
    });
  });

  it('多层嵌套保持层级结构', () => {
    const result = toES({
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        { combinator: 'or', rules: [{ field: 'status', operator: '=', value: 'active' }, { field: 'username', operator: 'starts_with', value: 'adm' }] },
      ],
    });
    expect(result.query).toEqual({
      bool: {
        must: [
          { range: { age: { gt: 18 } } },
          {
            bool: {
              should: [{ term: { status: 'active' } }, { wildcard: { username: { value: 'adm*' } } }],
              minimum_should_match: 1,
            },
          },
        ],
      },
    });
  });

  it('同一棵树重复转换结果稳定', () => {
    const input = { combinator: 'and', rules: [{ field: 'username', operator: 'contains', value: 'x' }] };
    const first = toES(input);
    const second = toES(input);
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
