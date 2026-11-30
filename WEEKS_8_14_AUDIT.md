# Weeks 8–14 course audit

**Specification status:** the PDF is present in the WSL workspace, but the available command-line tools cannot extract its vector-rendered text. No OCR tools were installed. This update implements the concrete Week 8–11 gaps evidenced by the source and prior README; exact Weeks 12–14 requirements are expected in the user's next message and must be added before claiming full completion.

| Week | Repository evidence | Status |
|---|---|---|
| 8 | `initialize_user_position` creates user/vault PDAs; integration test now creates distinct cards for three users. | Implemented and Devnet-tested. |
| 9 | `deposit` validates the matching card and checked-adds cumulative deposits; integration tests verify per-user totals. | Implemented and Devnet-tested. |
| 10 | `withdraw` burns shares and returns assets; three-user integration exits all shares and checks vault and share balances are zero. | Implemented and Devnet-tested. |
| 11 | Pool/position configuration and historical signatures are documented. Added a read-only evidence verifier and a Devnet-only, dry-run-by-default position builder. | Both historical signatures returned finalized; verifier confirmed pool and NFT mint accounts and their owners; position builder dry run passed. |
| 12 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |
| 13 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |
| 14 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |

## Existing implementation notes

- Weeks 8–10 share a single Anchor program and test suite in `week-08-10/`; the changes are attributed in the README by operation and test case.
- The vault uses checked arithmetic for share conversions and aggregate accounting, rejects zero deposits/withdrawals and zero-rounded conversions, and authenticates CLMM administration against the stored vault admin.
- Raydium CLMM open/close CPI entrypoints are in `week-08-10/programs/simple_vault/src/instructions/`. Week 11's recorded SDK transaction evidence is separate from these vault-managed CPI entrypoints.
- The current README contains a list of proposed practice modifications (fee, pause, minimum deposit), but those are presented as exercises and are not treated as course requirements without the methodology PDF.

## Checks and evidence

- Initial Git status: branch `main`, tracking `origin/main`, no modifications; the supplied PDF was already untracked and has been preserved.
- `anchor build`: passed after the account layout update; emitted existing Rust/Anchor macro warnings, including ambiguous instruction-handler glob re-exports, deprecated `AccountInfo::realloc`, and SBF syscall declarations in the local test build.
- `npx tsc --noEmit`: passed after IDL regeneration.
- `solana confirm -v <signature> --url devnet`: both Week 11 signatures returned successfully; the pool creation transaction was finalized at slot 525403764 (2026-11-23 15:40:32 +05:00). The position transaction also returned finalized/Status: Ok.
- `yarn verify:week11` (network-enabled): passed; pool account and NFT mint account exist, owners are Raydium CLMM and Token-2022, and both recorded signatures are finalized.
- `yarn week11:position`: dry run passed; verified token order, 60 tick spacing, calculated range prices, and built an unsigned transaction. It did not send a transaction.
- `cargo test`: passed (1 unit test; 0 failures, 0 doc tests).
- `yarn test` on Devnet after upgrading program: passed (7 integration tests; 0 failures). The suite created a fresh vault and exercised three depositors and full exit.
- Devnet program upgrade signature: `QqG8MKH2Cc6Jo5wHqkhqbjmqN4uBcxaXbPXCb3NBZacekNVrcnZhFsWWPtRBdNn9TWM1BPt1Tx5TeGD5Skezs8J` for program `37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5`.
- Representative integration signatures: initialize `5JmZYTx2TY9wqYcQPY6mTaC9WWnWYVDjyFjkwET4rdxTMKHTRx6Qqy1MoeFb8qneEsQNJk4PpH5Gnm7MYtsoVJSu`; deposit A `3Hi6neerWr5F4L4pHzcTnbpSMcDXPFLMrajfkupHqv6DQXBLwhGqfBo3S2eUxEXdLPCbkByppQDvzAcHaZCNBXGk`; deposit B `55Qq2NAHgYpKe3kQuZZ1zDBuymB8Kxx1tVeC6CPT6nT3KC45VUzaRpH1eXaKNTBcohAtPt8PJaMsfFREn3gRh1z2`; partial withdrawal `65rjNQoENfPyfeBT9isz5CxMhQ8g6Me9DCTJXLYsBAwyMFbu5ea3ukz7h83hWRd2PRygEef73697nPPwn4ksY2yM`.

## Remaining work

1. Incorporate exact Weeks 12–14 requirements when supplied by the user.
2. Confirm exact Weeks 8–11 methodology checklist entries against the readable PDF, without installing OCR tools.
3. Commit the new implementation/docs and push after all requirements are addressed.
