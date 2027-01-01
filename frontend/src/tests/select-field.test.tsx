import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SelectField } from '../components/common/SelectField';

const originalInnerHeight = window.innerHeight;

afterEach(() => {
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: originalInnerHeight,
  });
  vi.restoreAllMocks();
});

function mockButtonRect(top: number, height = 44) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: top,
    top,
    left: 0,
    right: 320,
    bottom: top + height,
    width: 320,
    height,
    toJSON: () => ({}),
  } as DOMRect);
}

function renderSelect() {
  render(
    <SelectField
      value=""
      ariaLabel="انتخاب گزارش"
      onChange={() => undefined}
      options={[
        { value: '', label: 'یک گزارش را انتخاب کنید' },
        {
          value: 'report-1',
          label:
            'F-123456 — کوله‌پشتی مشکی با زیپ نقره‌ای و بند چرمی (امتیاز ۸۰)',
        },
      ]}
    />,
  );
}

describe('SelectField dropdown positioning', () => {
  it('opens downward when there is enough room below the trigger', () => {
    mockButtonRect(100);
    renderSelect();

    fireEvent.click(
      screen.getByRole('button', { name: 'یک گزارش را انتخاب کنید' }),
    );
    const listbox = screen.getByRole('listbox', { name: 'انتخاب گزارش' });
    const panel = listbox.parentElement;
    expect(panel?.className).toContain('top-full');
    expect(panel?.className).not.toContain('bottom-full');
  });

  it('flips upward and caps its height when space below is limited', () => {
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 400,
    });
    mockButtonRect(180);
    renderSelect();

    fireEvent.click(
      screen.getByRole('button', { name: 'یک گزارش را انتخاب کنید' }),
    );
    const listbox = screen.getByRole('listbox', { name: 'انتخاب گزارش' });
    const panel = listbox.parentElement;
    expect(panel?.className).toContain('bottom-full');
    expect(panel?.className).toContain('flex-col');
    expect(panel?.style.maxHeight).toBe('156px');

    const optionLabel = within(listbox).getByText(/F-123456/);
    expect(optionLabel.className).toContain('[overflow-wrap:anywhere]');
    expect(optionLabel.className).toContain('min-w-0');
  });
});
