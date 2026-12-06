import { FlaskConical } from 'lucide-react';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { EmptyState } from '@/ui';

/**
 * Dev screenshot pages: `#/dev/<stream>/<scene?>` renders `src/<stream>/dev/*Lab.tsx`'s exported component with
 * `{ scene }`. Each stream adds its own lab without touching App.tsx. Example: `#/dev/pickers/icon-search`.
 */
type LabProps = { scene?: string | undefined };
const modules = import.meta.glob<Record<string, ComponentType<LabProps>>>('../*/dev/*Lab.tsx');

const cache = new Map<string, LazyExoticComponent<ComponentType<LabProps>>>();
function labFor(stream: string) {
  // Vite writes this folder's own matches as ./dev/…
  const key = Object.keys(modules).find((k) => k.startsWith(`../${stream}/dev/`) || (stream === 'app' && k.startsWith('./dev/')));
  if (!key) return null;
  let C = cache.get(key);
  if (!C) {
    const load = modules[key];
    if (!load) return null;
    C = lazy(async () => {
      const mod = await load();
      const comp = Object.entries(mod).find(([name]) => name.endsWith('Lab'))?.[1] ?? Object.values(mod)[0];
      if (!comp) throw new Error(`${key} exports no component`);
      return { default: comp };
    });
    cache.set(key, C);
  }
  return C;
}

export function DevLab({ stream, scene }: { stream: string; scene?: string | undefined }) {
  const Lab = labFor(stream);
  if (!Lab) {
    return (
      <EmptyState icon={<FlaskConical />} title="No lab here">
        {`Add src/${stream}/dev/<Name>Lab.tsx exporting <Name>Lab({ scene }).`}
      </EmptyState>
    );
  }
  return (
    <Suspense fallback={null}>
      <Lab scene={scene} />
    </Suspense>
  );
}
