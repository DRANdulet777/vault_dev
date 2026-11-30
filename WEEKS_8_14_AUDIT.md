# Weeks 8–14 course audit

**Specification status:** the supplied `Методичка_Solana_недели_8-15.pdf` is an 8-page vector-only PDF. It contains no selectable text; the WSL image has no PDF renderer or OCR utility, and installation could not proceed because `sudo` requires an interactive terminal. As a result, the exact weekly requirements cannot be quoted or verified yet. The notes below describe repository evidence only and do not substitute inferred requirements for the PDF.

| Week | Repository evidence | Status |
|---|---|---|
| 8 | `week-08-10/programs/simple_vault/src/lib.rs`: `initialize_user_position`, `UserPosition` PDA; tests create cards for two users. | Implemented in repository; exact PDF match pending. |
| 9 | `deposit` transfers SPL tokens, mints shares, and updates aggregate totals. `UserPosition.deposited_amount` is not updated; `Deposit` does not receive the user-position PDA. | Partial; exact PDF match pending. |
| 10 | `withdraw` burns shares, transfers tokens from vault PDA, and updates aggregate totals. Tests cover deposits and partial withdrawal. | Implemented at aggregate level; exact PDF match pending. |
| 11 | README records Raydium pool, range, NFT, and two transaction signatures. Read-only verifier added under `week-08-10/scripts/verify-week11-devnet.ts`. | Both recorded signatures queried against Devnet and returned `Finalized` / `Status: Ok`; creation trace includes the pool and both token mints. Account-state verifier is blocked by Node RPC networking in this sandbox. |
| 12 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |
| 13 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |
| 14 | No separate implementation or tests found in tracked repository files. | Not assessed against PDF; no implementation claimed. |

## Existing implementation notes

- Weeks 8–10 share a single Anchor program and test suite in `week-08-10/`; this makes per-week attribution limited.
- The vault uses checked arithmetic for share conversions and aggregate accounting, rejects zero deposits/withdrawals and zero-rounded conversions, and authenticates CLMM administration against the stored vault admin.
- Raydium CLMM open/close CPI entrypoints are in `week-08-10/programs/simple_vault/src/instructions/`. Week 11's recorded SDK transaction evidence is separate from these vault-managed CPI entrypoints.
- The current README contains a list of proposed practice modifications (fee, pause, minimum deposit), but those are presented as exercises and are not treated as course requirements without the methodology PDF.

## Checks and evidence

- Initial Git status: branch `main`, tracking `origin/main`, no modifications; the supplied PDF was already untracked and has been preserved.
- `anchor build`: completed successfully; emitted existing Rust/Anchor macro warnings, including ambiguous instruction-handler glob re-exports, deprecated `AccountInfo::realloc`, and SBF syscall declarations in the local test build.
- `npx tsc --noEmit`: completed successfully.
- `solana confirm -v <signature> --url devnet`: both Week 11 signatures returned successfully; the pool creation transaction was finalized at slot 525403764 (2026-11-23 15:40:32 +05:00). The position transaction also returned finalized/Status: Ok.
- `yarn verify:week11`: attempted; its Node RPC request failed to connect from the sandbox. The script itself is included in the TypeScript compilation check.
- `cargo test`: passed (1 unit test; 0 failures, 0 doc tests).

## Remaining work

1. Make the methodology PDF text/OCR accessible so Weeks 8–14 can be assessed against exact requirements.
2. Record outcomes of build and TypeScript checks after they complete.
3. Run the read-only Week 11 verifier with working Devnet RPC access.
4. Implement and test any missing PDF requirements, especially Weeks 12–14.
