import { expect, it } from 'vitest';
import { validateLogin } from '@src/web/views/login/validate';

it('同时反馈两个空字段', () => {
  expect(validateLogin('  ', '').errors).toEqual({ username: '请输入账号', password: '请输入密码' });
});
it('区分账号长度与字符问题', () => {
  expect(validateLogin('a', 'x').errors.username).toBe('账号格式不正确');
  expect(validateLogin('abc@', 'x').errors.username).toContain('账号仅支持');
});
it('共享规则只规范化账号，密码原样传入', () => {
  expect(validateLogin(' Test.A-1 ', ' x ').input).toEqual({ username: 'test.a-1', password: ' x ' });
});
