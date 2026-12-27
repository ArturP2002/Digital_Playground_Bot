import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { beginCell } from '@ton/core';
import { isBouncedMessage } from './ton-chain.client';
import { encodeTextComment } from './ton-comment';

describe('TON bounce detection', () => {
  it('detects Toncenter bounced flags', () => {
    assert.equal(isBouncedMessage({ bounced: true }), true);
    assert.equal(isBouncedMessage({ bounce: true }), true);
  });

  it('detects bounce opcode in v2 msg_data.body when flags are absent', () => {
    const body = beginCell().storeUint(0xffffffff, 32).storeUint(0, 32).endCell().toBoc().toString('base64');
    assert.equal(isBouncedMessage({ msg_data: { body } }), true);
  });

  it('keeps ordinary text comments as non-bounced deposits', () => {
    assert.equal(
      isBouncedMessage({
        message: 'dp-memo',
        msg_data: { body: encodeTextComment('dp-memo') },
      }),
      false,
    );
  });
});
