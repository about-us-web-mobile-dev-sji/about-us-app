export const VIRUS_SCANNER = Symbol('VIRUS_SCANNER');

export type ScanResult = { clean: true } | { clean: false; signature: string };

/** Antivirus run on every file before it is stored (cahier des charges §5.2). */
export interface VirusScannerGateway {
  /** Throws when the scanner is configured but cannot be reached. */
  scan(content: Buffer): Promise<ScanResult>;
}
