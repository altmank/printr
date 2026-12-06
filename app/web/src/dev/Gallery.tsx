import { AlignCenter, AlignLeft, AlignRight, Bold, Copy, Inbox, Italic, MoreHorizontal, Printer, Redo2, Trash2, Underline, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  ContextMenu,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  InspectorRow,
  InspectorSection,
  Kbd,
  LabelThumb,
  LineStylePicker,
  Menu,
  NumberField,
  Popover,
  Segmented,
  Select,
  Sheet,
  Slider,
  Stepper,
  Switch,
  SwatchPicker,
  TextField,
  toast,
  type FillValue,
  type LineStyle,
  type ThemePref,
} from '@/ui';
import { MOCK_LABELS, renderMock } from './mockLabel';
import s from './Gallery.module.css';
import { Showcases } from './Showcases';

/** Living design-system sheet at #/ui. Every component, every state. */
export function Gallery({ themePref, setThemePref }: { themePref: ThemePref; setThemePref: (p: ThemePref) => void }) {
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left');
  const [fit, setFit] = useState<'none' | 'shrink' | 'wrap'>('shrink');
  const [size, setSize] = useState(24);
  const [x, setX] = useState(8);
  const [copies, setCopies] = useState(3);
  const [bold, setBold] = useState(true);
  const [fill, setFill] = useState<FillValue>('gray25');
  const [line, setLine] = useState<LineStyle>('dashed');
  const [sw, setSw] = useState(true);
  const [chk, setChk] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const thumbs = useMemo(() => Object.entries(MOCK_LABELS).map(([k, m]) => ({ k, m, c: renderMock(m) })), []);

  return (
    <div className={s.page}>
      <div className={s.top}>
        <h1>PrintR · Paper &amp; Ink</h1>
        <Segmented
          aria-label="Theme"
          value={themePref}
          onChange={setThemePref}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
      </div>

      <h2 className={s.partTitle} id="label-design">
        Label design
      </h2>
      <p className={s.partLead}>
        The canvas, elements, zones and layouts, selection, inspector, components and the fast-print form, rendered as
        the printer will print them.
      </p>
      <Showcases />

      <h2 className={s.partTitle} id="interface">
        Interface components
      </h2>
      <div className={s.grid}>
        <section className={s.card}>
          <h2>Buttons</h2>
          <div className={s.row}>
            <Button variant="primary" icon={<Printer />}>
              Print 3 labels
            </Button>
            <Button>Duplicate</Button>
            <Button variant="ghost">Cancel</Button>
          </div>
          <div className={s.row}>
            <Button variant="primary" loading>
              Printing
            </Button>
            <Button disabled>Disabled</Button>
            <Button variant="danger" icon={<Trash2 />}>
              Delete
            </Button>
          </div>
          <div className={s.row}>
            <Button size="sm">Small</Button>
            <Button size="lg" variant="primary">
              Large
            </Button>
          </div>
          <div className={s.row}>
            <IconButton label="Undo" shortcut="Ctrl Z" icon={<Undo2 />} />
            <IconButton label="Redo" shortcut="Ctrl Shift Z" icon={<Redo2 />} />
            <IconButton label="Bold" shortcut="Ctrl B" icon={<Bold />} pressed={bold} onClick={() => setBold(!bold)} />
            <IconButton label="Italic" icon={<Italic />} />
            <IconButton label="Underline" icon={<Underline />} disabled />
            <Menu
              trigger={<IconButton label="More" icon={<MoreHorizontal />} />}
              items={[
                { label: 'Duplicate', icon: <Copy />, shortcut: 'Ctrl D', onSelect: () => toast('Duplicated') },
                'separator',
                { label: 'Delete', icon: <Trash2 />, shortcut: 'Del', danger: true, onSelect: () => toast('Deleted') },
              ]}
            />
          </div>
        </section>

        <section className={s.card}>
          <h2>Segmented, slider, numbers</h2>
          <Segmented
            aria-label="Align"
            value={align}
            onChange={setAlign}
            options={[
              { value: 'left', icon: <AlignLeft />, title: 'Align left' },
              { value: 'center', icon: <AlignCenter />, title: 'Align center' },
              { value: 'right', icon: <AlignRight />, title: 'Align right' },
            ]}
          />
          <Segmented
            aria-label="Text fit"
            full
            value={fit}
            onChange={setFit}
            options={[
              { value: 'none', label: 'Fixed' },
              { value: 'shrink', label: 'Shrink' },
              { value: 'wrap', label: 'Wrap' },
            ]}
          />
          <div className={s.row}>
            <Slider aria-label="Size" value={size} min={6} max={120} onChange={setSize} />
          </div>
          <div className={s.row}>
            <NumberField aria-label="X" prefix="X" suffix="mm" value={x} precision={1} step={0.5} onChange={setX} />
            <NumberField aria-label="Size" prefix="Aa" suffix="pt" value={size} onChange={setSize} />
          </div>
          <div className={s.row}>
            <Stepper aria-label="Copies" value={copies} onChange={setCopies} />
            <span style={{ color: 'var(--ink-2)' }}>copies</span>
          </div>
        </section>

        <section className={s.card}>
          <h2>Fields</h2>
          <Field label="Contents" hint="Shown large on the label">
            {(id) => <TextField id={id} placeholder="Basmati rice" />}
          </Field>
          <Field label="Best by" error="Pick a date after the opened date">
            {(id) => <TextField id={id} type="date" invalid />}
          </Field>
          <Field label="Font">
            {(id) => (
              <Select
                id={id}
                defaultValue="inter"
                options={[
                  { value: 'inter', label: 'Inter' },
                  { value: 'condensed', label: 'Barlow Condensed' },
                  { value: 'mono', label: 'JetBrains Mono' },
                ]}
              />
            )}
          </Field>
          <div className={s.row}>
            <Switch checked={sw} onChange={setSw} label="Snap to grid" />
            <Checkbox checked={chk} onChange={setChk} label="Required" />
          </div>
        </section>

        <section className={s.card}>
          <h2>Inspector</h2>
          <div className={s.inspector}>
            <InspectorSection title="Box">
              <InspectorRow label="Fill">
                <SwatchPicker aria-label="Fill" value={fill} onChange={setFill} />
              </InspectorRow>
              <InspectorRow label="Stroke">
                <LineStylePicker value={line} onChange={setLine} />
              </InspectorRow>
              <InspectorRow label="Width">
                <NumberField aria-label="Stroke width" value={2} suffix="dots" onChange={() => {}} />
                <NumberField aria-label="Corner radius" prefix="◜" value={6} suffix="dots" onChange={() => {}} />
              </InspectorRow>
            </InspectorSection>
            <InspectorSection title="Position" defaultOpen={false}>
              <InspectorRow label="X">
                <NumberField aria-label="X" value={x} onChange={setX} />
              </InspectorRow>
            </InspectorSection>
          </div>
        </section>

        <section className={s.card}>
          <h2>Overlays and feedback</h2>
          <div className={s.row}>
            <Button onClick={() => setDialog(true)}>Dialog</Button>
            <Button onClick={() => setSheet(true)}>Sheet</Button>
            <Popover trigger={<Button>Popover</Button>}>
              <div style={{ display: 'grid', gap: 8, width: 220 }}>
                <strong>Corner radius</strong>
                <Slider aria-label="Corner radius" value={size} max={60} onChange={setSize} />
              </div>
            </Popover>
          </div>
          <div className={s.row}>
            <Button onClick={() => toast.success('Printed 3 labels')}>Success toast</Button>
            <Button
              onClick={() =>
                toast.error('Printer not found', { description: 'Is it switched on? It sleeps after 10 minutes.', action: { label: 'Scan again', onClick: () => {} } })
              }
            >
              Error toast
            </Button>
          </div>
          <div className={s.row}>
            <Badge tone="success" dot>
              Connected
            </Badge>
            <Badge tone="warning">Experimental</Badge>
            <Badge tone="danger">Offline</Badge>
            <Badge tone="accent">3 fields</Badge>
            <Badge>30 × 50</Badge>
          </div>
          <div className={s.row}>
            Shortcut <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </div>
          <ContextMenu
            items={[
              { heading: 'Label' },
              { label: 'Duplicate', icon: <Copy />, onSelect: () => {} },
              { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => {} },
            ]}
          >
            <div style={{ padding: 16, borderRadius: 8, border: '1px dashed var(--line-strong)', color: 'var(--ink-2)', textAlign: 'center' }}>
              Right-click or long-press me
            </div>
          </ContextMenu>
        </section>

        <section className={s.card}>
          <h2>Empty state</h2>
          <EmptyState icon={<Inbox />} title="No labels yet" action={<Button variant="primary">New label</Button>}>
            Start from a template, or draw your own on a blank label.
          </EmptyState>
        </section>
      </div>

      <div className={s.thumbs}>
        {thumbs.map(({ k, m, c }) => (
          <LabelThumb key={k} widthDots={m.w} heightDots={m.h} src={c} alt={k} />
        ))}
        <LabelThumb widthDots={384} heightDots={240} src={null} alt="Loading" />
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Delete “Pantry jar”?"
        description="You can undo this for 10 seconds."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Delete
            </Button>
          </>
        }
      >
        The label is removed from My labels. Templates are never deleted.
      </Dialog>
      <Sheet open={sheet} onOpenChange={setSheet} title="Printer" description="P1L-3A1F · 82% battery">
        <p style={{ color: 'var(--ink-2)' }}>Sheets are bottom drawers on phones and dialogs on desktop.</p>
      </Sheet>
    </div>
  );
}
