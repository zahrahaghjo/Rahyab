import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { GeneratedText } from '../features/chat/GeneratedText';

describe('GeneratedText', () => {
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
