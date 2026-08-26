// Vue3 Advanced Query Builder 配置
export const queryBuilderConfig = {
  // 条件组操作符（AND/OR）
  levelOperators: [
    { name: '且', identifier: 'AND' },
    { name: '或', identifier: 'OR' }
  ],
  
  // 规则操作符
  ruleOperators: [
    { name: '等于', identifier: 'eq', hasInput: true },
    { name: '不等于', identifier: 'neq', hasInput: true },
    { name: '包含', identifier: 'contains', hasInput: true },
    { name: '不包含', identifier: 'not_contains', hasInput: true },
    { name: '开头是', identifier: 'starts_with', hasInput: true },
    { name: '结尾是', identifier: 'ends_with', hasInput: true },
    { name: '大于', identifier: 'gt', hasInput: true },
    { name: '大于等于', identifier: 'gte', hasInput: true },
    { name: '小于', identifier: 'lt', hasInput: true },
    { name: '小于等于', identifier: 'lte', hasInput: true },
    { name: '为空', identifier: 'is_null', hasInput: false },
    { name: '不为空', identifier: 'is_not_null', hasInput: false },
    { name: '在列表中', identifier: 'in', hasInput: true },
    { name: '介于', identifier: 'between', hasInput: true }
  ],
  
  // 可查询字段
  rules: [
    { 
      name: '用户名', 
      identifier: 'username', 
      type: 'text',
      icon: '',
      placeholder: '请输入用户名',
      operators: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_null', 'is_not_null']
    },
    { 
      name: '邮箱', 
      identifier: 'email', 
      type: 'text',
      icon: '',
      placeholder: '请输入邮箱',
      operators: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_null', 'is_not_null']
    },
    { 
      name: '年龄', 
      identifier: 'age', 
      type: 'number',
      icon: '',
      placeholder: '请输入年龄',
      operators: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'is_not_null']
    },
    { 
      name: '状态', 
      identifier: 'status', 
      type: 'select',
      icon: '',
      placeholder: '请选择状态',
      options: [
        { value: 'active', label: '活跃' },
        { value: 'inactive', label: '未激活' },
        { value: 'banned', label: '已封禁' }
      ],
      operators: ['eq', 'neq', 'in', 'is_null', 'is_not_null']
    },
    { 
      name: '时间', 
      identifier: 'created_at', 
      type: 'date',
      icon: '',
      placeholder: '请选择日期',
      operators: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'is_not_null']
    },
    { 
      name: '余额', 
      identifier: 'balance', 
      type: 'number',
      icon: '',
      placeholder: '请输入余额',
      operators: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'is_not_null']
    },
    { 
      name: '等级', 
      identifier: 'level', 
      type: 'number',
      icon: '',
      placeholder: '请输入等级',
      operators: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'is_null', 'is_not_null']
    },
    { 
      name: '标签', 
      identifier: 'tags', 
      type: 'text',
      icon: '',
      placeholder: '请输入标签',
      operators: ['eq', 'neq', 'contains', 'not_contains', 'in', 'is_null', 'is_not_null']
    }
  ]
};

// 操作符映射：组件标识符 -> 后端标识符
export const operatorMapping: Record<string, string> = {
  'eq': '=',
  'neq': '!=',
  'contains': 'contains',
  'not_contains': 'not_contains',
  'starts_with': 'starts_with',
  'ends_with': 'ends_with',
  'gt': '>',
  'gte': '>=',
  'lt': '<',
  'lte': '<=',
  'is_null': 'is_null',
  'is_not_null': 'is_not_null',
  'in': 'in',
  'between': 'between'
};
