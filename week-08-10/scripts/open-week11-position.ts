import {
  DEV_API_URLS,
  Raydium,
  TxVersion,
} from '@raydium-io/raydium-sdk-v2'
import { Connection, Keypair, PublicKey, clusterApiUrl } from '@solana/web3.js'
import BN from 'bn.js'
import fs from 'fs'
import os from 'os'
import path from 'path'

const DEVNET_RPC = clusterApiUrl('devnet')
const POOL_ID = new PublicKey('HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8')
const TOKEN_A = new PublicKey('5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq')
const TOKEN_B = new PublicKey('BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14')
const TICK_LOWER = -1080
const TICK_UPPER = 900
const BASE_AMOUNT = new BN(100_000_000) // 0.1 VTB, 9 decimals
const OTHER_AMOUNT_MAX = new BN(200_000_000) // 0.2 VTA, 9 decimals

async function main() {
  const connection = new Connection(DEVNET_RPC, 'confirmed')
  const keypairPath = process.env.SOLANA_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
  const secret = JSON.parse(fs.readFileSync(keypairPath, 'utf8')) as number[]
  const owner = Keypair.fromSecretKey(Uint8Array.from(secret))

  const raydium = await Raydium.load({
    owner,
    connection,
    cluster: 'devnet',
    disableFeatureCheck: true,
    disableLoadToken: true,
    blockhashCommitment: 'finalized',
    urlConfigs: {
      ...DEV_API_URLS,
      BASE_HOST: 'https://api-v3-devnet.raydium.io',
      OWNER_BASE_HOST: 'https://owner-v1-devnet.raydium.io',
      SWAP_HOST: 'https://transaction-v1-devnet.raydium.io',
    },
  })

  if (connection.rpcEndpoint !== DEVNET_RPC || raydium.cluster !== 'devnet') {
    throw new Error('This script is restricted to Solana Devnet.')
  }

  const { poolInfo, poolKeys } = await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())
  const actualA = new PublicKey(poolInfo.mintA.address)
  const actualB = new PublicKey(poolInfo.mintB.address)
  if (!actualA.equals(TOKEN_A) || !actualB.equals(TOKEN_B)) {
    throw new Error(`Unexpected pool token order: A=${actualA.toBase58()} B=${actualB.toBase58()}`)
  }
  if (poolInfo.config.tickSpacing !== 60) {
    throw new Error(`Expected tick spacing 60, got ${poolInfo.config.tickSpacing}`)
  }
  if (poolInfo.config.tradeFeeRate !== 2500) {
    throw new Error(`Expected 0.25% pool fee (2500/1,000,000), got ${poolInfo.config.tradeFeeRate}`)
  }

  const spacing = poolInfo.config.tickSpacing
  if (TICK_LOWER % spacing !== 0 || TICK_UPPER % spacing !== 0) {
    throw new Error('Position ticks are not aligned to the pool tick spacing.')
  }
  console.log(`Devnet pool: ${POOL_ID.toBase58()}`)
  console.log(`Owner: ${owner.publicKey.toBase58()}`)
  console.log(`Tick range: ${TICK_LOWER}..${TICK_UPPER}`)
  console.log(`Price range: ${(1.0001 ** TICK_LOWER).toFixed(10)}..${(1.0001 ** TICK_UPPER).toFixed(10)} VTA per VTB`)
  console.log('Maximum input: 0.1 VTB + 0.2 VTA')

  const { execute, extInfo } = await raydium.clmm.openPositionFromBase({
    poolInfo,
    poolKeys,
    tickLower: TICK_LOWER,
    tickUpper: TICK_UPPER,
    base: 'MintA',
    ownerInfo: { useSOLBalance: true },
    baseAmount: BASE_AMOUNT,
    otherAmountMax: OTHER_AMOUNT_MAX,
    nft2022: true,
    txVersion: TxVersion.V0,
    computeBudgetConfig: { units: 600_000, microLamports: 100_000 },
  })

  console.log(`Position NFT mint (builder): ${extInfo.nftMint.toBase58()}`)
  if (process.env.SEND !== '1') {
    console.log('DRY RUN: no transaction sent. Set SEND=1 to open a new position on Devnet.')
    return
  }

  const { txId } = await execute({ sendAndConfirm: true })
  console.log(`Position opened: https://explorer.solana.com/tx/${txId}?cluster=devnet`)
  console.log(`Position NFT mint: ${extInfo.nftMint.toBase58()}`)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
