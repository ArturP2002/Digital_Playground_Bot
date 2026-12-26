import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { signTelegramInitData, validateTelegramInitData } from './telegram-init-data';

const BOT_TOKEN = '123456:TESTTOKEN';

describe('validateTelegramInitData', () => {
  it('accepts a correctly signed payload', () => {
    const now = 1_800_000_000;
    const initData = signTelegramInitData(
      {
        auth_date: String(now),
        query_id: 'AAEtest',
        user: JSON.stringify({ id: 42, first_name: 'Ada', username: 'ada' }),
      },
      BOT_TOKEN,
    );

    const parsed = validateTelegramInitData(initData, BOT_TOKEN, 86400, now);
    assert.equal(parsed.user.id, 42);
    assert.equal(parsed.user.first_name, 'Ada');
  });

  it('rejects a tampered hash', () => {
    const now = 1_800_000_000;
    const initData = signTelegramInitData(
      {
        auth_date: String(now),
        user: JSON.stringify({ id: 42, first_name: 'Ada' }),
      },
      BOT_TOKEN,
    );
    const tampered = initData.replace(/hash=[0-9a-f]+/, `hash=${'ab'.repeat(32)}`);
    assert.throws(() => validateTelegramInitData(tampered, BOT_TOKEN, 86400, now));
  });

  it('accepts initData longer than 4096 characters', () => {
    const now = 1_800_000_000;
    const initData = signTelegramInitData(
      {
        auth_date: String(now),
        user: JSON.stringify({
          id: 42,
          first_name: 'Ada',
          photo_url: `https://t.me/i/userpic/320/${'a'.repeat(4200)}.svg`,
        }),
      },
      BOT_TOKEN,
    );
    assert.ok(initData.length > 4096);
    const parsed = validateTelegramInitData(initData, BOT_TOKEN, 86400, now);
    assert.equal(parsed.user.id, 42);
  });

  it('rejects expired initData', () => {
    const now = 1_800_000_000;
    const initData = signTelegramInitData(
      {
        auth_date: String(now - 90_000),
        user: JSON.stringify({ id: 42, first_name: 'Ada' }),
      },
      BOT_TOKEN,
    );
    assert.throws(() => validateTelegramInitData(initData, BOT_TOKEN, 86400, now));
  });
});
