import { contractCases } from '../../../shared/contract-cases';
import { convertToSQL, convertToES } from '../converters';
import { RuleGroup } from '../types';

/**
 * 后端侧跨端契约一致性
 * ------------------------------------------------------------------
 * 使用与前端相同的共享样例，断言 backendQuery 经链路得到的
 * SQL/参数/ES 与共享样例中的期望值一致。
 */

describe('跨端共享契约（后端）', () => {
  for (const c of contractCases) {
    it(`SQL: ${c.name}`, () => {
      const { sql, params } = convertToSQL(c.backendQuery as RuleGroup, 'users');
      expect(sql).toBe(c.expectedSql);
      expect(params).toEqual(c.expectedParams);
    });

    it(`ES: ${c.name}`, () => {
      const { query } = convertToES(c.backendQuery as RuleGroup);
      expect(query).toEqual(c.expectedEs);
    });
  }
});
