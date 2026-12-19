import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config/gameConfig';
import { ITEM_DEFS } from '../config/items';
import {
  awardXp,
  credit,
  debit,
  formatMoney,
  sellItem,
} from './economy';
import { addItems, getItemCount } from './inventory';
import { makeTestState, TEST_NOW } from '../../test/helpers';

describe('economy and inventory transactions', () => {
  it('formats integer cents as dollars without floating point drift', () => {
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(35_000)).toBe('$350');
    expect(formatMoney(123_456)).toBe('$1,234.56');
    expect(formatMoney(-3_000)).toBe('-$30');
    expect(formatMoney(-50)).toBe('-$0.50');
    expect(formatMoney(Number.NaN)).toBe('$0');
  });

  it('debits atomically and refuses an overdraft', () => {
    const state = makeTestState();
    const debited = debit(state, 2_500, 'seed_purchase', 'Seeds', TEST_NOW);
    expect(debited).not.toBeNull();
    expect(debited!.player.moneyCents).toBe(32_500);
    expect(debited!.ledger.at(-1)).toMatchObject({
      kind: 'seed_purchase',
      amountCents: -2_500,
      label: 'Seeds',
      at: TEST_NOW,
    });
    expect(debit(state, 999_999, 'seed_purchase', 'Too much', TEST_NOW)).toBeNull();
    expect(debit(state, 0, 'seed_purchase', 'Zero', TEST_NOW)).toBeNull();
  });

  it('credits money and records an auditable transaction id', () => {
    const state = makeTestState();
    const credited = credit(state, 4_200, 'goal_reward', 'Test reward', TEST_NOW, 'goal_1');
    expect(credited.player.moneyCents).toBe(39_200);
    const entry = credited.ledger.at(-1);
    expect(entry?.amountCents).toBe(4_200);
    expect(entry?.kind).toBe('goal_reward');
    expect(entry?.refId).toBe('goal_1');
    expect(entry?.id).toMatch(/^txn_/);
    expect(credit(state, 0, 'goal_reward', 'Zero')).toBe(state);
  });

  it('sells crops at their base market price and updates stats exactly once', () => {
    let state = makeTestState();
    state = addItems(state, 'corn', 6);
    const beforeMoney = state.player.moneyCents;
    const outcome = sellItem(state, 'corn', 4, TEST_NOW);
    expect(outcome.state).not.toBeNull();
    if (!outcome.state) return;
    const expected = 4 * ITEM_DEFS.corn.baseSellPriceCents;
    expect(outcome.totalCents).toBe(expected);
    expect(outcome.state.player.moneyCents).toBe(beforeMoney + expected);
    expect(getItemCount(outcome.state, 'corn')).toBe(2);
    expect(outcome.state.stats.itemsSold).toBe(4);
    expect(outcome.state.stats.salesCents).toBe(expected);
    expect(outcome.state.ledger.at(-1)?.kind).toBe('sale');
    expect(outcome.state.ledger.at(-1)?.amountCents).toBe(expected);
  });

  it('refuses overselling and never produces free goods', () => {
    const state = makeTestState();
    const empty = sellItem(state, 'wheat', 1, TEST_NOW);
    expect(empty.state).toBeNull();
    expect(empty.error).toMatch(/only have 0/i);

    const withItems = addItems(state, 'wheat', 3);
    const tooMany = sellItem(withItems, 'wheat', 4, TEST_NOW);
    expect(tooMany.state).toBeNull();
    expect(getItemCount(withItems, 'wheat')).toBe(3);
    expect(withItems.player.moneyCents).toBe(state.player.moneyCents);

    const zero = sellItem(withItems, 'wheat', 0, TEST_NOW);
    expect(zero.state).toBeNull();
  });

  it('awards XP, levels up at the configured threshold and keeps level and XP consistent', () => {
    const state = makeTestState();
    const below = awardXp(state, 10);
    expect(below.leveledUp).toBe(false);
    expect(below.state.player.level).toBe(1);
    expect(below.state.player.xp).toBe(10);

    const enough = awardXp(below.state, 40);
    expect(enough.leveledUp).toBe(true);
    expect(enough.previousLevel).toBe(1);
    expect(enough.newLevel).toBe(2);
    expect(enough.state.player.xp).toBe(50);
    expect(enough.state.player.level).toBe(2);

    expect(awardXp(enough.state, 0).leveledUp).toBe(false);
  });

  it('caps the ledger while retaining the most recent auditable entries', () => {
    let state = makeTestState();
    const cap = GAME_CONFIG.persistence.maxLedgerEntries;
    for (let i = 0; i < cap + 7; i += 1) {
      const next = debit(state, 1, 'construction', `Entry ${i}`, TEST_NOW + i);
      expect(next).not.toBeNull();
      state = next!;
    }
    expect(state.ledger).toHaveLength(cap);
    expect(state.ledger[0].label).toBe('Entry 7');
    expect(state.ledger.at(-1)?.label).toBe(`Entry ${cap + 6}`);
    expect(state.player.moneyCents).toBe(
      makeTestState().player.moneyCents - (cap + 7),
    );
  });
});
