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
  sendTransfer(input: {
    toAddress: string;
    amountNanotons: bigint;
    comment: string;
    queryId: string;
  }): Promise<SendTonResult>;
  findOutgoingByComment(comment: string, expected?: FindOutgoingMatch): Promise<OutgoingTonTransfer | null>;
}

export class FakeTonChainClient implements TonChainClient {
  incoming: IncomingTonTransfer[] = [];
  outgoing: OutgoingTonTransfer[] = [];
  failNextSend = false;
  uncertainNextSend = false;
  depositAddress: string;
  hotWalletAddress: string;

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
    this.incoming.unshift(transfer);
  }

  async listIncoming(address: string): Promise<IncomingTonTransfer[]> {
    return this.incoming.filter((item) => addressesEqual(item.toAddress, address) && !item.bounced);
  }

  async listOutgoing(address: string): Promise<OutgoingTonTransfer[]> {
    if (!addressesEqual(address, this.hotWalletAddress)) return [];
    return this.outgoing;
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
    });
    return { queryId: input.queryId, txHash, uncertain: false };
  }

  async findOutgoingByComment(
    comment: string,
    expected?: FindOutgoingMatch,
  ): Promise<OutgoingTonTransfer | null> {
    return this.outgoing.find((item) => outgoingMatches(item, comment, expected)) ?? null;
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
    const rows = await this.getTransactionPages(address, limit, scanMaxPages());
    const incoming: IncomingTonTransfer[] = [];
    for (const row of rows) {
      const msg = row.in_msg;
      if (!msg?.destination || !msg.value || msg.value === '0') continue;
      if (isBouncedMessage(msg)) continue;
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
        fromAddress: msg.source ? safeNormalize(msg.source) : null,
        toAddress: safeNormalize(msg.destination) ?? address,
        amountNanotons,
        comment: extractComment(msg),
        utime: row.utime ?? 0,
        bounced: false,
      });
    }
    return incoming;
  }

  async listOutgoing(address: string, limit = DEFAULT_PAGE_SIZE): Promise<OutgoingTonTransfer[]> {
    const rows = await this.getTransactionPages(address, limit, scanMaxPages());
    const outgoing: OutgoingTonTransfer[] = [];
    for (const row of rows) {
      const txHash = row.transaction_id?.hash;
      if (!txHash) continue;
      for (const msg of row.out_msgs ?? []) {
        if (!msg.destination || !msg.value || msg.value === '0') continue;
        if (isBouncedMessage(msg)) continue;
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
        });
      }
    }
    return outgoing;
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
      return { queryId: input.queryId, txHash: null, uncertain: false };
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
    const outgoing = await this.listOutgoing(address, DEFAULT_PAGE_SIZE);
    return outgoing.find((item) => outgoingMatches(item, comment, expected)) ?? null;
  }

  private async getTransactionPages(
    address: string,
    pageSize: number,
    maxPages: number,
  ): Promise<ToncenterTx[]> {
    const all: ToncenterTx[] = [];
    let lt: string | undefined;
    let hash: string | undefined;
    for (let page = 0; page < maxPages; page += 1) {
      const rows = await this.getTransactions(address, pageSize, lt, hash);
      if (rows.length === 0) break;
      const fresh = hash ? rows.filter((row) => row.transaction_id?.hash !== hash) : rows;
      all.push(...fresh);
      if (rows.length < pageSize) break;
      const last = rows[rows.length - 1];
      const nextLt = last.transaction_id?.lt;
      const nextHash = last.transaction_id?.hash;
      if (!nextLt || !nextHash) break;
      if (nextLt === lt && nextHash === hash) break;
      lt = nextLt;
      hash = nextHash;
    }
    return all;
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
      throw new Error(`TON API ${response.status}`);
    }
    const payload = (await response.json()) as { ok?: boolean; result?: ToncenterTx[] };
    return Array.isArray(payload.result) ? payload.result : [];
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
