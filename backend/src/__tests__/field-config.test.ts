import { buildSnapshot } from '../query/field-config';
import { AppError, ErrorCode } from '../errors';

describe('field-config buildSnapshot', () => {
  const validRaw = {
    fields: [
      { name: 'username', label: '用户名', type: 'text' },
      { name: 'age', label: '年龄', type: 'number' },
      {
        name: 'status',
        label: '状态',
        type: 'select',
        options: [
          { value: 'active', label: '活跃' },
          { value: 'inactive', label: '未激活' },
        ],
      },
    ],
    operators: [
      { name: '=', label: '等于', types: ['text', 'number', 'select'] },
      { name: '>', label: '大于', types: ['number'] },
      { name: 'in', label: '在列表中', types: ['select'] },
    ],
  };

  it('应构建索引映射', () => {
    const snap = buildSnapshot(validRaw);
    expect(snap.fieldTypeByName.get('username')).toBe('text');
    expect(snap.operatorTypes.get('>')?.has('number')).toBe(true);
    expect(snap.optionValuesByField.get('status')?.has('active')).toBe(true);
    expect(snap.fields).toHaveLength(3);
  });

  it('返回的快照应被深度冻结（不可变）', () => {
    const snap = buildSnapshot(validRaw);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.fields)).toBe(true);
    expect(Object.isFrozen(snap.fields[0])).toBe(true);
    expect(() => {
      // @ts-expect-error 故意测试运行时不可变
      snap.fields[0].name = 'hacked';
    }).toThrow();
  });

  it('缺少 fields/operators 数组应抛出配置错误', () => {
    expect(() => buildSnapshot({ fields: [], operators: {} })).toThrow(AppError);
    try {
      buildSnapshot({ fields: {}, operators: [] });
    } catch (e) {
      expect((e as AppError).code).toBe(ErrorCode.CONFIG_LOAD_ERROR);
    }
  });

  it('字段缺少 name/type 应抛错', () => {
    expect(() => buildSnapshot({ fields: [{ label: 'x' }], operators: [] })).toThrow(AppError);
    expect(() => buildSnapshot({ fields: [{ name: 'x' }], operators: [] })).toThrow(AppError);
  });

  it('操作符 types 非字符串数组应抛错', () => {
    expect(() =>
      buildSnapshot({ fields: [], operators: [{ name: '=', types: [1, 2] }] })
    ).toThrow(AppError);
  });
});
