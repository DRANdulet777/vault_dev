import * as anchor from '@coral-xyz/anchor'
import { Connection, Keypair, PublicKey, SystemProgram, clusterApiUrl } from '@solana/web3.js'
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
} from '@solana/spl-token'
import {
  PoolUtils,
  Raydium,
  DEV_API_URLS,
  TickUtils,
  TxVersion,
  getPdaPersonalPositionAddress,
  getPdaTickArrayAddress,
  getPdaExBitmapAccount,
  getLiquidityFromAmounts,
} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import bs58 from 'bs58'
import fs from 'fs'
import os from 'os'
import path from 'path'
import idl from '../target/idl/simple_vault.json'

const RPC = clusterApiUrl('devnet')
const PROGRAM_ID = new PublicKey('37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5')
const POOL_ID = new PublicKey('HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8')
const BASE_MINT = new PublicKey('5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq')
const SECONDARY_MINT = new PublicKey('BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14')
const TICK_LOWER = Number(process.env.TICK_LOWER ?? '-1080')
const TICK_UPPER = Number(process.env.TICK_UPPER ?? '900')
const CLMM_ID = new PublicKey('DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH')
const MEMO_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')

function loadOwner(): Keypair {
  const keyPath = process.env.SOLANA_KEYPAIR ?? path.join(os.homedir(), '.config/solana/id.json')
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(keyPath, 'utf8')) as number[]))
}

function deriveVault() {
  const [vaultState] = PublicKey.findProgramAddressSync([Buffer.from('vault'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const [vaultTokenAccount] = PublicKey.findProgramAddressSync([Buffer.from('vault_tokens'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const [shareMint] = PublicKey.findProgramAddressSync([Buffer.from('share_mint'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const vaultSecondaryTokenAccount = getAssociatedTokenAddressSync(SECONDARY_MINT, vaultState, true)
  const [vaultPosition] = PublicKey.findProgramAddressSync([Buffer.from('clmm_position'), vaultState.toBuffer()], PROGRAM_ID)
  return { vaultState, vaultTokenAccount, shareMint, vaultSecondaryTokenAccount, vaultPosition }
}

async function main() {
  const command = process.argv[2]
  if (!['setup', 'swap', 'swap-back', 'swap-slippage', 'open', 'fees', 'close', 'external-swap', 'withdraw-guard'].includes(command ?? '')) {
    throw new Error('Usage: ts-node scripts/week12-14-devnet.ts setup|swap|swap-back|swap-slippage|open|fees|close|external-swap|withdraw-guard')
  }
  const connection = new Connection(RPC, 'confirmed')
  const owner = loadOwner()
  const wallet = new anchor.Wallet(owner)
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: 'confirmed' })
  if (provider.connection.rpcEndpoint !== RPC) throw new Error('This runner only permits Devnet.')
  const program = new anchor.Program(idl as anchor.Idl, provider)
  const raydium = await Raydium.load({
    owner: deriveVault().vaultState, connection, cluster: 'devnet', disableFeatureCheck: true, disableLoadToken: true,
    urlConfigs: { ...DEV_API_URLS, BASE_HOST: 'https://api-v3-devnet.raydium.io', OWNER_BASE_HOST: 'https://owner-v1-devnet.raydium.io', SWAP_HOST: 'https://transaction-v1-devnet.raydium.io' },
  })
  const { vaultState, vaultTokenAccount, shareMint, vaultSecondaryTokenAccount, vaultPosition } = deriveVault()
  const pool = await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())
  const p = pool.poolInfo
  const keys = pool.poolKeys
  const poolBase = new PublicKey(p.mintA.address)
  const poolSecondary = new PublicKey(p.mintB.address)
  if (!([poolBase.equals(BASE_MINT) && poolSecondary.equals(SECONDARY_MINT), poolBase.equals(SECONDARY_MINT) && poolSecondary.equals(BASE_MINT)].some(Boolean))) {
    throw new Error('Configured pool does not contain both configured vault mints')
  }
  const token0 = poolBase
  const token1 = poolSecondary
  const tokenProgram0 = TOKEN_PROGRAM_ID
  const tokenProgram1 = TOKEN_PROGRAM_ID
  const poolVault0 = new PublicKey(keys.vault.A)
  const poolVault1 = new PublicKey(keys.vault.B)
  const poolMint0 = poolBase
  const poolMint1 = poolSecondary
  const observation = new PublicKey(keys.observationId)
  const ammConfig = new PublicKey(keys.config.id)
  const baseIsA = poolBase.equals(BASE_MINT)
  const { tickCurrent } = pool.computePoolInfo
  const spacing = p.config.tickSpacing
  const tickArrayCurrentStart = TickUtils.getTickArrayStartIndexByTick(tickCurrent, spacing)
  const tickArrayCurrent = getPdaTickArrayAddress(CLMM_ID, POOL_ID, tickArrayCurrentStart).publicKey
  const tickArrayNext = getPdaTickArrayAddress(CLMM_ID, POOL_ID, tickArrayCurrentStart + (tickCurrent >= 0 ? 1 : -1) * spacing * 60).publicKey
  const tickBitmap = getPdaExBitmapAccount(CLMM_ID, POOL_ID).publicKey
  const remainingTickAccounts = [tickArrayCurrent, tickArrayNext]

  const commonSwap = {
    admin: owner.publicKey, vaultState, vaultBaseTokenAccount: vaultTokenAccount,
    secondaryMint: SECONDARY_MINT, vaultSecondaryTokenAccount,
    secondaryTokenProgram: TOKEN_PROGRAM_ID, poolState: POOL_ID, ammConfig,
    observationState: observation, poolVault0, poolVault1, baseMint: BASE_MINT,
    tokenProgram: TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID,
    memoProgram: MEMO_ID, clmmProgram: CLMM_ID,
  }

  if (command === 'setup') {
    const vaultExists = await connection.getAccountInfo(vaultState)
    if (!vaultExists) {
      await program.methods.initializeVault().accounts({ admin: owner.publicKey, tokenMint: BASE_MINT, vaultState, vaultTokenAccount, shareMint, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId, rent: anchor.web3.SYSVAR_RENT_PUBKEY }).rpc()
    }
    const adminBase = await getOrCreateAssociatedTokenAccount(connection, owner, BASE_MINT, owner.publicKey)
    const adminShares = await getOrCreateAssociatedTokenAccount(connection, owner, shareMint, owner.publicKey)
    const [userPosition] = PublicKey.findProgramAddressSync([Buffer.from('user_position'), vaultState.toBuffer(), owner.publicKey.toBuffer()], PROGRAM_ID)
    if (!(await connection.getAccountInfo(userPosition))) {
      await program.methods.initializeUserPosition().accounts({ vaultState, userPosition, user: owner.publicKey, systemProgram: SystemProgram.programId }).rpc()
    }
    const baseBalance = await connection.getTokenAccountBalance(adminBase.address)
    if (Number(baseBalance.value.amount) >= 300_000_000) {
      await program.methods.deposit(new BN(100_000_000)).accounts({ vaultState, vaultPosition, vaultTokenAccount, shareMint, userTokenAccount: adminBase.address, userShareAccount: adminShares.address, userPosition, user: owner.publicKey, tokenProgram: TOKEN_PROGRAM_ID }).rpc()
    }
    const exists = await connection.getAccountInfo(vaultSecondaryTokenAccount)
    if (!exists) await program.methods.initializeSecondaryVault().accounts({ admin: owner.publicKey, vaultState, secondaryMint: SECONDARY_MINT, vaultSecondaryTokenAccount, tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId }).rpc()
    const adminSecondary = await getOrCreateAssociatedTokenAccount(connection, owner, SECONDARY_MINT, owner.publicKey)
    await program.methods.fundSecondaryVault(new BN(process.env.SECONDARY_FUND_BASE_UNITS ?? '100000000')).accounts({ admin: owner.publicKey, vaultState, secondaryMint: SECONDARY_MINT, vaultSecondaryTokenAccount, adminTokenAccount: adminSecondary.address, tokenProgram: TOKEN_PROGRAM_ID }).rpc()
    console.log(`Secondary vault funded. Explorer account: https://explorer.solana.com/address/${vaultSecondaryTokenAccount.toBase58()}?cluster=devnet`)
    return
  }

  if (command === 'swap' || command === 'swap-back' || command === 'swap-slippage' || command === 'external-swap') {
    const inputMint = command === 'swap-back' ? SECONDARY_MINT : BASE_MINT
    const swapBaseToSecondary = command !== 'swap-back'
    const amountIn = new BN(process.env.SWAP_AMOUNT_BASE_UNITS ?? '1000000')
    const quote = PoolUtils.computeAmountOut({
      poolInfo: pool.computePoolInfo, tickArrayCache: pool.tickData[POOL_ID.toBase58()] as any, baseMint: inputMint,
      epochInfo: await connection.getEpochInfo(), amountIn, slippage: 0,
      catchLiquidityInsufficient: false,
    })
    const expected = new BN(quote.amountOut.amount.toString())
    console.log(`Pool ${POOL_ID.toBase58()} price before: ${p.price}; quote=${expected.toString()} output base units`)
    if (command === 'external-swap') {
      const ext = Keypair.generate()
      console.log(`External test wallet (temporary key kept only in this process): ${ext.publicKey.toBase58()}`)
      const extBase = getAssociatedTokenAddressSync(BASE_MINT, ext.publicKey)
      const extSecondary = getAssociatedTokenAddressSync(SECONDARY_MINT, ext.publicKey)
      const baseSource = getAssociatedTokenAddressSync(BASE_MINT, owner.publicKey)
      const secondarySource = getAssociatedTokenAddressSync(SECONDARY_MINT, owner.publicKey)
      const tx = new anchor.web3.Transaction().add(
        SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: ext.publicKey, lamports: 50_000_000 }),
        createAssociatedTokenAccountInstruction(owner.publicKey, extBase, ext.publicKey, BASE_MINT),
        createAssociatedTokenAccountInstruction(owner.publicKey, extSecondary, ext.publicKey, SECONDARY_MINT),
        createTransferInstruction(baseSource, extBase, owner.publicKey, amountIn.toNumber()),
      )
      const fundSig = await provider.sendAndConfirm(tx)
      const extPoolInfo = { ...p, id: p.id, programId: p.programId, mintA: p.mintA, mintB: p.mintB, config: p.config }
      const swapIx = (await import('@raydium-io/raydium-sdk-v2')).ClmmInstrument.makeSwapBaseInInstructions({
        poolInfo: extPoolInfo as never, poolKeys: keys, observationId: observation,
        ownerInfo: { wallet: ext.publicKey, tokenAccountA: baseIsA ? extBase : extSecondary, tokenAccountB: baseIsA ? extSecondary : extBase },
        inputMint: BASE_MINT, amountIn, amountOutMin: new BN(1), sqrtPriceLimitX64: new BN(0), remainingAccounts: quote.remainingAccounts,
      })
      const txData = swapIx as unknown as { instructions: anchor.web3.TransactionInstruction[]; signers: Keypair[] }
      const message = new anchor.web3.Transaction().add(...txData.instructions)
      const latest = await connection.getLatestBlockhash('confirmed')
      message.feePayer = ext.publicKey; message.recentBlockhash = latest.blockhash
      message.sign(ext, ...txData.signers)
      const signature = await connection.sendRawTransaction(message.serialize())
      await connection.confirmTransaction({ signature, ...latest }, 'confirmed')
      console.log(`External wallet funded ${fundSig}; swap: https://explorer.solana.com/tx/${signature}?cluster=devnet`)
      console.log(`Pool price after external swap: ${(await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())).poolInfo.price}`)
      return
    }
    const expectedArg = command === 'swap-slippage' ? expected.muln(2) : expected
    const method = program.methods.swapRaydium(amountIn, expectedArg, 100, swapBaseToSecondary)
      .accounts(commonSwap).remainingAccounts(quote.remainingAccounts.map((pubkey: PublicKey) => ({ pubkey, isWritable: true, isSigner: false })))
    if (command === 'swap-slippage') {
      const tx = await method.transaction()
      const latest = await connection.getLatestBlockhash('confirmed')
      tx.feePayer = owner.publicKey
      tx.recentBlockhash = latest.blockhash
      tx.sign(owner)
      const signature = bs58.encode(tx.signature!)
      await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true })
      let failure: unknown
      try {
        const confirmation = await connection.confirmTransaction({ signature, ...latest }, 'confirmed')
        failure = confirmation.value.err
      } catch (error) {
        failure = error
      }
      if (!failure) throw new Error(`Expected the deliberately high minimum output to fail, but it succeeded: ${signature}`)
      console.log(`Slippage rejection recorded: ${JSON.stringify(failure)}`)
      console.log(`Rejected transaction: https://explorer.solana.com/tx/${signature}?cluster=devnet`)
      return
    }
    const signature = await method.rpc()
    console.log(`Swap confirmed: https://explorer.solana.com/tx/${signature}?cluster=devnet`)
    console.log(`Pool price after: ${(await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())).poolInfo.price}`)
    return
  }

  if (command === 'withdraw-guard') {
    const adminBase = getAssociatedTokenAddressSync(BASE_MINT, owner.publicKey)
    const adminShares = getAssociatedTokenAddressSync(shareMint, owner.publicKey)
    const [userPosition] = PublicKey.findProgramAddressSync([Buffer.from('user_position'), vaultState.toBuffer(), owner.publicKey.toBuffer()], PROGRAM_ID)
    const expectPositionActive = async (label: string, action: () => Promise<unknown>) => {
      try {
        await action()
        throw new Error(`${label} unexpectedly succeeded while an active position was recorded.`)
      } catch (error) {
        if ((error as any)?.error?.errorCode?.code !== 'PositionActive') throw error
        console.log(`Expected on-chain guard: ${label.toLowerCase()} rejected while ${vaultPosition.toBase58()} is active.`)
      }
    }
    await expectPositionActive('Deposit', () => program.methods.deposit(new BN(1)).accounts({ vaultState, vaultPosition, vaultTokenAccount, shareMint,
      userTokenAccount: adminBase, userShareAccount: adminShares, userPosition, user: owner.publicKey, tokenProgram: TOKEN_PROGRAM_ID }).rpc())
    await expectPositionActive('Withdrawal', () => program.methods.withdraw(new BN(1)).accounts({ vaultState, vaultPosition, vaultTokenAccount, shareMint,
      userTokenAccount: adminBase, userShareAccount: adminShares, user: owner.publicKey, tokenProgram: TOKEN_PROGRAM_ID }).rpc())
    return
  }

  let nftMint: PublicKey
  let activeTickLower = TICK_LOWER
  let activeTickUpper = TICK_UPPER
  let nftAta: PublicKey
  let personal: PublicKey
  let nftSigner: Keypair | undefined
  if (command === 'open') {
    nftSigner = Keypair.generate()
    nftMint = nftSigner.publicKey
    nftAta = getAssociatedTokenAddressSync(nftMint, vaultState, true, TOKEN_2022_PROGRAM_ID)
    personal = getPdaPersonalPositionAddress(CLMM_ID, nftMint).publicKey
  } else {
    const posState = await (program.account as any).vaultClmmPosition.fetch(vaultPosition)
    nftMint = posState.nftMint as PublicKey
    activeTickLower = Number(posState.tickLower)
    activeTickUpper = Number(posState.tickUpper)
    nftAta = getAssociatedTokenAddressSync(nftMint, vaultState, true, TOKEN_2022_PROGRAM_ID)
    personal = getPdaPersonalPositionAddress(CLMM_ID, nftMint).publicKey
  }
  const lowerStart = TickUtils.getTickArrayStartIndexByTick(activeTickLower, spacing)
  const upperStart = TickUtils.getTickArrayStartIndexByTick(activeTickUpper, spacing)
  const lowerArray = getPdaTickArrayAddress(CLMM_ID, POOL_ID, lowerStart).publicKey
  const upperArray = getPdaTickArrayAddress(CLMM_ID, POOL_ID, upperStart).publicKey
  const tokenVaults = { tokenVault0: poolVault0, tokenVault1: poolVault1, vault0Mint: poolMint0, vault1Mint: poolMint1 }
  const commonPosition = {
    admin: owner.publicKey, vaultState, vaultTokenAccount, vaultSecondaryTokenAccount,
    secondaryMint: SECONDARY_MINT, secondaryTokenProgram: TOKEN_PROGRAM_ID,
    vaultPosition, poolState: POOL_ID, positionNftMint: nftMint, positionNftAccount: nftAta,
    personalPosition: personal, tickArrayLower: lowerArray, tickArrayUpper: upperArray,
    ...tokenVaults, clmmProgram: CLMM_ID, tokenProgram: TOKEN_PROGRAM_ID,
    tokenProgram2022: TOKEN_2022_PROGRAM_ID, memoProgram: MEMO_ID, systemProgram: SystemProgram.programId,
  }
  if (command === 'open') {
    const max0 = new BN(process.env.POSITION_MAX_0 ?? '50000000')
    const max1 = new BN(process.env.POSITION_MAX_1 ?? '50000000')
    const amounts = getLiquidityFromAmounts({ poolInfo: p, tickLower: TICK_LOWER, tickUpper: TICK_UPPER, amountA: max0, amountB: max1, slippage: 0, add: true, epochInfo: await connection.getEpochInfo(), amountHasFee: false }) as any
    const liquidity = new BN(amounts.liquidity.toString())
    if (liquidity.isZero()) throw new Error('Selected maximum amounts produce zero CLMM liquidity at the configured range.')
    const args = [TICK_LOWER, TICK_UPPER, lowerStart, upperStart, liquidity, max0, max1, baseIsA] as const
    const openAccounts = {
      admin: owner.publicKey, vaultState, vaultTokenAccount, vaultSecondaryTokenAccount,
      secondaryMint: SECONDARY_MINT, secondaryTokenProgram: TOKEN_PROGRAM_ID,
      vaultPosition, poolState: POOL_ID, positionNftMint: nftMint,
      positionNftAccount: nftAta, personalPosition: personal,
      tickArrayLower: lowerArray, tickArrayUpper: upperArray, tokenVault0: poolVault0,
      tokenVault1: poolVault1, vault0Mint: token0, vault1Mint: token1,
      tickArrayBitmap: tickBitmap, clmmProgram: CLMM_ID, rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      systemProgram: SystemProgram.programId, tokenProgram: TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN_2022_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    }
    const sig = await program.methods.openRaydiumPosition(...args).accounts(openAccounts)
      .remainingAccounts([]).signers([nftSigner!]).rpc()
    console.log(`Position opened: https://explorer.solana.com/tx/${sig}?cluster=devnet`)
    console.log(`NFT mint: ${nftMint.toBase58()}, range ticks ${TICK_LOWER}..${TICK_UPPER}, maxima ${max0.toString()} / ${max1.toString()}`)
    return
  }
  if (command === 'fees') {
    const [beforeBase, beforeSecondary] = await Promise.all([connection.getTokenAccountBalance(vaultTokenAccount), connection.getTokenAccountBalance(vaultSecondaryTokenAccount)])
    const positionInfo = (await raydium.clmm.getOwnerPositionInfo({ programId: CLMM_ID })).find(item => item.nftMint.equals(nftMint))
    console.log(`Accrued fees before collection: token0=${positionInfo?.tokenFeesOwedA.toString() ?? '0'}, token1=${positionInfo?.tokenFeesOwedB.toString() ?? '0'} base units`)
    const sig = await program.methods.collectRaydiumFees().accounts(commonPosition).remainingAccounts([]).rpc()
    console.log(`Fees collected: https://explorer.solana.com/tx/${sig}?cluster=devnet`)
    const [afterBase, afterSecondary] = await Promise.all([connection.getTokenAccountBalance(vaultTokenAccount), connection.getTokenAccountBalance(vaultSecondaryTokenAccount)])
    console.log(`Collected into Vault: VTB=${Number(afterBase.value.amount) - Number(beforeBase.value.amount)} base units; VTA=${Number(afterSecondary.value.amount) - Number(beforeSecondary.value.amount)} base units`)
    return
  }
  const [beforeBase, beforeSecondary] = await Promise.all([connection.getTokenAccountBalance(vaultTokenAccount), connection.getTokenAccountBalance(vaultSecondaryTokenAccount)])
  const sig = await program.methods.closeRaydiumPosition(new BN(process.env.MIN_OUT_0 ?? '0'), new BN(process.env.MIN_OUT_1 ?? '0')).accounts(commonPosition).remainingAccounts([]).rpc()
  const [afterBase, afterSecondary] = await Promise.all([connection.getTokenAccountBalance(vaultTokenAccount), connection.getTokenAccountBalance(vaultSecondaryTokenAccount)])
  console.log(`Position closed: https://explorer.solana.com/tx/${sig}?cluster=devnet`)
  console.log(`Returned to Vault: VTB=${Number(afterBase.value.amount) - Number(beforeBase.value.amount)} base units; VTA=${Number(afterSecondary.value.amount) - Number(beforeSecondary.value.amount)} base units`)
}

main().catch((error: unknown) => { console.error(error); process.exitCode = 1 })
