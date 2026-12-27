import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { HttpTonChainClient, parseToncenterTransactions } from './ton-chain.client';

describe('Toncenter payload validation', () => {
  it('rejects HTTP-success payloads with ok:false', () => {
    assert.throws(
      () => parseToncenterTransactions({ ok: false, error: 'LITE_SERVER_UNKNOWN' }),
      /TON API error/,
    );
  });

  it('rejects a non-array result even when ok is true', () => {
    assert.throws(() => parseToncenterTransactions({ ok: true, result: null }), /result is not an array/);
  });

  it('returns transactions only when ok is true and result is an array', () => {
    const rows = parseToncenterTransactions({ ok: true, result: [{ utime: 1 }] });
    assert.equal(rows.length, 1);
  });
});

describe('HttpTonChainClient history errors', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('does not treat Toncenter ok:false as an empty history', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'rate limit' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    const client = new HttpTonChainClient(
      'https://testnet.toncenter.com/api/v2',
      undefined,
      'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm',
      undefined,
    );
    await assert.rejects(() => client.scanIncoming('UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm', null), /TON API error/);
  });

  it('does not treat an invalid result as an empty history', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, result: { hash: 'x' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    const client = new HttpTonChainClient(
      'https://testnet.toncenter.com/api/v2',
      undefined,
      'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm',
      undefined,
    );
    await assert.rejects(
      () => client.listIncoming('UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm'),
      /result is not an array/,
    );
  });
});

describe('HttpTonChainClient cursor paging', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('pages past the incremental window until the persisted cursor', async () => {
    const address = 'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm';
    const page = (start: number, count: number) =>
      Array.from({ length: count }, (_, index) => {
        const n = start + index;
        return {
          transaction_id: { hash: `h${n}`, lt: String(1000 - n) },
          utime: n,
          in_msg: {
            destination: address,
            source: address,
            value: '1000000000',
            message: `DP${n}`,
          },
        };
      });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const lt = url.searchParams.get('lt');
      const result = !lt ? page(1, 50) : page(51, 10);
      return new Response(JSON.stringify({ ok: true, result }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    process.env.TON_SCAN_MAX_PAGES = '1';
    process.env.TON_SCAN_HISTORICAL_MAX_PAGES = '3';
    const client = new HttpTonChainClient('https://testnet.toncenter.com/api/v2', undefined, address, undefined);
    const scanned = await client.scanIncoming(address, { lt: '940', hash: 'h60' });
    assert.equal(scanned.gap, false);
    assert.equal(scanned.reachedCursor, true);
    assert.equal(scanned.transfers.some((item) => item.txHash === 'h55'), true);
    delete process.env.TON_SCAN_MAX_PAGES;
    delete process.env.TON_SCAN_HISTORICAL_MAX_PAGES;
  });
});
