<script setup lang="ts">
import { ref, watch, computed, onMounted, onErrorCaptured } from 'vue';
import { convertToBackendFormat, isQueryValid, countRules } from './utils/converter';
import { operatorMapping } from './config';
import ResultPanel from './components/ResultPanel.vue';

// 错误码中文映射（与后端 ErrorCode 对齐）
const ERROR_CODE_MAP: Record<number, string> = {
  1000: '服务器内部错误',
  1001: '请求参数验证失败',
  1003: '字段配置加载失败',
  2001: '查询结构无效',
  2002: '无效的组合器（需为 AND/OR）',
  2003: '无效的操作符',
  2004: '无效的字段名',
  2005: '无效的字段值',
  2006: '查询嵌套层级过深',
  2007: '单组规则数量过多',
  2008: '查询条件不能为空',
  2009: '查询节点总数超限',
  3001: 'SQL 转换失败',
  3002: 'ES DSL 转换失败',
  4001: '请求频率超限，请稍后重试',
  4002: '输入包含非法字符',
};

// 查询构建器配置（从后端 API 加载 + 前端 fallback）
const queryBuilderConfig = ref<any>(null);
const configLoading = ref(true);

// 前端 fallback 配置
const FALLBACK_CONFIG = {
  levelOperators: [
    { name: '且', identifier: 'AND' },
    { name: '或', identifier: 'OR' }
  ],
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
  rules: [] as any[]
};

// 后端操作符名 → 前端 identifier 的反向映射
const reverseOperatorMap: Record<string, string> = {};
for (const [k, v] of Object.entries(operatorMapping)) {
  reverseOperatorMap[v] = k;
}

// 后端字段类型 → 可用前端操作符
const TYPE_OPERATORS: Record<string, string[]> = {
  text: ['eq', 'neq', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_null', 'is_not_null'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'is_not_null'],
  date: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'is_not_null'],
  select: ['eq', 'neq', 'in', 'is_null', 'is_not_null'],
};

const FIELD_ICONS: Record<string, string> = {
  username: '👤', email: '📧', age: '🔢', status: '🏷️',
  created_at: '📅', balance: '💰', level: '⭐', tags: '🏷️',
};

async function loadConfig() {
  try {
    const [fieldsRes, operatorsRes] = await Promise.all([
      fetch('/api/fields'),
      fetch('/api/operators'),
    ]);
    const fieldsData = await fieldsRes.json();
    const operatorsData = await operatorsRes.json();

    if (fieldsData.fields?.length) {
      const rules = fieldsData.fields.map((f: any) => {
        // 根据后端 operators 列表中该字段类型支持的操作符，映射为前端 identifier
        const backendOps = operatorsData.operators
          ?.filter((op: any) => op.types?.includes(f.type))
          .map((op: any) => reverseOperatorMap[op.name] || op.name) || [];
        return {
          name: f.label || f.name,
          identifier: f.name,
          type: f.type,
          icon: '',
          placeholder: f.type === 'select' ? `请选择${f.label}` : `请输入${f.label}`,
          ...(f.options ? { options: f.options } : {}),
          operators: backendOps.length ? backendOps : (TYPE_OPERATORS[f.type] || TYPE_OPERATORS.text),
        };
      });
      queryBuilderConfig.value = { ...FALLBACK_CONFIG, rules };
    } else {
      throw new Error('empty fields');
    }
  } catch {
    // fallback 到静态配置
    const { queryBuilderConfig: staticConfig } = await import('./config');
    queryBuilderConfig.value = staticConfig;
  } finally {
    configLoading.value = false;
  }
}

onMounted(loadConfig);

// 查询状态
const currentQuery = ref<any>({
  levelOperators: [{ identifier: 'AND', level: 0 }],
  rules: []
});
const sqlResult = ref('');
const sqlParams = ref<Array<string | number>>([]);
const esResult = ref<object | null>(null);
const loading = ref(false);
const errorInfo = ref<{ code?: number; message: string; detail?: string; path?: string } | null>(null);

onErrorCaptured((err) => {
  console.error('Query Builder Error:', err);
  return false;
});

const hasRules = computed(() => { try { return isQueryValid(currentQuery.value); } catch { return false; } });
const rulesCount = computed(() => { try { return countRules(currentQuery.value); } catch { return 0; } });

let debounceTimer: ReturnType<typeof setTimeout>;

async function convertQuery() {
  if (!hasRules.value) {
    sqlResult.value = '';
    sqlParams.value = [];
    esResult.value = null;
    errorInfo.value = null;
    return;
  }
  loading.value = true;
  errorInfo.value = null;
  try {
    const backendQuery = convertToBackendFormat(currentQuery.value);
    if (backendQuery.rules.length === 0) {
      sqlResult.value = '';
      sqlParams.value = [];
      esResult.value = null;
      loading.value = false;
      return;
    }
    const [sqlRes, esRes] = await Promise.all([
      fetch('/api/convert/sql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backendQuery)
      }),
      fetch('/api/convert/es', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backendQuery)
      })
    ]);
    const sqlData = await sqlRes.json();
    const esData = await esRes.json();
    if (sqlData.success) {
      sqlResult.value = sqlData.sql;
      sqlParams.value = Array.isArray(sqlData.params) ? sqlData.params : [];
    } else {
      const code = sqlData.error?.code;
      errorInfo.value = {
        code,
        message: ERROR_CODE_MAP[code] || sqlData.error?.message || '转换失败',
        detail: sqlData.error?.details,
        path: sqlData.error?.path,
      };
    }
    if (esData.success) esResult.value = esData.query;
  } catch {
    errorInfo.value = { message: '网络连接失败，请检查后端服务是否运行' };
  } finally {
    loading.value = false;
  }
}

watch(currentQuery, () => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(convertQuery, 500);
}, { deep: true });

function resetQuery() {
  currentQuery.value = {
    levelOperators: [{ identifier: 'AND', level: 0 }],
    rules: []
  };
  sqlResult.value = '';
  sqlParams.value = [];
  esResult.value = null;
  errorInfo.value = null;
}
</script>

<template>
  <div class="app">
    <header class="header">
      <div class="header-inner">
        <div class="brand">
          <div class="brand-logo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
            </svg>
          </div>
          <span class="brand-text">QueryBuilder</span>
        </div>
        <nav class="nav">
          <a href="/api-docs/" target="_blank" class="nav-item">文档</a>
          <button v-if="hasRules" @click="resetQuery" class="nav-item nav-danger">清空</button>
        </nav>
      </div>
    </header>

    <main class="main">
      <section class="hero">
        <h1>可视化查询构建器</h1>
        <p>构建复杂查询，实时转换 SQL / Elasticsearch DSL</p>
      </section>

      <div class="workspace">
        <div class="card card-builder">
          <div class="card-head">
            <div class="card-title"><span class="indicator green"></span>查询条件</div>
            <span v-if="rulesCount" class="count-badge">{{ rulesCount }}</span>
          </div>
          <div class="card-body">
            <div v-if="configLoading" style="text-align:center;padding:40px;color:var(--text-muted)">加载配置中...</div>
            <div v-else class="builder-container">
              <advanced-query-builder
                :config="queryBuilderConfig"
                v-model="currentQuery"
              >
                <template #addRule>添加条件</template>
                <template #addGroup>+ 添加条件组</template>
                <template #removeRules>清空所有</template>
              </advanced-query-builder>
            </div>
          </div>
        </div>

        <div class="card card-result">
          <div class="card-head">
            <div class="card-title"><span class="indicator blue"></span>转换结果</div>
            <span v-if="loading" class="status-badge"><span class="spin"></span>处理中</span>
          </div>
          <div v-if="errorInfo" class="alert-error">
            <span v-if="errorInfo.code" class="error-code">[{{ errorInfo.code }}]</span>
            {{ errorInfo.message }}
            <span v-if="errorInfo.detail" class="error-detail">{{ errorInfo.detail }}</span>
            <span v-if="errorInfo.path" class="error-detail">出错位置：{{ errorInfo.path }}</span>
          </div>
          <ResultPanel :sql="sqlResult" :params="sqlParams" :es-query="esResult" />
        </div>
      </div>
    </main>

    <footer class="footer">
      <span>Powered by</span>
      <a href="https://www.npmjs.com/package/vue3-advanced-query-builder" target="_blank">vue3-advanced-query-builder</a>
    </footer>
  </div>
</template>

<style src="vue3-advanced-query-builder/dist/styles.css"></style>
<style src="./styles/app.css"></style>
<style src="./styles/query-builder.css"></style>
