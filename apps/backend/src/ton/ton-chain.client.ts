import { mnemonicToPrivateKey } from '@ton/crypto';
import { Address, Cell, internal, toNano } from '@ton/core';
import { TonClient, WalletContractV4 } from '@ton/ton';
import { assertMainnetGate } from '../common/runtime-config';
import { decodeTextComment, encodeTextComment } from './ton-comment';
import { addressesEqual, normalizeTonAddress } from './ton-address';

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_PAGES = 20;

export interface IncomingTonTransfer {
  txHash: string;
  lt?: string;
  fromAddress: string | null;
  toAddress: string;
  amountNanotons: bigint;
  comment: string | null;
  utime: number;
  bounced?: boolean;
}

export interface OutgoingTonTransfer {
  txHash: string;
  toAddress: string;
  amountNanotons: bigint;
  comment: string | null;
  bounced?: boolean;
}

export interface TonScanCursor {
  lt: string;
  hash: string;
}

export interface TonScanOptions {
  from?: TonScanCursor | null;
}

export interface TonScanResult<T> {
  transfers: T[];
  newest: TonScanCursor | null;
  oldest: TonScanCursor | null;
  reachedCursor: boolean;
  historyExhausted: boolean;
  gap: boolean;
}

let tonApiErrorCount = 0;

export function noteTonApiError() {
  tonApiErrorCount += 1;
}

export function readTonApiErrorCount() {
  return tonApiErrorCount;
}

export interface SendTonResult {
  queryId: string;
  txHash: string | null;
  uncertain: boolean;
}

export interface FindOutgoingMatch {
  destinationAddress: string;
  amountNanotons: bigint;
}

export interface TonChainClient {
  getDepositAddress(): string | null;
  getHotWalletAddress(): Promise<string | null>;
  listIncoming(address: string, limit?: number): Promise<IncomingTonTransfer[]>;
  listOutgoing(address: string, limit?: number): Promise<OutgoingTonTransfer[]>;
  scanIncoming(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<IncomingTonTransfer>>;
  scanOutgoing(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<OutgoingTonTransfer>>;
  sendTransfer(input: {
    toAddress: string;
    amountNanotons: bigint;
    comment: string;
    queryId: string;
  }): Promise<SendTonResult>;
  findOutgoingByComment(comment: string, expected?: FindOutgoingMatch): Promise<OutgoingTonTransfer | null>;
  findBouncedOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null>;
}

export class FakeTonChainClient implements TonChainClient {
  incoming: IncomingTonTransfer[] = [];
  outgoing: OutgoingTonTransfer[] = [];
  failNextSend = false;
  uncertainNextSend = false;
  depositAddress: string;
  hotWalletAddress: string;
  /** Simulated page window. Null means return the whole fake history. */
  scanWindowSize: number | null = null;
  scanHistoricalLimit: number | null = null;

  constructor(depositAddress: string, hotWalletAddress = depositAddress) {
    this.depositAddress = depositAddress;
    this.hotWalletAddress = hotWalletAddress;
  }

  getDepositAddress(): string | null {
    return this.depositAddress;
  }

  async getHotWalletAddress(): Promise<string | null> {
    return this.hotWalletAddress;
  }

  addIncoming(transfer: IncomingTonTransfer) {
    this.incoming.unshift({
      ...transfer,
      lt: transfer.lt ?? `${transfer.utime}${this.incoming.length + 1}`,
    });
  }

  async listIncoming(address: string): Promise<IncomingTonTransfer[]> {
    const scanned = await this.scanIncoming(address, null);
    return scanned.transfers.filter((item) => !item.bounced);
  }

  async listOutgoing(address: string): Promise<OutgoingTonTransfer[]> {
    const scanned = await this.scanOutgoing(address, null);
    return scanned.transfers.filter((item) => !item.bounced);
  }

  async scanIncoming(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<IncomingTonTransfer>> {
    const all = this.incoming.filter((item) => addressesEqual(item.toAddress, address));
    return sliceFakeScan(
      all,
      cursor,
      this.scanWindowSize,
      this.scanHistoricalLimit,
      (item) => item.txHash,
      (item) => item.lt ?? item.txHash,
      options?.from ?? null,
    );
  }

  async scanOutgoing(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<OutgoingTonTransfer>> {
    if (!addressesEqual(address, this.hotWalletAddress)) {
      return {
        transfers: [],
        newest: null,
        oldest: null,
        reachedCursor: true,
        historyExhausted: true,
        gap: false,
      };
    }
    return sliceFakeScan(
      this.outgoing,
      cursor,
      this.scanWindowSize,
      this.scanHistoricalLimit,
      (item) => item.txHash,
      (item) => item.txHash,
      options?.from ?? null,
    );
  }

  async sendTransfer(input: {
    toAddress: string;
    amountNanotons: bigint;
    comment: string;
    queryId: string;
  }): Promise<SendTonResult> {
    if (this.failNextSend) {
      this.failNextSend = false;
      throw new Error('fake_send_failed');
    }
    if (this.uncertainNextSend) {
      this.uncertainNextSend = false;
      return { queryId: input.queryId, txHash: null, uncertain: true };
    }
    const txHash = `fake-${input.queryId}`;
    this.outgoing.unshift({
      txHash,
      toAddress: normalizeTonAddress(input.toAddress),
      amountNanotons: input.amountNanotons,
      comment: input.comment,
      bounced: false,
    });
    return { queryId: input.queryId, txHash, uncertain: false };
  }

  async findOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null> {
    return this.outgoing.find((item) => !item.bounced && outgoingMatches(item, comment, expected)) ?? null;
  }

  async findBouncedOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null> {
    const outgoing = this.outgoing.find((item) => item.bounced && outgoingMatches(item, comment, expected));
    if (outgoing) return outgoing;
    const incoming = this.incoming.find(
      (item) =>
        item.bounced &&
        item.comment === comment &&
        addressesEqual(item.toAddress, this.hotWalletAddress),
    );
    if (!incoming) return null;
    return {
      txHash: incoming.txHash,
      toAddress: incoming.fromAddress ?? incoming.toAddress,
      amountNanotons: incoming.amountNanotons,
      comment: incoming.comment,
      bounced: true,
    };
  }
}

interface ToncenterTx {
  transaction_id?: { hash?: string; lt?: string };
  utime?: number;
  in_msg?: ToncenterMsg;
  out_msgs?: ToncenterMsg[];
}

interface ToncenterMsg {
  source?: string;
  destination?: string;
  value?: string;
  message?: string;
  bounced?: boolean;
  bounce?: boolean;
  msg_data?: { '@type'?: string; text?: string; body?: string };
}

export class HttpTonChainClient implements TonChainClient {
  constructor(
    private readonly apiUrl: string,
    private readonly apiKey: string | undefined,
    private readonly depositAddress: string | null,
    private readonly mnemonic: string | undefined,
  ) {}

  getDepositAddress(): string | null {
    return this.depositAddress;
  }

  async getHotWalletAddress(): Promise<string | null> {
    const wallet = await this.openWallet();
    return wallet ? wallet.address.toString({ bounceable: false, urlSafe: true }) : null;
  }

  async listIncoming(address: string, limit = DEFAULT_PAGE_SIZE): Promise<IncomingTonTransfer[]> {
    const scanned = await this.scanIncoming(address, null);
    void limit;
    return scanned.transfers.filter((item) => !item.bounced);
  }

  async listOutgoing(address: string, limit = DEFAULT_PAGE_SIZE): Promise<OutgoingTonTransfer[]> {
    const scanned = await this.scanOutgoing(address, null);
    void limit;
    return scanned.transfers.filter((item) => !item.bounced);
  }

  async scanIncoming(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<IncomingTonTransfer>> {
    const page = await this.scanTransactions(address, cursor, options?.from ?? null);
    const incoming: IncomingTonTransfer[] = [];
    for (const row of page.rows) {
      const msg = row.in_msg;
      if (!msg?.destination || !msg.value || msg.value === '0') continue;
      const txHash = row.transaction_id?.hash;
      if (!txHash) continue;
      let amountNanotons: bigint;
      try {
        amountNanotons = BigInt(msg.value);
      } catch {
        continue;
      }
      if (amountNanotons <= 0n) continue;
      incoming.push({
        txHash,
        lt: row.transaction_id?.lt,
        fromAddress: msg.source ? safeNormalize(msg.source) : null,
        toAddress: safeNormalize(msg.destination) ?? address,
        amountNanotons,
        comment: extractComment(msg),
        utime: row.utime ?? 0,
        bounced: isBouncedMessage(msg),
      });
    }
    return { ...page, transfers: incoming };
  }

  async scanOutgoing(
    address: string,
    cursor: TonScanCursor | null,
    options?: TonScanOptions,
  ): Promise<TonScanResult<OutgoingTonTransfer>> {
    const page = await this.scanTransactions(address, cursor, options?.from ?? null);
    const outgoing: OutgoingTonTransfer[] = [];
    for (const row of page.rows) {
      const txHash = row.transaction_id?.hash;
      if (!txHash) continue;
      for (const msg of row.out_msgs ?? []) {
        if (!msg.destination || !msg.value || msg.value === '0') continue;
        let amountNanotons: bigint;
        try {
          amountNanotons = BigInt(msg.value);
        } catch {
          continue;
        }
        outgoing.push({
          txHash,
          toAddress: safeNormalize(msg.destination) ?? msg.destination,
          amountNanotons,
          comment: extractComment(msg),
          bounced: isBouncedMessage(msg),
        });
      }
    }
    return { ...page, transfers: outgoing };
  }

  async sendTransfer(input: {
    toAddress: string;
    amountNanotons: bigint;
    comment: string;
    queryId: string;
  }): Promise<SendTonResult> {
    const opened = await this.openWallet();
    if (!opened) {
      throw new Error('TON hot wallet is not configured');
    }
    const seqno = await opened.contract.getSeqno();
    try {
      await opened.contract.sendTransfer({
        seqno,
        secretKey: opened.secretKey,
        messages: [
          internal({
            to: Address.parse(input.toAddress),
            value: input.amountNanotons,
            bounce: false,
            body: encodeTextComment(input.comment),
          }),
        ],
      });
      const advanced = await waitForSeqno(opened.contract, seqno + 1);
      return { queryId: input.queryId, txHash: null, uncertain: !advanced };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const uncertain = /timeout|network|ECONNRESET|fetch failed|503|502/i.test(message);
      if (uncertain) {
        return { queryId: input.queryId, txHash: null, uncertain: true };
      }
      throw error;
    }
  }

  async findOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null> {
    const address = await this.getHotWalletAddress();
    if (!address) return null;
    const scanned = await this.scanOutgoing(address, null);
    return scanned.transfers.find((item) => !item.bounced && outgoingMatches(item, comment, expected)) ?? null;
  }

  async findBouncedOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null> {
    const address = await this.getHotWalletAddress();
    if (!address) return null;
    const scanned = await this.scanOutgoing(address, null);
    const outgoing = scanned.transfers.find((item) => item.bounced && outgoingMatches(item, comment, expected));
    if (outgoing) return outgoing;
    const incoming = await this.scanIncoming(address, null);
    const bounced = incoming.transfers.find((item) => item.bounced && item.comment === comment);
    if (!bounced) return null;
    return {
      txHash: bounced.txHash,
      toAddress: bounced.fromAddress ?? bounced.toAddress,
      amountNanotons: bounced.amountNanotons,
      comment: bounced.comment,
      bounced: true,
    };
  }

  private async scanTransactions(
    address: string,
    cursor: TonScanCursor | null,
    from: TonScanCursor | null,
  ): Promise<TonScanResult<ToncenterTx> & { rows: ToncenterTx[] }> {
    const incrementalPages = scanMaxPages();
    const historicalPages = scanHistoricalMaxPages();
    const rows: ToncenterTx[] = [];
    let lt: string | undefined = from?.lt;
    let hash: string | undefined = from?.hash;
    let reachedCursor = !cursor;
    let historyExhausted = false;
    let newest: TonScanCursor | null = from;
    let pages = 0;
    let maxPages = from || !cursor ? historicalPages : incrementalPages;

    while (pages < maxPages) {
      pages += 1;
      const batch = await this.getTransactions(address, DEFAULT_PAGE_SIZE, lt, hash);
      if (batch.length === 0) {
        historyExhausted = true;
        break;
      }
      if (!from && !newest) {
        const head = batch[0];
        if (head?.transaction_id?.lt && head.transaction_id.hash) {
          newest = { lt: head.transaction_id.lt, hash: head.transaction_id.hash };
        }
      }
      for (const row of batch) {
        if (hash && row.transaction_id?.hash === hash) continue;
        if (cursor && row.transaction_id?.hash === cursor.hash) {
          reachedCursor = true;
          break;
        }
        rows.push(row);
      }
      if (reachedCursor && cursor) break;
      if (batch.length < DEFAULT_PAGE_SIZE) {
        historyExhausted = true;
        break;
      }
      const last = batch[batch.length - 1];
      const nextLt = last.transaction_id?.lt;
      const nextHash = last.transaction_id?.hash;
      if (!nextLt || !nextHash) {
        historyExhausted = true;
        break;
      }
      if (nextLt === lt && nextHash === hash) break;
      lt = nextLt;
      hash = nextHash;
      if (
        cursor &&
        !reachedCursor &&
        !historyExhausted &&
        pages >= incrementalPages &&
        maxPages < historicalPages
      ) {
        maxPages = historicalPages;
      }
    }

    const lastRow = rows[rows.length - 1];
    const oldest =
      lastRow?.transaction_id?.lt && lastRow.transaction_id.hash
        ? { lt: lastRow.transaction_id.lt, hash: lastRow.transaction_id.hash }
        : from;
    const stoppedOnCursor = Boolean(cursor) && reachedCursor;
    const gap = !historyExhausted && !stoppedOnCursor;
    return {
      rows,
      transfers: rows,
      newest: from ? newest : newest,
      oldest,
      reachedCursor: stoppedOnCursor || historyExhausted || (!cursor && !from),
      historyExhausted,
      gap,
    };
  }

  private async getTransactions(
    address: string,
    limit: number,
    lt?: string,
    hash?: string,
  ): Promise<ToncenterTx[]> {
    const url = new URL('getTransactions', ensureTrailingSlash(this.apiUrl));
    url.searchParams.set('address', address);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('archival', 'true');
    if (lt) url.searchParams.set('lt', lt);
    if (hash) url.searchParams.set('hash', hash);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.apiKey) headers['X-API-Key'] = this.apiKey;
    const response = await fetch(url, { headers });
    if (!response.ok) {
      noteTonApiError();
      throw new Error(`TON API ${response.status}`);
    }
    const payload = (await response.json()) as { ok?: boolean; result?: unknown; error?: unknown };
    try {
      return parseToncenterTransactions(payload);
    } catch (error) {
      noteTonApiError();
      throw error;
    }
  }

  private async openWallet(): Promise<{
    contract: OpenedWalletV4;
    secretKey: Buffer;
    address: Address;
  } | null> {
    if (!this.mnemonic?.trim()) return null;
    const keys = await mnemonicToPrivateKey(this.mnemonic.trim().split(/\s+/));
    const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
    const client = new TonClient({
      endpoint: jsonRpcEndpoint(this.apiUrl),
      apiKey: this.apiKey,
    });
    return {
      contract: client.open(wallet) as OpenedWalletV4,
      secretKey: keys.secretKey,
      address: wallet.address,
    };
  }
}

export function createTonChainClient(): TonChainClient {
  assertMainnetGate();
  if (process.env.TON_FAKE_CHAIN === '1') {
    const deposit =
      process.env.TON_DEPOSIT_ADDRESS?.trim() ||
      'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm';
    return sharedFakeChain(deposit);
  }

  const network = (process.env.TON_NETWORK || 'testnet').toLowerCase();
  const apiUrl =
    process.env.TON_API_URL?.trim() ||
    (network === 'mainnet' ? 'https://toncenter.com/api/v2' : 'https://testnet.toncenter.com/api/v2');
  const deposit = process.env.TON_DEPOSIT_ADDRESS?.trim()
    ? normalizeTonAddress(process.env.TON_DEPOSIT_ADDRESS)
    : null;
  return new HttpTonChainClient(
    apiUrl,
    process.env.TON_API_KEY?.trim() || undefined,
    deposit,
    process.env.TON_HOT_WALLET_MNEMONIC,
  );
}

const FAKE_CHAIN_KEY = '__dp_fake_ton_chain__';

export function sharedFakeChain(depositAddress?: string): FakeTonChainClient {
  const globalState = globalThis as typeof globalThis & { [FAKE_CHAIN_KEY]?: FakeTonChainClient };
  if (!globalState[FAKE_CHAIN_KEY]) {
    const address = depositAddress || 'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm';
    globalState[FAKE_CHAIN_KEY] = new FakeTonChainClient(address);
  }
  return globalState[FAKE_CHAIN_KEY]!;
}

function outgoingMatches(
  item: OutgoingTonTransfer,
  comment: string,
  expected?: FindOutgoingMatch,
): boolean {
  if (item.comment !== comment) return false;
  if (!expected) return true;
  return (
    addressesEqual(item.toAddress, expected.destinationAddress) &&
    item.amountNanotons === expected.amountNanotons
  );
}

export function parseToncenterTransactions(payload: {
  ok?: boolean;
  result?: unknown;
  error?: unknown;
}): ToncenterTx[] {
  if (payload.ok !== true) {
    const detail =
      typeof payload.error === 'string'
        ? payload.error
        : payload.error != null
          ? JSON.stringify(payload.error)
          : 'ok !== true';
    throw new Error(`TON API error: ${detail}`);
  }
  if (!Array.isArray(payload.result)) {
    throw new Error('TON API error: result is not an array');
  }
  return payload.result as ToncenterTx[];
}

export function isBouncedMessage(msg: ToncenterMsg): boolean {
  if (msg.bounced === true || msg.bounce === true) return true;
  return hasBounceOpcode(msg);
}

function hasBounceOpcode(msg: ToncenterMsg): boolean {
  const body = msg.msg_data?.body;
  if (!body) return false;
  try {
    const cell = Cell.fromBoc(Buffer.from(body, 'base64'))[0];
    if (!cell) return false;
    const slice = cell.beginParse();
    return slice.remainingBits >= 32 && slice.loadUint(32) === 0xffffffff;
  } catch {
    return false;
  }
}

function scanMaxPages(): number {
  const raw = Number(process.env.TON_SCAN_MAX_PAGES || DEFAULT_MAX_PAGES);
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_MAX_PAGES;
}

function scanHistoricalMaxPages(): number {
  const fallback = Math.max(scanMaxPages(), 200);
  const raw = Number(process.env.TON_SCAN_HISTORICAL_MAX_PAGES || fallback);
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
}

async function waitForSeqno(contract: OpenedWalletV4, expected: number, timeoutMs = 30_000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const current = await contract.getSeqno();
    if (current >= expected) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

function sliceFakeScan<T>(
  all: T[],
  cursor: TonScanCursor | null,
  windowSize: number | null,
  historicalLimit: number | null,
  hashOf: (item: T) => string,
  ltOf: (item: T) => string,
  from: TonScanCursor | null,
): TonScanResult<T> {
  const newestItem = all[0];
  const newest = newestItem ? { lt: ltOf(newestItem), hash: hashOf(newestItem) } : null;
  const start = from ? Math.max(0, all.findIndex((item) => hashOf(item) === from.hash) + 1) : 0;
  const scoped = all.slice(start);
  const window = windowSize ?? scoped.length;
  const historical = historicalLimit ?? Math.max(window, scoped.length);
  const stopIndex = cursor ? scoped.findIndex((item) => hashOf(item) === cursor.hash) : -1;

  const finish = (transfers: T[], reachedCursor: boolean, historyExhausted: boolean): TonScanResult<T> => {
    const oldestItem = transfers[transfers.length - 1];
    return {
      transfers,
      newest: from ?? newest,
      oldest: oldestItem ? { lt: ltOf(oldestItem), hash: hashOf(oldestItem) } : from,
      reachedCursor,
      historyExhausted,
      gap: !historyExhausted && !reachedCursor,
    };
  };

  if (!cursor) {
    const limit = from ? historical : historicalLimit ?? windowSize ?? scoped.length;
    const transfers = scoped.slice(0, limit);
    const historyExhausted = scoped.length <= limit;
    return finish(transfers, historyExhausted, historyExhausted);
  }
  if (stopIndex >= 0 && stopIndex <= window) {
    return finish(scoped.slice(0, stopIndex), true, false);
  }
  if (stopIndex >= 0 && stopIndex <= historical) {
    return finish(scoped.slice(0, stopIndex), true, false);
  }
  const transfers = scoped.slice(0, historical);
  const historyExhausted = scoped.length <= historical && stopIndex < 0;
  return finish(transfers, historyExhausted, historyExhausted);
}

function extractComment(msg: ToncenterMsg): string | null {
  if (typeof msg.message === 'string' && msg.message.trim()) {
    return msg.message.trim();
  }
  if (msg.msg_data?.['@type'] === 'msg.dataText' && msg.msg_data.text) {
    return decodeTextComment(msg.msg_data.text) ?? Buffer.from(msg.msg_data.text, 'base64').toString('utf8');
  }
  if (msg.msg_data?.body) {
    return decodeTextComment(msg.msg_data.body);
  }
  return null;
}

function safeNormalize(value: string): string | null {
  try {
    return normalizeTonAddress(value);
  } catch {
    return value;
  }
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

function jsonRpcEndpoint(apiUrl: string): string {
  if (apiUrl.includes('jsonRPC')) return apiUrl;
  return `${apiUrl.replace(/\/$/, '')}/jsonRPC`;
}

type OpenedWalletV4 = {
  getSeqno(): Promise<number>;
  sendTransfer(args: {
    seqno: number;
    secretKey: Buffer;
    messages: ReturnType<typeof internal>[];
  }): Promise<void>;
};

export { toNano };
export type { ToncenterMsg };
