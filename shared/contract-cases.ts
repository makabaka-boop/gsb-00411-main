export type FieldType = 'text' | 'number' | 'date' | 'select';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldConfig {
  name: string;
  label: string;
  type: FieldType;
  options?: FieldOption[];
}

export interface OperatorConfig {
  name: string;
  label: string;
  types: FieldType[];
}

export interface FieldsConfigData {
  fields: FieldConfig[];
  operators: OperatorConfig[];
}

export interface ContractTestCase {
  name: string;
  input: unknown;
  expected: {
    valid: boolean;
    errorPath?: string;
    errorCode?: string;
    sql?: string;
    sqlParams?: Array<string | number | null>;
    esQuery?: unknown;
    totalNodes?: number;
    maxDepth?: number;
  };
}

export interface InvalidContractCase {
  name: string;
  input: unknown;
  expectedErrorCode: string;
  expectedErrorPath?: string;
}

export const fieldsConfig: FieldsConfigData = {
  fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'email', label: '邮箱', type: 'text' },
    { name: 'age', label: '年龄', type: 'number' },
    { name: 'status', label: '状态', type: 'select', options: [
      { value: 'active', label: '活跃' },
      { value: 'inactive', label: '未激活' },
      { value: 'banned', label: '已封禁' },
    ]},
    { name: 'created_at', label: '时间', type: 'date' },
    { name: 'balance', label: '余额', type: 'number' },
    { name: 'level', label: '等级', type: 'number' },
    { name: 'tags', label: '标签', type: 'text' },
  ],
  operators: [
    { name: '=', label: '等于', types: ['text', 'number', 'date', 'select'] },
    { name: '!=', label: '不等于', types: ['text', 'number', 'date', 'select'] },
    { name: '<', label: '小于', types: ['number', 'date'] },
    { name: '<=', label: '小于等于', types: ['number', 'date'] },
    { name: '>', label: '大于', types: ['number', 'date'] },
    { name: '>=', label: '大于等于', types: ['number', 'date'] },
    { name: 'contains', label: '包含', types: ['text'] },
    { name: 'not_contains', label: '不包含', types: ['text'] },
    { name: 'starts_with', label: '开头是', types: ['text'] },
    { name: 'ends_with', label: '结尾是', types: ['text'] },
    { name: 'is_null', label: '为空', types: ['text', 'number', 'date', 'select'] },
    { name: 'is_not_null', label: '不为空', types: ['text', 'number', 'date', 'select'] },
    { name: 'in', label: '在列表中', types: ['text', 'number', 'select'] },
    { name: 'not_in', label: '不在列表中', types: ['text', 'number', 'select'] },
    { name: 'between', label: '介于', types: ['number', 'date'] },
  ],
};

export const validTestCases: ContractTestCase[] = [
  {
    name: '简单等于条件',
    input: {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'test' }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" = $1',
      sqlParams: ['test'],
      esQuery: {
        bool: { must: [{ term: { username: 'test' } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'AND 组合多条件',
    input: {
      combinator: 'and',
      rules: [
        { field: 'username', operator: 'contains', value: 'test' },
        { field: 'age', operator: '>', value: 18 },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" LIKE $1 AND "age" > $2',
      sqlParams: ['%test%', 18],
      esQuery: {
        bool: {
          must: [
            { match: { username: 'test' } },
            { range: { age: { gt: 18 } } },
          ],
        },
      },
      totalNodes: 3,
      maxDepth: 0,
    },
  },
  {
    name: 'OR 组合',
    input: {
      combinator: 'or',
      rules: [
        { field: 'status', operator: '=', value: 'active' },
        { field: 'status', operator: '=', value: 'inactive' },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "status" = $1 OR "status" = $2',
      sqlParams: ['active', 'inactive'],
      esQuery: {
        bool: {
          should: [
            { term: { status: 'active' } },
            { term: { status: 'inactive' } },
          ],
          minimum_should_match: 1,
        },
      },
      totalNodes: 3,
      maxDepth: 0,
    },
  },
  {
    name: 'is_null 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_null', value: null }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "email" IS NULL',
      sqlParams: [],
      esQuery: {
        bool: {
          must: [
            { bool: { must_not: [{ exists: { field: 'email' } }] } },
          ],
        },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'is_not_null 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'is_not_null', value: null }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "email" IS NOT NULL',
      sqlParams: [],
      esQuery: {
        bool: { must: [{ exists: { field: 'email' } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'in 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: ['active', 'inactive'] }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "status" IN ($1, $2)',
      sqlParams: ['active', 'inactive'],
      esQuery: {
        bool: { must: [{ terms: { status: ['active', 'inactive'] } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'not_in 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'not_in', value: ['banned'] }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "status" NOT IN ($1)',
      sqlParams: ['banned'],
      esQuery: {
        bool: {
          must: [
            { bool: { must_not: [{ terms: { status: ['banned'] } }] } },
          ],
        },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'between 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18, 30] }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "age" BETWEEN $1 AND $2',
      sqlParams: [18, 30],
      esQuery: {
        bool: { must: [{ range: { age: { gte: 18, lte: 30 } } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'starts_with 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'starts_with', value: 'admin' }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" LIKE $1',
      sqlParams: ['admin%'],
      esQuery: {
        bool: { must: [{ wildcard: { username: { value: 'admin*' } } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'ends_with 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'email', operator: 'ends_with', value: '@test.com' }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "email" LIKE $1',
      sqlParams: ['%@test.com'],
      esQuery: {
        bool: { must: [{ wildcard: { email: { value: '*@test.com' } } }] },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'not_contains 操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'not_contains', value: 'test' }],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" NOT LIKE $1',
      sqlParams: ['%test%'],
      esQuery: {
        bool: {
          must: [{ bool: { must_not: [{ match: { username: 'test' } }] } }],
        },
      },
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: '多层嵌套混合条件',
    input: {
      combinator: 'and',
      rules: [
        { field: 'age', operator: '>', value: 18 },
        {
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            {
              combinator: 'and',
              rules: [
                { field: 'balance', operator: '>=', value: 100 },
                { field: 'level', operator: 'in', value: [1, 2, 3] },
              ],
            },
          ],
        },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "age" > $1 AND ("status" = $2 OR ("balance" >= $3 AND "level" IN ($4, $5, $6)))',
      sqlParams: [18, 'active', 100, 1, 2, 3],
      esQuery: {
        bool: {
          must: [
            { range: { age: { gt: 18 } } },
            {
              bool: {
                should: [
                  { term: { status: 'active' } },
                  {
                    bool: {
                      must: [
                        { range: { balance: { gte: 100 } } },
                        { terms: { level: [1, 2, 3] } },
                      ],
                    },
                  },
                ],
                minimum_should_match: 1,
              },
            },
          ],
        },
      },
      totalNodes: 8,
      maxDepth: 2,
    },
  },
  {
    name: '比较操作符',
    input: {
      combinator: 'and',
      rules: [
        { field: 'age', operator: '<', value: 65 },
        { field: 'age', operator: '>=', value: 18 },
        { field: 'age', operator: '<=', value: 60 },
        { field: 'balance', operator: '!=', value: 0 },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "age" < $1 AND "age" >= $2 AND "age" <= $3 AND "balance" != $4',
      sqlParams: [65, 18, 60, 0],
      totalNodes: 5,
      maxDepth: 0,
    },
  },
  {
    name: 'SQL 注入尝试被参数化',
    input: {
      combinator: 'and',
      rules: [
        {
          field: 'username',
          operator: '=',
          value: "'; DROP TABLE users; --",
        },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" = $1',
      sqlParams: ["'; DROP TABLE users; --"],
      totalNodes: 2,
      maxDepth: 0,
    },
  },
  {
    name: 'XSS 输入被参数化',
    input: {
      combinator: 'and',
      rules: [
        {
          field: 'username',
          operator: '=',
          value: '<script>alert("xss")</script>',
        },
      ],
    },
    expected: {
      valid: true,
      sql: 'SELECT * FROM "users" WHERE "username" = $1',
      sqlParams: [''],
      totalNodes: 2,
      maxDepth: 0,
    },
  },
];

export const invalidTestCases: InvalidContractCase[] = [
  {
    name: '未知字段',
    input: {
      combinator: 'and',
      rules: [{ field: 'nonexistent', operator: '=', value: 'x' }],
    },
    expectedErrorCode: 'UNKNOWN_FIELD',
    expectedErrorPath: 'rules[0].field',
  },
  {
    name: '未知操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'username', operator: 'UNKNOWN_OP', value: 'x' }],
    },
    expectedErrorCode: 'UNKNOWN_OPERATOR',
    expectedErrorPath: 'rules[0].operator',
  },
  {
    name: '非法组合器',
    input: {
      combinator: 'xor',
      rules: [{ field: 'username', operator: '=', value: 'x' }],
    },
    expectedErrorCode: 'INVALID_COMBINATOR',
    expectedErrorPath: 'combinator',
  },
  {
    name: '空条件组',
    input: {
      combinator: 'and',
      rules: [],
    },
    expectedErrorCode: 'EMPTY_CONDITION_GROUP',
    expectedErrorPath: 'rules',
  },
  {
    name: '字段类型不匹配操作符',
    input: {
      combinator: 'and',
      rules: [{ field: 'username', operator: '>', value: 5 }],
    },
    expectedErrorCode: 'OPERATOR_TYPE_MISMATCH',
    expectedErrorPath: 'rules[0].operator',
  },
  {
    name: '数字字段传入字符串值',
    input: {
      combinator: 'and',
      rules: [{ field: 'age', operator: '=', value: 'not-a-number' }],
    },
    expectedErrorCode: 'TYPE_MISMATCH',
    expectedErrorPath: 'rules[0].value',
  },
  {
    name: 'between 需要两个值',
    input: {
      combinator: 'and',
      rules: [{ field: 'age', operator: 'between', value: [18] }],
    },
    expectedErrorCode: 'INVALID_VALUE_SHAPE',
  },
  {
    name: 'in 需要非空数组',
    input: {
      combinator: 'and',
      rules: [{ field: 'status', operator: 'in', value: [] }],
    },
    expectedErrorCode: 'EMPTY_VALUE_LIST',
  },
  {
    name: '无效的 select 选项',
    input: {
      combinator: 'and',
      rules: [{ field: 'status', operator: '=', value: 'invalid-option' }],
    },
    expectedErrorCode: 'INVALID_OPTION',
  },
  {
    name: '非有限数值 - NaN',
    input: {
      combinator: 'and',
      rules: [{ field: 'age', operator: '=', value: NaN }],
    },
    expectedErrorCode: 'NON_FINITE_NUMBER',
  },
  {
    name: '非有限数值 - Infinity',
    input: {
      combinator: 'and',
      rules: [{ field: 'age', operator: '=', value: Infinity }],
    },
    expectedErrorCode: 'NON_FINITE_NUMBER',
  },
  {
    name: '危险对象键 __proto__',
    input: {
      combinator: 'and',
      rules: [
        {
          field: 'username',
          operator: '=',
          value: 'test',
          __proto__: { polluted: true },
        },
      ],
    },
    expectedErrorCode: 'DANGEROUS_KEY',
  },
  {
    name: '危险对象键 constructor',
    input: {
      combinator: 'and',
      rules: [
        {
          field: 'username',
          operator: '=',
          value: 'test',
          constructor: { polluted: true },
        },
      ],
    },
    expectedErrorCode: 'DANGEROUS_KEY',
  },
];

export function createDeepNestedQuery(depth: number): unknown {
  if (depth <= 0) {
    return {
      combinator: 'and',
      rules: [{ field: 'username', operator: '=', value: 'deep' }],
    };
  }
  return {
    combinator: 'and',
    rules: [createDeepNestedQuery(depth - 1)],
  };
}

export function createManyRulesQuery(count: number): unknown {
  const rules = [];
  for (let i = 0; i < count; i++) {
    rules.push({
      field: i % 2 === 0 ? 'username' : 'age',
      operator: '=',
      value: i % 2 === 0 ? `value${i}` : i,
    });
  }
  return {
    combinator: 'and',
    rules,
  };
}
