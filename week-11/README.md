# Week 11 — Raydium CLMM Liquidity Position

## Overview

This week involved working with Raydium CLMM (Concentrated Liquidity Market Maker) on Solana Devnet. A liquidity pool was created and a concentrated liquidity position was opened using the Raydium SDK V2.

## Network

- Network: Solana Devnet
- RPC: https://api.devnet.solana.com
- Protocol: Raydium CLMM

## Pool Information

- Pool ID: `HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8`
- Token A (VTB): `5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq`
- Token B (VTA): `BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14`
- Initial price: 1:1
- Fee rate: 0.25%
- Tick spacing: 60

## Liquidity Position

- Position type: Concentrated liquidity
- Base amount: 0.1 VTB
- Lower tick: -1080
- Upper tick: 900
- Lower price: 0.89763244330945058506
- Upper price: 1.09416936026020641922

## Position NFT

- NFT Mint: `EEPX2kjYMEVFBQrhgtgWNuLfqFYN3PPTvwGr2TNwGPYY`

## Transactions

### Pool Creation

`5mKJJCnruo7FynruV61EhWbhUEumKhVKomqrHfM7gxRGWoGW32D7BN42x2xHQqNvErzwrR988ssaAbYL4QnUPpNj`

[View on Solana Explorer](https://explorer.solana.com/tx/5mKJJCnruo7FynruV61EhWbhUEumKhVKomqrHfM7gxRGWoGW32D7BN42x2xHQqNvErzwrR988ssaAbYL4QnUPpNj?cluster=devnet)

### Position Opening

`5pFSR37R3jnhfo16zoG9obkyJxAH8vsdoZTxdje86xdwEbcHuGkkRAmEGavZcQUNA3GuHn5iWK2qoEFFtk7oYqaG`

[View on Solana Explorer](https://explorer.solana.com/tx/5pFSR37R3jnhfo16zoG9obkyJxAH8vsdoZTxdje86xdwEbcHuGkkRAmEGavZcQUNA3GuHn5iWK2qoEFFtk7oYqaG?cluster=devnet)

## Result

A CLMM pool was created on Solana Devnet and a concentrated liquidity position was opened. The position is represented by an NFT and configured with a specific price range.

## Technologies

- Solana
- Solana Devnet
- Raydium CLMM
- Raydium SDK V2
- TypeScript
- Node.js

## Price Range Selection

- Initial/current reference price: 1 VTB = 1 VTA
- Lower price boundary: 0.8976324433 VTA per VTB
- Upper price boundary: 1.0941693603 VTA per VTB

The price range was selected around the initial pool price of 1:1.
The range provides room for price fluctuations in both directions
while keeping liquidity concentrated within a defined interval.
The selected tick boundaries are compatible with the pool's tick spacing.
