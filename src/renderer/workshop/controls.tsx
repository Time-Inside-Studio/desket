import type { ComponentProps } from 'react';

export function Button(props: ComponentProps<'button'>) {
  return <button data-slot="scene-button" {...props} />;
}

export function Input(props: ComponentProps<'input'>) {
  return <input data-slot="scene-input" {...props} />;
}

export function Select(props: ComponentProps<'select'>) {
  return <select data-slot="scene-select" {...props} />;
}

export function Textarea(props: ComponentProps<'textarea'>) {
  return <textarea data-slot="scene-textarea" {...props} />;
}
