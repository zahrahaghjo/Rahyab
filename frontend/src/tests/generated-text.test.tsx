import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { GeneratedText } from '../features/chat/GeneratedText';

describe('GeneratedText', () => {
  it('reveals Persian bursts progressively and shows saved history immediately', () => {
    vi.useFakeTimers();
    try {
      const text = 'کیف شما چه رنگی بود؟';
      const { container, rerender } = render(
        <GeneratedText text={text} live />,
      );
      expect(container.textContent).toBe('کیف ');
      act(() => {
        vi.advanceTimersByTime(55);
      });
      expect(container.textContent).toBe('کیف شما ');
      act(() => {
        vi.advanceTimersByTime(220);
      });
      expect(container.textContent).toBe(text);
      rerender(<GeneratedText text="پاسخ قبلی" live={false} />);
      expect(container.textContent).toBe('پاسخ قبلی');
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders words as animated spans and preserves whitespace', () => {
    const { container, rerender } = render(
      <GeneratedText text={'سلام دنیا\nخط دوم'} />,
    );

    expect(container.textContent).toBe('سلام دنیا\nخط دوم');
    expect(container.querySelectorAll('.text-generate-word')).toHaveLength(4);

    rerender(<GeneratedText text={'سلام دنیا\nخط دوم و ادامه'} />);

    expect(container.textContent).toBe('سلام دنیا\nخط دوم و ادامه');
    expect(
      screen
        .getByText((_, element) =>
          Boolean(
            element?.classList.contains('text-generate') &&
            element.textContent === 'سلام دنیا\nخط دوم و ادامه',
          ),
        )
        .querySelectorAll('.text-generate-word'),
    ).toHaveLength(6);
  });
});
