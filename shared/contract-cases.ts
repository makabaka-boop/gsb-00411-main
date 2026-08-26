/**
 * 跨端共享契约样例
 * ==================================================================
 * 这是前端转换器与后端转换链路共用的唯一“事实来源”。
 *
 * 每个样例串起一条完整语义链：
 *   builderInput (前端查询构建器输出)
 *     --[前端 convertToBackendFormat]-->  backendQuery
 *     --[后端 pipeline]-->                expectedSql / expectedParams / expectedEs
 *
 * 前端测试断言：convertToBackendFormat(builderInput) 深度等于 backendQuery。
 * 后端测试断言：由 backendQuery 得到的 SQL/ES 深度等于 expected*。
 * 两端共用同一数据集，从而验证端到端语义一致性。
 *
 * 该文件不依赖任何运行时（无 Node / 无浏览器 API），可被 ts-jest 与 vitest 直接导入。
 */

// ---- 前端查询构建器输入结构（与 vue3-advanced-query-builder 输出对齐）----
export interface BuilderRule {
  identifier?: string;
  operator?: string;
  value?: string | number;
  level: number;
  isGroup?: boolean;
  children?: BuilderRule[];
}

export interface BuilderInput {
  levelOperators: Array<{ identifier: string; level: number }>;
  rules: BuilderRule[];
}

// ---- 后端查询结构 ----
export interface ContractRule {
  field: string;
  operator: string;
  value: string | number | string[] | number[];
}

export interface ContractGroup {
  combinator: 'and' | 'or';
  rules: Array<ContractRule | ContractGroup>;
}

export interface ContractCase {
  name: string;
  /** 前端查询构建器原始输出 */
  builderInput: BuilderInput;
  /** 前端转换后 / 后端链路输入 */
  backendQuery: ContractGroup;
  /** 期望的参数化 SQL（仅占位符） */
  expectedSql: string;
  /** 期望的参数（按确定顺序） */
  expectedParams: Array<string | number>;
  /** 期望的 ES DSL query 对象 */
  expectedEs: unknown;
}

export const contractCases: ContractCase[] = [
  {
    name: '简单等于条件',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'username', operator: 'eq', value: 'test', level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    },
    expectedSql: 'SELECT * FROM users WHERE username = ?',
    expectedParams: ['test'],
    expectedEs: { bool: { must: [{ term: { username: 'test' } }] } },
  },
  {
    name: 'contains 文本匹配',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'username', operator: 'contains', value: 'admin', level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'contains', value: 'admin' }],
    },
    expectedSql: 'SELECT * FROM users WHERE username LIKE ?',
    expectedParams: ['%admin%'],
    expectedEs: { bool: { must: [{ match: { username: 'admin' } }] } },
  },
  {
    name: '多层混合 AND/OR 嵌套',
    builderInput: {
      levelOperators: [
        { identifier: 'AND', level: 0 },
        { identifier: 'OR', level: 1 },
      ],
      rules: [
        { identifier: 'age', operator: 'gt', value: 18, level: 0 },
        {
          isGroup: true,
          level: 0,
          children: [
            { identifier: 'status', operator: 'eq', value: 'active', level: 1 },
            { identifier: 'status', operator: 'eq', value: 'inactive', level: 1 },
          ],
        },
      ],
    },
    backendQuery: {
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
    },
    expectedSql: 'SELECT * FROM users WHERE age > ? AND (status = ? OR status = ?)',
    expectedParams: [18, 'active', 'inactive'],
    expectedEs: {
      bool: {
        must: [
          { range: { age: { gt: 18 } } },
          {
            bool: {
              should: [
                { term: { status: 'active' } },
                { term: { status: 'inactive' } },
              ],
              minimum_should_match: 1,
            },
          },
        ],
      },
    },
  },
  {
    name: 'in 列表（数组值）',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'status', operator: 'in', value: 'active,inactive,banned', level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive', 'banned'] }],
    },
    expectedSql: 'SELECT * FROM users WHERE status IN (?, ?, ?)',
    expectedParams: ['active', 'inactive', 'banned'],
    expectedEs: { bool: { must: [{ terms: { status: ['active', 'inactive', 'banned'] } }] } },
  },
  {
    name: 'between 数值区间',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'age', operator: 'between', value: '18,30', level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: ['18', '30'] }],
    },
    expectedSql: 'SELECT * FROM users WHERE age BETWEEN ? AND ?',
    expectedParams: ['18', '30'],
    expectedEs: { bool: { must: [{ range: { age: { gte: '18', lte: '30' } } }] } },
  },
  {
    name: 'is_null 空值（无值操作符）',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'email', operator: 'is_null', value: '', level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: '' }],
    },
    expectedSql: 'SELECT * FROM users WHERE email IS NULL',
    expectedParams: [],
    expectedEs: { bool: { must: [{ bool: { must_not: [{ exists: { field: 'email' } }] } }] } },
  },
  {
    name: '注入输入被参数化中和',
    builderInput: {
      levelOperators: [{ identifier: 'AND', level: 0 }],
      rules: [{ identifier: 'username', operator: 'eq', value: "test'; DROP TABLE users; --", level: 0 }],
    },
    backendQuery: {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: "test'; DROP TABLE users; --" }],
    },
    // 值进入 params，SQL 中只有占位符，注入语句无法逃逸
    expectedSql: 'SELECT * FROM users WHERE username = ?',
    expectedParams: ["test'; DROP TABLE users; --"],
    expectedEs: { bool: { must: [{ term: { username: "test'; DROP TABLE users; --" } }] } },
  },
];
