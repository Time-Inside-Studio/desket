import { LayoutGrid, List } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { views, translateKnown } from '../../shared/dynamic-selectors';
import { Button } from '../../shared/ui/button';
import { SegmentedControl } from '../../shared/ui/segmented-control';

const options = [
  { value: 'cards', Icon: LayoutGrid },
  { value: 'list', Icon: List },
] as const;

export type RecordView = (typeof options)[number]['value'];

export function RecordViewToggle({
  value,
  onChange,
  controls,
}: {
  value: RecordView;
  onChange: (view: RecordView) => void;
  controls: string;
}) {
  const { t } = useTranslation();
  return (
    <SegmentedControl value={value} className="flex-none" role="group" aria-label={t(($) => $['core-view-mode'])}>
      {options.map(({ value: option, Icon }) => (
        <Button
          key={option}
          type="button"
          size="sm"
          variant="ghost"
          className="relative rounded-control text-muted-foreground transition-colors aria-pressed:font-semibold aria-pressed:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-pressed={value === option}
          aria-controls={controls}
          onClick={() => onChange(option)}
        >
          <Icon data-icon="inline-start" aria-hidden="true" />
          {translateKnown(t, views, option, option)}
        </Button>
      ))}
    </SegmentedControl>
  );
}
