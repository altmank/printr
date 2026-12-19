import { Toaster as Sonner, toast } from 'sonner';
import { useIsPhone } from './useMediaQuery';

/** Mount once at the app root. Use `toast.success('Printed 3 labels', { action: { label: 'Undo', onClick } })`. */
export function Toaster({ theme }: { theme: 'light' | 'dark' }) {
  const phone = useIsPhone();
  return (
    <Sonner
      theme={theme}
      // Bottom centre on desktop too: bottom right sat on Quick print's Copies and Print buttons.
      position="bottom-center"
      offset={phone ? 80 : 16}
      gap={8}
      toastOptions={{
        style: {
          background: 'var(--surface)',
          color: 'var(--ink)',
          border: 'none',
          boxShadow: 'var(--shadow-2)',
          borderRadius: 'var(--r-md)',
          fontFamily: 'var(--font-ui)',
          fontSize: 'var(--text-md)',
        },
      }}
    />
  );
}

export { toast };
