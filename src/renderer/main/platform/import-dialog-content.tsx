import { useState, type ComponentProps } from 'react';
import { LoaderCircle } from 'lucide-react';
import { DialogContent, DialogTitle } from '../../shared/ui/dialog';

export function useImportLoading() {
  const [importStatus, setImportStatus] = useState('');

  async function withImportLoading<T>(label: string, run: () => Promise<T>) {
    setImportStatus(label);
    try {
      return await run();
    } finally {
      setImportStatus('');
    }
  }

  return { importStatus, withImportLoading };
}

export function ImportDialogContent({
  loading,
  children,
  ...props
}: ComponentProps<typeof DialogContent> & { loading: string }) {
  if (!loading) return <DialogContent {...props}>{children}</DialogContent>;

  return (
    <DialogContent
      {...props}
      className="platform-import-loading"
      showCloseButton={false}
      aria-describedby={undefined}
      onInteractOutside={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => event.preventDefault()}
    >
      <DialogTitle className="flex items-center justify-center gap-3 text-sm" role="status">
        <LoaderCircle className="size-5 text-primary motion-safe:animate-spin" aria-hidden="true" />
        {loading}
      </DialogTitle>
    </DialogContent>
  );
}
