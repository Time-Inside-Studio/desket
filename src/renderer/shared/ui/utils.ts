import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: [
        'tight',
        'compact',
        'control',
        'row',
        'field',
        'panel',
        'inset',
        'section',
        'wide',
        'action',
        'small-control',
        'field-control',
      ],
      radius: ['control', 'panel', 'surface', 'bubble'],
      text: ['detail', 'micro', 'caption', 'body', 'reading', 'heading', 'title', 'display'],
      shadow: ['raised', 'floating', 'bubble', 'selected'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
