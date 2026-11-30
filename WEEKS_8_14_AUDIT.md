# Weeks 8–14 course completion audit

The methodology PDF remains preserved in the repository workspace; no OCR tools were installed. Weeks 12–14 were implemented against the exact requirements supplied by the user.

| Week | Work delivered | Verification |
|---|---|---|
| 8 | Per-user `UserPosition` PDA and lifetime deposit tracking. | Devnet integration suite. |
| 9 | Deposit/share accounting with checked arithmetic. | Devnet integration suite. |
| 10 | Withdraw and full exit across three users. | Devnet integration suite; withdrawal guard also tested with a live CLMM position. |
| 11 | Historical Raydium pool/position evidence and dry-run builder. | Historical signatures and account owners verified. |
| 12 | Raydium CLMM CPI swap, second vault token account, administrator authorization, quote-based 1% minimum output. | Devnet swap succeeded; too-high minimum output rejected with Raydium error 6018. Pool price moved from 1.0000000000 to 0.9991227702. |
| 13 | Admin-only CLMM position open, fee collection, close with minimum outputs, and deterministic active-position PDA. Withdrawals are blocked on chain while the position is active. | Devnet lifecycle and rebalancing completed. Fees collected in the narrow-range test: 33,873 VTB base units and 0 VTA. The narrow position closed with 30,533,493 VTB and 0 VTA returned. Price moved below the old range and a new range was opened around the new price. |
| 14 | Static web interface with Phantom/Solflare connection, asset/share balances, deposit/withdraw, transaction links, and admin swap/open/collect/close controls. | TypeScript and JavaScript syntax checks pass; Devnet program paths are verified. A wallet browser session was not available in this shell, so browser signing was not automated here. |

## Key Devnet addresses

- Program: `37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5`
- Vault state: `55dZ8iQRi3ZWXUr5ZP3PpyLL5ZTFEsXDKsKCo19sxWMY`
- Base VTB vault account: `GfiMHM4fLGSjQP8oKts6m1KyLCQWk4BaQ8TZxrcLvECv`
- Secondary VTA vault account: `HL78Xv4HRpS4TDwyzwdS1dpabm4HKTgn3X6mjBQNGpgH`
- Active replacement position NFT: `E3RGxifLXh5YPjbDKqHbUHC2dACrPN1xjGyAzfBW3N6X` (ticks `-1020..-660`)
- Raydium pool: `HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8`

Detailed run instructions, architecture, transaction links, ranges, amounts, and checklist are in [week-14/README.md](week-14/README.md). Program and CPI details are in [week-08-10/README.md](week-08-10/README.md).

## Checks and limits

- `anchor build`: passed after the final on-chain withdrawal guard.
- `cargo test --lib`: 5 passed, including slippage-boundary tests.
- `yarn tsc --noEmit --pretty false`: passed.
- `node --input-type=module --check < ../week-14/app.js`: passed.
- `yarn test` on Devnet: 7 passing after the final deployment.
- `yarn verify:week12-14`: read-only Devnet account/signature verification; rerun after docs are finalized.
- Final program upgrade: [TjbMMoK4Yw8kbHxPDBCax2wBNKqLkJDRXHfwxMTUpE4VcPKC8ffy8RFBguTKTaYTBQJ3pFjRkYPu2deUViuyCwf](https://explorer.solana.com/tx/TjbMMoK4Yw8kbHxPDBCax2wBNKqLkJDRXHfwxMTUpE4VcPKC8ffy8RFBguTKTaYTBQJ3pFjRkYPu2deUViuyCwf?cluster=devnet); the read-only verification passed against live accounts and all listed successful signatures, and confirmed the deliberate slippage transaction failed with error 6018.
- Final Devnet snapshot: `135,935,093` raw VTB and `47,025,060` raw VTA in the Vault's liquid token accounts; the active position covers ticks `-1020..-660` at pool price `0.9208543526119617`.
- The browser UI requires a local static server and a user wallet extension. No secret keys or seed phrases are included in this repository.
- Git history currently shows one author. Each teammate must make their own contribution commit before submission; the README does not invent contributor names.
