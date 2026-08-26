// 错误码定义
export enum ErrorCode {
  // 通用错误 1xxx
  INTERNAL_ERROR = 1000,
  VALIDATION_ERROR = 1001,
  NOT_FOUND = 1002,
  
  // 查询相关错误 2xxx
  INVALID_QUERY_STRUCTURE = 2001,
  INVALID_COMBINATOR = 2002,
  INVALID_OPERATOR = 2003,
  INVALID_FIELD = 2004,
  INVALID_VALUE = 2005,
  QUERY_TOO_DEEP = 2006,
  TOO_MANY_RULES = 2007,
  EMPTY_QUERY = 2008,
  
  // 转换错误 3xxx
  SQL_CONVERSION_ERROR = 3001,
  ES_CONVERSION_ERROR = 3002,
  
  // 安全错误 4xxx
  RATE_LIMIT_EXCEEDED = 4001,
  INVALID_INPUT = 4002,
}

// 错误消息映射
export const ErrorMessages: Record<ErrorCode, string> = {
  [ErrorCode.INTERNAL_ERROR]: '服务器内部错误',
  [ErrorCode.VALIDATION_ERROR]: '请求参数验证失败',
  [ErrorCode.NOT_FOUND]: '资源不存在',
  
  [ErrorCode.INVALID_QUERY_STRUCTURE]: '查询结构无效',
  [ErrorCode.INVALID_COMBINATOR]: '无效的组合器，必须是 and 或 or',
  [ErrorCode.INVALID_OPERATOR]: '无效的操作符',
  [ErrorCode.INVALID_FIELD]: '无效的字段名',
  [ErrorCode.INVALID_VALUE]: '无效的字段值',
  [ErrorCode.QUERY_TOO_DEEP]: '查询嵌套层级过深',
  [ErrorCode.TOO_MANY_RULES]: '单个条件组规则数量过多',
  [ErrorCode.EMPTY_QUERY]: '查询条件不能为空',
  
  [ErrorCode.SQL_CONVERSION_ERROR]: 'SQL 转换失败',
  [ErrorCode.ES_CONVERSION_ERROR]: 'Elasticsearch DSL 转换失败',
  
  [ErrorCode.RATE_LIMIT_EXCEEDED]: '请求频率超限，请稍后重试',
  [ErrorCode.INVALID_INPUT]: '输入包含非法字符',
};

// 自定义错误类
export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    public details?: string,
    public statusCode: number = 400,
    public path?: string
  ) {
    super(ErrorMessages[code]);
    this.name = 'AppError';
  }

  toJSON() {
    return {
      success: false,
      error: {
        code: this.code,
        message: this.message,
        // 保持统一错误结构；出错节点路径通过 details 暴露
        details: this.path
          ? `节点路径: ${this.path}${this.details ? `；${this.details}` : ''}`
          : this.details,
      },
    };
  }
}

// 错误处理中间件
export function errorHandler(err: any, req: any, res: any, next: any) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json(err.toJSON());
  }

  // 未知错误
  console.error('Unhandled error:', err);
  return res.status(500).json({
    success: false,
    error: {
      code: ErrorCode.INTERNAL_ERROR,
      message: ErrorMessages[ErrorCode.INTERNAL_ERROR],
    },
  });
}
