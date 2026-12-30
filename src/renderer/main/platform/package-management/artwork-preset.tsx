import { useTranslation } from 'react-i18next';
import { Field } from '../../../shared/ui/field';
import { NativeSelect } from '../../../shared/ui/native-select';
import { registerPackageAuthorResources } from '../../../shared/locales/package-author';

registerPackageAuthorResources();

export function ArtworkPreset({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation('package-author');
  return (
    <Field label={t(($) => $['package-author-artwork'])}>
      <NativeSelect value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        <option value="balanced">{t(($) => $['package-author-balanced'])}</option>
        <option value="lossless">{t(($) => $['package-author-lossless'])}</option>
        <option value="original">{t(($) => $['package-author-original'])}</option>
      </NativeSelect>
    </Field>
  );
}
