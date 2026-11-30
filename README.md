# Solana Vault course repository

This repository keeps one Anchor workspace for the evolving vault program and separate course-facing documentation for the later weeks. Weeks 12 and 13 extend the same on-chain program; their Rust sources remain in the existing `week-08-10/` workspace so the program, IDL, tests, dependencies, and deployment stay together. The `week-12/` and `week-13/` folders contain substantive week-specific guides, not copied source trees.

## Course map

| Week | Guide | Implementation and verification |
|---|---|---|
| 8–10 | [week-08-10/README.md](week-08-10/README.md) | Anchor workspace: `week-08-10/programs/simple_vault/`; integration tests: `week-08-10/tests/vault.ts`. |
| 11 | [week-11/README.md](week-11/README.md) | Historical Raydium pool and position evidence; read-only verifier: `week-08-10/scripts/verify-week11-devnet.ts`; dry-run builder: `week-08-10/scripts/open-week11-position.ts`. |
| 12 | [week-12/README.md](week-12/README.md) | Raydium swap CPI and second-token vault; Devnet runner and verifier in `week-08-10/scripts/`. |
| 13 | [week-13/README.md](week-13/README.md) | Vault-managed CLMM position lifecycle, fee collection, and rebalancing; Devnet runner and verifier in `week-08-10/scripts/`. |
| 14 | [week-14/README.md](week-14/README.md) | Capstone wallet interface in `week-14/`, with launch steps, architecture, Devnet addresses, and transaction evidence. |

The combined completion record is [WEEKS_8_14_AUDIT.md](WEEKS_8_14_AUDIT.md). Week 12 and 13 Devnet transaction links and full lifecycle results are recorded in the [Week 14 README](week-14/README.md#week-12--raydium-swap) and its [Week 13 section](week-14/README.md#week-13--vault-managed-clmm-position); the focused weekly guides link to the relevant evidence.

## Shared Anchor workspace

Run workspace commands from `week-08-10/`. The source mapping and course-specific commands are listed in the Week 12 and Week 13 guides. The live read-only verifier is `yarn verify:week12-14`; the Anchor suite is `yarn test`.
