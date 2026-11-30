# Liquidity Vault — Weeks 12–14 capstone

Liquidity Vault is an Anchor program and small web client for a share-based token vault. Users deposit VTB and receive share tokens. The administrator can exchange VTB for VTA through Raydium CLMM, place both assets into a concentrated-liquidity position, collect fees, and close or rebalance the position. While a position is active, deposits and withdrawals are blocked on chain so the share conversion remains based on liquid base assets.

## Launch the web interface

1. Install Phantom or Solflare and switch the wallet to **Devnet**.
2. From the repository root, run:

   ```bash
   cd week-14
   python3 -m http.server 4173
   ```

3. Open `http://localhost:4173`, connect the wallet, and approve transactions in the extension.

The client loads the checked-in Anchor IDL from `idl/simple_vault.json`; its Anchor, web3.js, SPL Token, and Raydium SDK modules load from ESM CDN URLs. The wallet signs transactions locally. The client never asks for a seed phrase or private key.

The user panel shows base and secondary token balances, wallet VTB, share balance, and the active position range. Admin controls expose swaps in both directions, opening with administrator-selected tick boundaries and maximum amounts, fee collection, and closing with minimum output fields. Each confirmed transaction gets a Devnet Explorer link. On-chain checks remain authoritative if a non-admin tries an admin action.

## Program and Devnet addresses

| Item | Devnet address |
|---|---|
| Vault program | `37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5` |
| Vault state PDA | `55dZ8iQRi3ZWXUr5ZP3PpyLL5ZTFEsXDKsKCo19sxWMY` |
| VTB mint (base) | `5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq` |
| VTB vault token account | `GfiMHM4fLGSjQP8oKts6m1KyLCQWk4BaQ8TZxrcLvECv` |
| Share mint | `CNVtKD4FuzQNfVotCDEoJYRDfCGLdjUqbzz7WCY8GVoa` |
| VTA mint (secondary) | `BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14` |
| VTA vault token account | `HL78Xv4HRpS4TDwyzwdS1dpabm4HKTgn3X6mjBQNGpgH` |
| Raydium CLMM pool | `HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8` |
| Active position NFT | `E3RGxifLXh5YPjbDKqHbUHC2dACrPN1xjGyAzfBW3N6X` |

The current position range is ticks `-1020..-660`, around pool price `0.9208543526` VTA per VTB. The PDA addresses and live token balances can be rechecked with `yarn verify:week12-14` from `week-08-10`.

## Account architecture

```mermaid
flowchart TD
  User[User wallet] -->|VTB deposit| Vault[VaultState PDA]
  Vault --> Base[VTB vault token PDA]
  Vault --> Shares[Share mint PDA]
  Shares --> UserShares[User share ATA]
  Vault --> Secondary[VTA vault ATA]
  Admin[Admin wallet] -->|swap / open / collect / close| Vault
  Base -->|Raydium CLMM CPI| Pool[Raydium pool]
  Secondary -->|Raydium CLMM CPI| Pool
  Pool --> Position[Token-2022 position NFT]
  Position --> PositionState[VaultClmmPosition PDA]
  User --> UserCard[UserPosition PDA]
  UserCard --> Vault
```

## Week 12 — Raydium swap

`swap_raydium` uses the official Raydium CLMM CPI crate. It only accepts the configured base/secondary pair and verifies the pool, vaults, mints, observation account, and admin. The client obtains a Raydium SDK quote; the program applies the requested slippage basis points to compute `minimum_amount_out` before CPI. The default client tolerance is 100 bps (1%). Successful swaps refresh `VaultState.total_tokens` from the remaining liquid VTB account.

- [Successful 0.001 VTB → VTA swap](https://explorer.solana.com/tx/3DdhjBJpzMrBFQUXxEoyNqsLZRTiQcxmz49GYdtDjZXJ8k4kMCUMB6JE3iBBAT4Cn2ZZAJ5m2UEvfRbbLUNaCD1o?cluster=devnet): SDK quote was 997,062 raw VTA units; minimum output at 1% was 987,091 raw units. Pool price changed from `1.0000000000` to `0.9991227702` VTA per VTB (about `-0.0877%`).
- [Slippage rejection](https://explorer.solana.com/tx/4hMiEem8amnvtmHGa4JcQZXM4oE62R5UyAvJdDRVwvH7MCScaDyUer8DeTRw8UDaXRrBRgWsRDifqhYdNZXxeFCT?cluster=devnet): the test deliberately doubled the SDK expected output. Raydium rejected it with error `6018` (`TooLittleOutputReceived`).

Reproduce the setup or a swap from `week-08-10` with `yarn week12-14:devnet setup`, `yarn week12-14:devnet swap`, or `yarn week12-14:devnet swap-back`. The slippage test is `yarn week12-14:devnet swap-slippage`.

## Week 13 — Vault-managed CLMM position

The admin opens a Token-2022 position NFT owned by the Vault PDA. The CPI takes an explicit liquidity amount and maximum token amounts; token allowances are delegated just for the CPI and revoked immediately after. The program stores the NFT, pool, and tick range in `VaultClmmPosition`. Fee collection calls Raydium `decrease_liquidity_v2` with zero liquidity delta, which collects accrued fees without reducing the position. Close removes all liquidity, applies the caller's minimum outputs, burns the NFT, and refreshes liquid VTB accounting.

Devnet lifecycle and rebalance evidence:

1. [Opened the initial position](https://explorer.solana.com/tx/2qD8XuEqzvvWVpzY4quDzU1vYaB78iHHz6sBHL5ABoWoQVUaznMjk46ik33QhTPHcfg1fLmZ3U6AsPqaHuaVyZsU?cluster=devnet), ticks `-1080..900`, with 50,000,000 raw units maximum for each token.
2. [External wallet swap](https://explorer.solana.com/tx/xSZDctqMDzGpK8x3fKKiFkvJhGiY5eakjGMrD1JEdeDSov2SnX1cBraq9xUomd9LRUfZrvcfn4fHzewafjpSACp?cluster=devnet) moved price to `0.9396530658`.
3. [Collected fees](https://explorer.solana.com/tx/hBdUthvPpfGCLGm44Bo7LzKzNmF8wcvUXtLcJzKhTeuefH3Cgz1oKMdDdFrzeMDujvhi6qGoP3ZEc7WnjJQGMuD?cluster=devnet): `62,326` raw VTB and `0` raw VTA.
4. [Closed the initial position](https://explorer.solana.com/tx/5CVbfL29ijq7p6dT7TSYTgH4J42UxNyGpr9uCjC8P9rwDCL8SJnW1nRj7erfidNc1xfquXcsgzwyEvM8oGuHhr8E?cluster=devnet): `72,527,240` raw VTB and `21,027,999` raw VTA returned.
5. Reopened a narrower `-780..-480` position. Two [external wallet swaps](https://explorer.solana.com/tx/23h7Ri4S2Mi5BpJKiq1ajV9jV1t7Q86mKu9cmSmaARCTtJNPqDnJbJ1Vik9uZp7MrqHrTZsYC4vHYubEoXrNJgeE?cluster=devnet) and [a second swap](https://explorer.solana.com/tx/2AimHsBG3VJqCPuVPjv5xfCTT7ZLnZTE1oyYkhftZQfkye2bxjUaRURLRStMch9R9xHr3ie6A4ZNvjJhtSTRJ7PE?cluster=devnet) moved price to `0.9208543526`, below the old range's lower boundary (about `0.92497`).
6. [Collected narrow-range fees](https://explorer.solana.com/tx/965UapP4Ld9C9GfQbfDjSTyqzmEomEUJgtBNEGjSeoMvjYcnhYvFgBKZLehxSWEnKhoYV1W3bjVuSGJjtSwwmxn?cluster=devnet): `33,873` raw VTB and `0` raw VTA. [Closing that out-of-range position](https://explorer.solana.com/tx/3gXovQU7ZthRYjALD8mzWqZ5xbaEeV6hvvUXMyXYhv5Xscep7hpZDdMVQ9HSanwtq1a5aA6bzrJfD61dUV4EfBBy?cluster=devnet) returned `30,533,493` raw VTB and `0` raw VTA.
7. [Opened a replacement range](https://explorer.solana.com/tx/Xq3KXLBCfWmhhFyyL4JmCNo7qYLaeMHszV96yREiAGshxMw6RdnrmkwpLa8paded9MQFEwR1PS7NELWeiwVgwEi?cluster=devnet), ticks `-1020..-660`, around the new price. This position was later closed to exercise the final minimum-output and accounting changes; the current NFT and recent position-account signatures are printed by the read-only verifier.

Together, the two recorded fee collections yielded `96,199` raw VTB (`0.000096199` VTB) and `0` VTA. The narrow-range close returned `0.030533493` VTB and `0` VTA. The wider initial close returned `0.072527240` VTB and `0.021027999` VTA.

The program also rejects both deposits and withdrawals while the active position PDA contains data. `yarn week12-14:devnet withdraw-guard` produced the expected on-chain `PositionActive` rejection for both actions. A later [close](https://explorer.solana.com/tx/5pqoKR8T6X5iDXNwoWvTU62q5sMD4EEsCgPjNpcYV3mVs3rUTRZ2zW7aukboWfNiRXp3hpVvXyqnXMsJ1cc3AzDY?cluster=devnet) used `MIN_OUT_0=1 MIN_OUT_1=1`, returned `13,728,382` raw VTB and `14,999,999` raw VTA, and refreshed `VaultState.total_tokens`; the admin then [reopened](https://explorer.solana.com/tx/2BgBZCTPu3D3u95YN1fq4vPm8tp9KK9vTM4GGZNX7tuVq4HdVT5wknYtWWGDZ9npZs3CT9quFy7TTktrAcyAcRwj?cluster=devnet) the `-1020..-660` range. The active NFT is now `E3RGxifLXh5YPjbDKqHbUHC2dACrPN1xjGyAzfBW3N6X`.

## Submission checklist

- [x] Program deployed and working on Devnet; address listed above.
- [x] Devnet swap, slippage rejection, position open, fee collection, close, and rebalance evidence linked above.
- [x] Main user and admin actions are wired in the web interface.
- [x] No private keys or seed phrases are included in tracked project files.
- [ ] Each team member must add a commit under their own Git identity. Current Git history shows a single contributor identity; no other teammate names or contributions were supplied, so none are fabricated here.

## Team contributions

The repository history currently credits `DRANdulet777`. The course asks for a commit from each team member; teammates should add their own scoped contribution commits and update this section with their names before submission.
