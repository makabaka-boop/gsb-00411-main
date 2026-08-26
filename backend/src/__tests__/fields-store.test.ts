import { FSWatcher } from 'fs';
import { AppError, ErrorCode } from '../errors';
import {
  FieldConfigStore,
  parseFieldsConfig,
  ConfigSnapshot,
} from '../query/fields-store';
import { convertToSql } from '../query/pipeline';
import { QueryLimits } from '../query/types';

const LIMITS: QueryLimits = { maxDepth: 10, maxNodes: 200, maxRulesPerGroup: 50 };

const CONFIG_V1 = {
  fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'age', label: '年龄', type: 'number' },
    { name: 'secret_field', label: '旧字段', type: 'text' },
  ],
  operators: [
    { name: '=', label: '等于', types: ['text', 'number'] },
    { name: 'contains', label: '包含', types: ['text'] },
  ],
};

const CONFIG_V2 = {
  fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'age', label: '年龄', type: 'number' },
    { name: 'email', label: '邮箱（新增）', type: 'text' },
  ],
  operators: [
    { name: '=', label: '等于', types: ['text', 'number'] },
    { name: 'contains', label: '包含', types: ['text'] },
  ],
};

function makeStore(initial: unknown = CONFIG_V1) {
  let current = JSON.stringify(initial);
  const reader = jest.fn(() => current);
  const store = new FieldConfigStore({ filePath: 'fields-config.json', reader });
  return {
    store,
    reader,
    setContent(raw: string) {
      current = raw;
    },
    setConfig(config: unknown) {
      current = JSON.stringify(config);
    },
  };
}

describe('fields-store 字段配置加载与热更新', () => {
  describe('parseFieldsConfig 配置校验', () => {
    it.each([
      ['非对象', null],
      ['fields 缺失', { operators: [] }],
      ['fields 为空数组', { fields: [], operators: [] }],
      ['字段名非法', { fields: [{ name: 'bad-name', label: 'x', type: 'text' }], operators: [] }],
      ['字段类型非法', { fields: [{ name: 'f', label: 'x', type: 'json' }], operators: [] }],
      ['字段名重复', {
        fields: [
          { name: 'f', label: 'x', type: 'text' },
          { name: 'f', label: 'y', type: 'text' },
        ],
        operators: [],
      }],
      ['操作符 types 含非法类型', {
        fields: [{ name: 'f', label: 'x', type: 'text' }],
        operators: [{ name: '=', label: '等于', types: ['json'] }],
      }],
      ['select 选项值重复', {
        fields: [{ name: 's', label: 's', type: 'select', options: [
          { value: 'a', label: 'A' },
          { value: 'a', label: 'B' },
        ] }],
        operators: [{ name: '=', label: '等于', types: ['select'] }],
      }],
    ])('应拒绝非法配置：%s', (_name, raw) => {
      try {
        parseFieldsConfig(raw);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe(ErrorCode.CONFIG_ERROR);
        expect((err as AppError).statusCode).toBe(500);
        return;
      }
      throw new Error('预期抛出 CONFIG_ERROR');
    });

    it('合法配置应深度冻结', () => {
      const parsed = parseFieldsConfig(CONFIG_V1);
      expect(Object.isFrozen(parsed)).toBe(true);
      expect(Object.isFrozen(parsed.fields)).toBe(true);
      expect(Object.isFrozen(parsed.fields[0])).toBe(true);
    });
  });

  describe('load 原子更新与失败隔离', () => {
    it('加载失败时不得污染上一份有效配置', () => {
      const ctx = makeStore(CONFIG_V1);
      const first = ctx.store.load();
      expect(first.version).toBe(1);
      expect(first.fieldMap.has('secret_field')).toBe(true);

      // 配置文件变为非法 JSON
      ctx.setContent('{ broken json');
      expect(() => ctx.store.load()).toThrow(AppError);
      expect(ctx.reader).toHaveBeenCalled();

      // 上一份快照仍然可用且版本不变
      const afterFailure = ctx.store.getSnapshot();
      expect(afterFailure).toBe(first);
      expect(afterFailure.version).toBe(1);
      expect(afterFailure.fieldMap.has('secret_field')).toBe(true);

      // 语义级非法配置同样隔离
      ctx.setConfig({ fields: [], operators: [] });
      const reloadResult = ctx.store.reload();
      expect(reloadResult.ok).toBe(false);
      expect(ctx.store.getSnapshot().version).toBe(1);
    });

    it('重新加载成功后原子切换到新快照，旧快照引用保持不变', () => {
      const ctx = makeStore(CONFIG_V1);
      const oldSnapshot = ctx.store.load();

      ctx.setConfig(CONFIG_V2);
      const result = ctx.store.reload();
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.version).toBe(2);

      const newSnapshot = ctx.store.getSnapshot();
      expect(newSnapshot.version).toBe(2);
      expect(newSnapshot.fieldMap.has('email')).toBe(true);
      expect(newSnapshot.fieldMap.has('secret_field')).toBe(false);

      // 旧引用仍然完整（请求级一致性）
      expect(oldSnapshot.version).toBe(1);
      expect(oldSnapshot.fieldMap.has('secret_field')).toBe(true);
      expect(Object.isFrozen(newSnapshot)).toBe(true);
    });

    it('首次加载失败时 getSnapshot 应抛 CONFIG_ERROR 而非返回半份配置', () => {
      const ctx = makeStore();
      ctx.setContent('not-json');
      expect(() => ctx.store.getSnapshot()).toThrow(AppError);
    });
  });

  describe('热更新监听', () => {
    it('文件变更触发 reload；失败保留旧配置，再次成功变更后升级', () => {
      jest.useFakeTimers();
      try {
        let onChange: (() => void) | null = null;
        const watcherFactory = jest.fn(
          (_filePath: string, cb: () => void): FSWatcher => {
            onChange = cb;
            return {
              close: jest.fn(),
              on: jest.fn(),
            } as unknown as FSWatcher;
          }
        );
        let content = JSON.stringify(CONFIG_V1);
        const store = new FieldConfigStore({
          filePath: 'fields-config.json',
          reader: () => content,
          watcherFactory,
        });
        store.load();
        store.startWatching();
        expect(watcherFactory).toHaveBeenCalledTimes(1);

        // 变更为非法内容
        content = '{ broken';
        onChange!();
        jest.advanceTimersByTime(200);
        expect(store.getSnapshot().version).toBe(1);

        // 变更为合法 V2
        content = JSON.stringify(CONFIG_V2);
        onChange!();
        jest.advanceTimersByTime(200);
        expect(store.getSnapshot().version).toBe(2);
        expect(store.getSnapshot().fieldMap.has('email')).toBe(true);

        store.stopWatching();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('并发读取一致性', () => {
    it('请求持有快照期间发生重载，请求仍看到完整的旧视图，不会读到半更新状态', () => {
      const ctx = makeStore(CONFIG_V1);
      const requestA: ConfigSnapshot = ctx.store.getSnapshot();

      const queryUsingOldField = {
        combinator: 'and',
        rules: [{ field: 'secret_field', operator: '=', value: 'x' }],
      };
      const queryUsingNewField = {
        combinator: 'and',
        rules: [{ field: 'email', operator: '=', value: 'a@b.com' }],
      };

      // 请求 A 进行中（同步链路），配置热更新到 V2
      ctx.setConfig(CONFIG_V2);
      expect(ctx.store.reload().ok).toBe(true);

      // 持有旧快照的请求 A：旧字段仍可用，新字段不可见
      expect(() =>
        convertToSql(queryUsingOldField, { snapshot: requestA, limits: LIMITS, tableName: 'users' })
      ).not.toThrow();
      expect(() =>
        convertToSql(queryUsingNewField, { snapshot: requestA, limits: LIMITS, tableName: 'users' })
      ).toThrow(AppError);

      // 新请求获取新快照：新字段可用，旧字段已移除
      const requestB = ctx.store.getSnapshot();
      expect(() =>
        convertToSql(queryUsingNewField, { snapshot: requestB, limits: LIMITS, tableName: 'users' })
      ).not.toThrow();
      expect(() =>
        convertToSql(queryUsingOldField, { snapshot: requestB, limits: LIMITS, tableName: 'users' })
      ).toThrow(AppError);
    });

    it('快照字段不可被请求方修改', () => {
      const ctx = makeStore(CONFIG_V1);
      const snapshot = ctx.store.load();
      expect(() => {
        (snapshot.fields as unknown[]).push({});
      }).toThrow();
      expect(() => {
        (snapshot as { version: number }).version = 99;
      }).toThrow();
    });
  });
});
