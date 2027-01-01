import { connect } from 'node:net';
import type { ScanResult, VirusScannerGateway } from '../../application/gateways/i-virus-scanner.gateway.js';

const CHUNK = 64 * 1024;

/**
 * ClamAV client (clamd, INSTREAM command over TCP). The file is sent in chunks,
 * each prefixed by its 4-byte big-endian length, then a zero-length chunk.
 * clamd answers "stream: OK" or "stream: <signature> FOUND".
 */
export class ClamdVirusScanner implements VirusScannerGateway {
  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs = 30_000,
  ) {}

  scan(content: Buffer): Promise<ScanResult> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.host, port: this.port });
      const replies: Buffer[] = [];
      socket.setTimeout(this.timeoutMs, () => socket.destroy(new Error('clamd timeout')));
      socket.on('error', reject);
      socket.on('data', (data) => replies.push(data));
      socket.on('end', () => {
        const reply = Buffer.concat(replies).toString('utf8').replace(/\0/g, '').trim();
        resolve(parseReply(reply));
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let offset = 0; offset < content.length; offset += CHUNK) {
          const chunk = content.subarray(offset, offset + CHUNK);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(chunk.length);
          socket.write(size);
          socket.write(chunk);
        }
        socket.end(Buffer.alloc(4));
      });
    });
  }
}

export function parseReply(reply: string): ScanResult {
  if (/:\s*OK$/.test(reply)) return { clean: true };
  const found = /:\s*(.+)\s+FOUND$/.exec(reply);
  if (found) return { clean: false, signature: found[1] };
  throw new Error(`Unexpected clamd reply: ${reply.slice(0, 200)}`);
}
