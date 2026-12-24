import { loginSchema } from '@rinova/shared';

export function validateLogin(username: string, password: string) {
  const errors: Record<string, string> = {};
  const result = loginSchema.safeParse({ username, password });
  if (result.success) {
    return { input: result.data, errors };
  }
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      if (key === 'username') {
        errors[key] = !username.trim()
          ? '请输入账号'
          : issue.code === 'invalid_format'
            ? issue.message.replace('登录名', '账号')
            : '账号格式不正确';
      } else {
        errors[key] = key === 'password' && !password ? '请输入密码' : issue.message;
      }
    }
  }
  return { input: null, errors };
}
