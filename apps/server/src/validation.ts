import type { z } from 'zod';
import { ERROR_CODES } from '@rinova/shared';
import { AppError } from './errors.js';

interface ValidationIssue {
  path: string;
  message: string;
}

export function parseInput<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, '请求参数不合法', issues);
  }
  return result.data;
}
