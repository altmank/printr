// Public surface of the printer stream (p1-ux-pickers). Types live in ./types.ts; keep these export names stable.
export { __devSetPrinterSnapshot, printerStore, usePrinter, type PrinterStore } from './store';
export { enableMockPrinter, MOCK_SCENARIOS, type MockScenario } from './mock';
export { PrinterChip, PrinterChipView, type PrinterChipProps, type PrinterChipViewProps } from './PrinterChip';
export { ConnectSheet, type ConnectSheetProps } from './ConnectSheet';
export { PrintProgress, type PrintProgressProps } from './PrintProgress';
export { describeAvailability, describeError } from './errors';
export type {
  ErrorAction, HumanError, JobStatus, PrinterActions, PrinterSnapshot, PrinterState, PrintHandle, PrintJob,
  PrintRequestOptions, UsePrinter,
} from './types';
