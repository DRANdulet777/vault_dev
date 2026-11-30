# Week 13 — Vault-managed CLMM position

Week 13 extends the same Anchor program used for Weeks 8–12. Source remains in the shared `../week-08-10/` workspace; this guide maps the Week 13 deliverables without copying or relocating program files.

## Source and verification map

- Position opening, range validation, max-token limits, and Token-2022 position NFT setup: [`open_position.rs`](../week-08-10/programs/simple_vault/src/instructions/open_position.rs).
- Fee collection, full liquidity removal, minimum outputs, NFT close, and liquid-base accounting refresh: [`close_position.rs`](../week-08-10/programs/simple_vault/src/instructions/close_position.rs).
- Position state, admin entrypoints, and deposit/withdraw guard while the position is active: [`lib.rs`](../week-08-10/programs/simple_vault/src/lib.rs).
- Devnet lifecycle runner (`open`, `fees`, `close`, external wallet swaps, and withdrawal guard): [`week12-14-devnet.ts`](../week-08-10/scripts/week12-14-devnet.ts).
- Live account and transaction verifier: [`verify-week12-14-devnet.ts`](../week-08-10/scripts/verify-week12-14-devnet.ts).
- General Anchor integration tests: [`tests/vault.ts`](../week-08-10/tests/vault.ts). The CLMM lifecycle/rebalance and active-position deposit/withdraw rejection were exercised against Devnet by the dedicated runner and documented with transaction evidence below.

From `week-08-10/`, run `yarn week12-14:devnet open`, `yarn week12-14:devnet fees`, `yarn week12-14:devnet close`, or `yarn week12-14:devnet withdraw-guard`. Tick boundaries and per-token deposit maxima are set through `TICK_LOWER`, `TICK_UPPER`, `POSITION_MAX_0`, and `POSITION_MAX_1`. Close minimum outputs are configured with `MIN_OUT_0` and `MIN_OUT_1`.

## Recorded Devnet result

The lifecycle and rebalance scenario is documented step by step in the [Week 13 evidence section](../week-14/README.md#week-13--vault-managed-clmm-position): position opened, external swaps moved price below the original range, fees collected, position closed, and a new range opened around the new price. The final live position covers ticks `-1020..-660`; its NFT and live balances are listed in the [Week 14 address table](../week-14/README.md#program-and-devnet-addresses).

Recorded fees were `62,326` raw VTB from the first range and `33,873` raw VTB from the narrow range (`96,199` raw VTB total, zero VTA). Closing the narrow out-of-range position returned `30,533,493` raw VTB and zero VTA. A later close using minimum outputs of one raw unit per token returned `13,728,382` raw VTB and `14,999,999` raw VTA before the admin reopened the current range. Devnet transaction links, earlier position return amounts, and the current account snapshot are in the [Week 14 README](../week-14/README.md#week-13--vault-managed-clmm-position) and [course audit](../WEEKS_8_14_AUDIT.md).
