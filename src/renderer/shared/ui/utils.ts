import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ['tight', 'compact', 'control', 'row', 'field', 'panel', 'inset', 'section', 'wide', 'action'],
      radius: ['control', 'panel', 'surface', 'bubble'],
      text: ['caption', 'body', 'heading'],
      shadow: ['raised', 'floating', 'bubble', 'selected'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
