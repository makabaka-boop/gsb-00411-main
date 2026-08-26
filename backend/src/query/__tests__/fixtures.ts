import { FieldsConfigData } from '../../fields-loader';
import { QueryLimits } from '../validate';

// 单测专用字段配置（与 fields-config.json 同格式，独立于仓库配置）
export const testConfig: FieldsConfigData = {
  fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'email', label: '邮箱', type: 'text' },
    { name: 'age', label: '年龄', type: 'number' },
    {
      name: 'status',
      label: '状态',
      type: 'select',
      options: [
        { value: 'active', label: '活跃' },
        { value: 'inactive', label: '未激活' },
        { value: 'banned', label: '已封禁' },
      ],
    },
    { name: 'created_at', label: '时间', type: 'date' },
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

export const testLimits: QueryLimits = { maxDepth: 3, maxRulesPerGroup: 5, maxNodes: 20 };
