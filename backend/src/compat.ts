import { AppError, ErrorCode } from './errors';
import {
  NormalizationError,
  ValidationError,
  SQLConversionError,
  ESConversionError,
  ConfigLoadError,
} from './query-engine';

export function mapEngineError(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }

  if (err instanceof NormalizationError) {
    return mapNormalizationError(err);
  }

  if (err instanceof ValidationError) {
    return mapValidationError(err);
  }

  if (err instanceof SQLConversionError) {
    return new AppError(
      ErrorCode.SQL_CONVERSION_ERROR,
      err.message,
      500
    );
  }

  if (err instanceof ESConversionError) {
    return new AppError(
      ErrorCode.ES_CONVERSION_ERROR,
      err.message,
      500
    );
  }

  if (err instanceof ConfigLoadError) {
    return new AppError(
      ErrorCode.INTERNAL_ERROR,
      err.message,
      500
    );
  }

  if (err instanceof Error) {
    return new AppError(
      ErrorCode.INTERNAL_ERROR,
      err.message,
      500
    );
  }

  return new AppError(
    ErrorCode.INTERNAL_ERROR,
    String(err),
    500
  );
}

function mapNormalizationError(err: NormalizationError): AppError {
  const code = err.code;
  let errorCode: ErrorCode;
  let statusCode = 400;

  switch (code) {
    case 'INVALID_QUERY_STRUCTURE':
      errorCode = ErrorCode.INVALID_QUERY_STRUCTURE;
      break;
    case 'INVALID_COMBINATOR':
      errorCode = ErrorCode.INVALID_COMBINATOR;
      break;
    case 'INVALID_FIELD':
      errorCode = ErrorCode.INVALID_FIELD;
      break;
    case 'INVALID_OPERATOR':
      errorCode = ErrorCode.INVALID_OPERATOR;
      break;
    case 'INVALID_VALUE':
    case 'INVALID_VALUE_SHAPE':
    case 'EMPTY_VALUE_LIST':
    case 'NON_FINITE_NUMBER':
    case 'UNSUPPORTED_TYPE':
    case 'INVALID_VALUE_RANGE':
      errorCode = ErrorCode.INVALID_VALUE;
      break;
    case 'EMPTY_CONDITION_GROUP':
      errorCode = ErrorCode.EMPTY_QUERY;
      break;
    case 'DANGEROUS_KEY':
      errorCode = ErrorCode.INVALID_INPUT;
      statusCode = 400;
      break;
    default:
      errorCode = ErrorCode.VALIDATION_ERROR;
  }

  const details = err.path ? `[${err.path}] ${err.message}` : err.message;
  return new AppError(errorCode, details, statusCode);
}

function mapValidationError(err: ValidationError): AppError {
  const code = err.code;
  let errorCode: ErrorCode;

  switch (code) {
    case 'UNKNOWN_FIELD':
    case 'INVALID_FIELD':
      errorCode = ErrorCode.INVALID_FIELD;
      break;
    case 'UNKNOWN_OPERATOR':
    case 'INVALID_OPERATOR':
      errorCode = ErrorCode.INVALID_OPERATOR;
      break;
    case 'OPERATOR_TYPE_MISMATCH':
      errorCode = ErrorCode.INVALID_OPERATOR;
      break;
    case 'INVALID_COMBINATOR':
      errorCode = ErrorCode.INVALID_COMBINATOR;
      break;
    case 'QUERY_TOO_DEEP':
      errorCode = ErrorCode.QUERY_TOO_DEEP;
      break;
    case 'TOO_MANY_RULES':
      errorCode = ErrorCode.TOO_MANY_RULES;
      break;
    case 'TOO_MANY_NODES':
      errorCode = ErrorCode.TOO_MANY_RULES;
      break;
    case 'EMPTY_CONDITION_GROUP':
      errorCode = ErrorCode.EMPTY_QUERY;
      break;
    case 'INVALID_VALUE':
    case 'INVALID_VALUE_SHAPE':
    case 'TYPE_MISMATCH':
    case 'NON_FINITE_NUMBER':
    case 'EMPTY_VALUE_LIST':
    case 'INVALID_OPTION':
    case 'INVALID_VALUE_RANGE':
      errorCode = ErrorCode.INVALID_VALUE;
      break;
    case 'INVALID_QUERY_STRUCTURE':
      errorCode = ErrorCode.INVALID_QUERY_STRUCTURE;
      break;
    default:
      errorCode = ErrorCode.VALIDATION_ERROR;
  }

  const details = err.path ? `[${err.path}] ${err.message}` : err.message;
  return new AppError(errorCode, details, err.statusCode);
}
