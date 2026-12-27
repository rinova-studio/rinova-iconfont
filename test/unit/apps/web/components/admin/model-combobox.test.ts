import { reactive } from 'vue';
import { expect, it, vi } from 'vitest';
import { modelCombobox } from '@src/web/components/admin/model-combobox';

const options = [{ id: 'ds-v4', name: 'DeepSeek' }, { id: 'qwen', name: '千问' }];
function setup(readonly = false) {
  const form = reactive({ model: '' });
  const combo = modelCombobox(form, () => readonly);
  const key = (key: string, isComposing = false) => {
    const preventDefault = vi.fn();
    combo.keydown({ key, isComposing, preventDefault });
    return preventDefault.mock.calls.length;
  };
  combo.replace(options);
  return { form, combo, key };
}

it('获取后展开，按名称或 ID 过滤，点击仅填 ID', () => {
  const { form, combo } = setup();
  expect(combo.expanded.value).toBe(true);
  expect(combo.matches.value).toEqual(options);
  form.model = ' DS-V ';
  combo.show();
  expect(combo.matches.value).toEqual(options.slice(0, 1));
  form.model = '千问';
  combo.show();
  expect(combo.matches.value).toEqual(options.slice(1));
  combo.choose(0);
  expect(form.model).toBe('qwen');
  expect(combo.expanded.value).toBe(false);
});

it('方向键循环导航，回车确认，过滤后重置高亮', () => {
  const { form, combo, key } = setup();
  combo.close();
  expect(key('ArrowUp')).toBe(1);
  expect(combo.active.value).toBe(1);
  key('ArrowDown');
  expect(combo.active.value).toBe(0);
  form.model = 'deepSEEK';
  combo.show();
  expect(combo.active.value).toBe(-1);
  key('ArrowDown');
  expect(key('Enter')).toBe(1);
  expect(form.model).toBe('ds-v4');
  expect(combo.expanded.value).toBe(false);
});

it.each(['ds', 'private-model'])('未主动选中时回车保留手填 ID %s', (id) => {
  const { form, combo, key } = setup();
  form.model = id;
  combo.show();
  expect(key('Enter')).toBe(0);
  expect(form.model).toBe(id);
});

it('Esc 先收起候选，Tab 保留焦点移动，不接受高亮项', () => {
  const { form, combo, key } = setup();
  key('ArrowDown');
  expect(key('Escape')).toBe(1);
  expect(key('Escape')).toBe(0);
  key('ArrowUp');
  expect(key('Tab')).toBe(0);
  expect(combo.expanded.value).toBe(false);
  expect(form.model).toBe('');
});

it('输入法组词中不接管方向键和回车', () => {
  const { combo, key } = setup();
  expect(key('ArrowDown', true)).toBe(0);
  key('ArrowDown');
  expect(key('Enter', true)).toBe(0);
  expect(combo.expanded.value).toBe(true);
});

it('空列表或重新获取时清除旧候选，不改手填值', () => {
  const { form, combo, key } = setup();
  form.model = 'local';
  combo.replace([]);
  combo.show();
  expect(combo.expanded.value).toBe(false);
  expect(combo.matches.value).toEqual([]);
  expect(key('ArrowDown')).toBe(0);
  expect(form.model).toBe('local');
});

it('编辑只读时不展开也不接受选择', () => {
  const { form, combo, key } = setup(true);
  form.model = 'ds';
  combo.show();
  expect(key('ArrowDown')).toBe(0);
  combo.choose(0);
  expect(combo.expanded.value).toBe(false);
  expect(form.model).toBe('ds');
});
