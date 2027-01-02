import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import type { UrlFetchPolicy } from '../../application/gateways/i-url-fetch-policy.gateway.js';
import { InvalidMediaException } from '../../domain/exceptions/invalid-media.exception.js';

/** Addresses the server must never reach on a user's behalf (SSRF). */
const PRIVATE_RANGES = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // cloud metadata endpoints
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  PRIVATE_RANGES.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  PRIVATE_RANGES.addSubnet(network, prefix, 'ipv6');
}

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return isPrivateAddress(mapped);
  const family = isIP(address);
  if (family === 0) return true;
  return PRIVATE_RANGES.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

type Resolver = (host: string) => Promise<{ address: string }[]>;

/**
 * Only public hosts: every address the name resolves to must be public.
 * IMPORT_URL_ALLOW_PRIVATE=true lifts the rule (local development only).
 */
export class PublicUrlFetchPolicy implements UrlFetchPolicy {
  constructor(
    private readonly allowPrivate = process.env.IMPORT_URL_ALLOW_PRIVATE === 'true',
    private readonly resolve: Resolver = (host) => lookup(host, { all: true }),
  ) {}

  async assertAllowed(url: URL): Promise<void> {
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new InvalidMediaException('sourceUrl must use http or https');
    }
    if (url.username || url.password) {
      throw new InvalidMediaException('sourceUrl must not contain credentials');
    }
    if (this.allowPrivate) return;

    const host = url.hostname.replace(/^\[|\]$/g, '');
    let addresses: string[];
    try {
      addresses = isIP(host) ? [host] : (await this.resolve(host)).map((a) => a.address);
    } catch {
      throw new InvalidMediaException('sourceUrl host cannot be resolved');
    }
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
      throw new InvalidMediaException('sourceUrl must point to a public host');
    }
  }
}
