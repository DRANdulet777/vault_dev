# Week 11 — Raydium CLMM liquidity position (Devnet)

This folder records the existing Raydium CLMM exercise and provides a read-only verifier. It does not create a pool, open a position, or require a signing wallet.

## Recorded configuration

- Network: Solana Devnet (`https://api.devnet.solana.com`)
- Pool: `HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8`
- Token A (VTB): `5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq`
- Token B (VTA): `BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14`
- Initial price: 1:1; fee: 0.25%; tick spacing: 60
- Position NFT mint: `EEPX2kjYMEVFBQrhgtgWNuLfqFYN3PPTvwGr2TNwGPYY`
- Recorded range: ticks -1080 to 900; approximately 0.8976324433 to 1.0941693603 VTA per VTB
- Recorded base contribution: 0.1 VTB

The pool-creation signature is `5mKJJCnruo7FynruV61EhWbhUEumKhVKomqrHfM7gxRGWoGW32D7BN42x2xHQqNvErzwrR988ssaAbYL4QnUPpNj`; position-opening signature is `5pFSR37R3jnhfo16zoG9obkyJxAH8vsdoZTxdje86xdwEbcHuGkkRAmEGavZcQUNA3GuHn5iWK2qoEFFtk7oYqaG`. Both signatures were queried against Devnet with `solana confirm -v` on 2026-11-30 and returned `Finalized`/`Status: Ok`. The pool-creation transaction trace includes the recorded pool and both token mints. The account verifier below could not query account state because the sandboxed Node RPC request failed to connect; run it from a network-enabled WSL terminal for the additional pool/NFT account checks.

## Reproducibility

From `week-08-10/`, install the existing workspace dependencies with `yarn install`, then run:

```sh
yarn verify:week11
```

The read-only script checks that the pool and NFT mint accounts exist on Devnet, reports their owning programs, and checks both transaction signatures against Devnet transaction history. It needs outbound RPC access but no wallet or funds.

The original position workflow is reproducible with `week-08-10/scripts/open-week11-position.ts`. It reads a Solana CLI keypair from `~/.config/solana/id.json` (or `SOLANA_KEYPAIR`), verifies the Devnet pool's token order and tick spacing, and builds the same 0.1 VTB position in ticks -1080..900. Run `yarn week11:position` for a dry run; the script sends nothing unless `SEND=1` is set. Setting `SEND=1` opens a **new** position and spends Devnet SOL/tokens, so it must not be used to repeat historical setup merely to verify the recorded position.

The existing scripts in `raydium-sdk-V2-demo` were inspected as an external reference only; no unrelated demo files or credentials were copied into this repository.
