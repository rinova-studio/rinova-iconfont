import { describe, expect, it } from 'vitest';
import { toFriendlyErrorMessage } from '@src/web/utils/error-messages';

describe('toFriendlyErrorMessage', () => {
  it('keeps natural Chinese messages unchanged', () => {
    expect(toFriendlyErrorMessage('ICON_SLUG_CONFLICT', '该英文标识已被使用')).toBe(
      '该英文标识已被使用',
    );
  });

  it('maps raw backend error codes to friendly Chinese text', () => {
    expect(
      toFriendlyErrorMessage('ALL_SELECTED_SOURCES_DISABLED', 'ALL_SELECTED_SOURCES_DISABLED'),
    ).toBe('所选外部图标库已不可用，请重新选择来源后再检索');
  });

  it('falls back when neither message nor known code is available', () => {
    expect(toFriendlyErrorMessage('UNKNOWN_ERROR_CODE', '', '默认提示')).toBe('默认提示');
  });
});
