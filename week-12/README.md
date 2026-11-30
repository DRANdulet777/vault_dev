# Week 12 — Raydium swap

Week 12 is implemented in the shared Anchor program at `../week-08-10/`. The repository keeps one program workspace and IDL rather than duplicating the same program into separate week directories.

## Source and verification map

- CPI swap instruction, pool and token-pair validation, admin authorization, and expected-output/slippage calculation: [`swap.rs`](../week-08-10/programs/simple_vault/src/instructions/swap.rs).
- Secondary vault initialization and admin funding: [`secondary_token.rs`](../week-08-10/programs/simple_vault/src/instructions/secondary_token.rs).
- Public Anchor instruction entrypoints and shared vault state: [`lib.rs`](../week-08-10/programs/simple_vault/src/lib.rs).
- Reproducible Devnet commands (`setup`, `swap`, `swap-back`, `swap-slippage`): [`week12-14-devnet.ts`](../week-08-10/scripts/week12-14-devnet.ts).
- Read-only account and transaction verification: [`verify-week12-14-devnet.ts`](../week-08-10/scripts/verify-week12-14-devnet.ts).
- The workspace's Anchor integration tests are in [`tests/vault.ts`](../week-08-10/tests/vault.ts); Raydium Devnet swap and slippage scenarios are exercised and recorded by the dedicated Devnet runner.

From `week-08-10/`, run `yarn week12-14:devnet setup`, `yarn week12-14:devnet swap`, `yarn week12-14:devnet swap-slippage`, or `yarn verify:week12-14`. The runner is Devnet-only and uses the configured local Solana CLI keypair for signing.

## Recorded Devnet result

- Successful swap: [transaction](https://explorer.solana.com/tx/3DdhjBJpzMrBFQUXxEoyNqsLZRTiQcxmz49GYdtDjZXJ8k4kMCUMB6JE3iBBAT4Cn2ZZAJ5m2UEvfRbbLUNaCD1o?cluster=devnet). A 1,000,000 raw VTB input quoted 997,062 raw VTA; 1% slippage protection set the minimum to 987,091 raw units.
- Deliberate slippage rejection: [transaction](https://explorer.solana.com/tx/4hMiEem8amnvtmHGa4JcQZXM4oE62R5UyAvJdDRVwvH7MCScaDyUer8DeTRw8UDaXRrBRgWsRDifqhYdNZXxeFCT), rejected by Raydium with error 6018 (`TooLittleOutputReceived`).
- The pool price changed from `1.0000000000` to `0.9991227702` VTA per VTB (about `-0.0877%`).

The shared pool, vault, mint addresses, and broader lifecycle evidence are in [Week 14 documentation](../week-14/README.md#week-12--raydium-swap). The latest program deployment signature and final live account snapshot are in the [course audit](../WEEKS_8_14_AUDIT.md).
