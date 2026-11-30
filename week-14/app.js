import * as anchor from 'https://esm.sh/@coral-xyz/anchor@0.31.1?bundle&external=@solana/web3.js,bn.js'
import { Connection, PublicKey, SystemProgram, clusterApiUrl } from 'https://esm.sh/@solana/web3.js@1.95.4'
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from 'https://esm.sh/@solana/spl-token@0.4.9?external=@solana/web3.js'
import { Raydium, DEV_API_URLS, PoolUtils, getLiquidityFromAmounts, TickUtils, getPdaPersonalPositionAddress, getPdaTickArrayAddress, getPdaExBitmapAccount } from 'https://esm.sh/@raydium-io/raydium-sdk-v2@0.2.41-alpha?bundle&external=@solana/web3.js,bn.js,decimal.js'
import { Buffer } from 'https://esm.sh/buffer@6.0.3'

const PROGRAM_ID = new PublicKey('37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5')
const POOL_ID = new PublicKey('HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8')
const BASE_MINT = new PublicKey('5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq')
const SECONDARY_MINT = new PublicKey('BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14')
const CLMM_ID = new PublicKey('DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH')
const MEMO_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr')
const connection = new Connection(clusterApiUrl('devnet'), 'confirmed')
let walletAdapter, provider, program, idl, raydium, poolData, state

const $ = (id) => document.getElementById(id)
const [vaultState] = PublicKey.findProgramAddressSync([Buffer.from('vault'), BASE_MINT.toBuffer()], PROGRAM_ID)
const [vaultTokenAccount] = PublicKey.findProgramAddressSync([Buffer.from('vault_tokens'), BASE_MINT.toBuffer()], PROGRAM_ID)
const [shareMint] = PublicKey.findProgramAddressSync([Buffer.from('share_mint'), BASE_MINT.toBuffer()], PROGRAM_ID)
const vaultSecondaryTokenAccount = getAssociatedTokenAddressSync(SECONDARY_MINT, vaultState, true)
const [vaultPosition] = PublicKey.findProgramAddressSync([Buffer.from('clmm_position'), vaultState.toBuffer()], PROGRAM_ID)

function setStatus(message, kind = '') {
  $('status').textContent = message
  $('status').className = `status ${kind}`
}
function baseUnits(value, decimals = 9) {
  const [whole, fraction = ''] = String(value).trim().split('.')
  if (!/^\d+$/.test(whole || '') || !/^\d*$/.test(fraction)) throw new Error('Enter a valid non-negative decimal amount.')
  if (fraction.length > decimals) throw new Error(`Maximum precision is ${decimals} decimal places.`)
  return new anchor.BN(whole + fraction.padEnd(decimals, '0'))
}
function displayUnits(value, decimals = 9) {
  const n = Number(value) / (10 ** decimals)
  return n.toLocaleString(undefined, { maximumFractionDigits: Math.min(decimals, 6) })
}
function explorer(signature) {
  const link = $('explorer-link')
  link.href = `https://explorer.solana.com/tx/${signature}?cluster=devnet`
  link.classList.remove('hidden')
}
async function send(label, fn) {
  try {
    setStatus(`${label}: awaiting wallet approval…`)
    const signature = await fn()
    explorer(signature)
    setStatus(`${label} confirmed · ${signature}`, 'success')
    await refresh()
  } catch (error) {
    setStatus(`${label} failed · ${error?.message || String(error)}`, 'error')
    throw error
  }
}
async function ensureAta(mint, owner) {
  const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_PROGRAM_ID)
  if (!(await connection.getAccountInfo(ata))) {
    const tx = new anchor.web3.Transaction().add(createAssociatedTokenAccountIdempotentInstruction(walletAdapter.publicKey, ata, owner, mint))
    await provider.sendAndConfirm(tx)
  }
  return ata
}
async function initWallet() {
  const phantom = window.phantom?.solana || window.solana
  const solflare = window.solflare?.isSolflare ? window.solflare : null
  const wallet = phantom?.isPhantom ? phantom : solflare
  if (!wallet) throw new Error('Install Phantom or Solflare, then reload this page.')
  await wallet.connect()
  walletAdapter = wallet
  provider = new anchor.AnchorProvider(connection, wallet, { commitment: 'confirmed' })
  idl = await (await fetch('./idl/simple_vault.json')).json()
  program = new anchor.Program(idl, provider)
  raydium = await Raydium.load({ connection, owner: vaultState, cluster: 'devnet', disableFeatureCheck: true, disableLoadToken: true, urlConfigs: { ...DEV_API_URLS, BASE_HOST: 'https://api-v3-devnet.raydium.io' } })
  poolData = await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())
  $('connect').textContent = `${wallet.publicKey.toBase58().slice(0, 4)}…${wallet.publicKey.toBase58().slice(-4)}`
  $('connection-state').textContent = `Connected · ${wallet.publicKey.toBase58()}`
  await refresh()
}
async function refresh() {
  if (!walletAdapter?.publicKey || !program) return
  try {
    state = await program.account.vaultState.fetch(vaultState)
    const [base, secondary, shares] = await Promise.all([
      connection.getTokenAccountBalance(vaultTokenAccount),
      connection.getTokenAccountBalance(vaultSecondaryTokenAccount).catch(() => ({ value: { amount: '0' } })),
      getAssociatedTokenAddressSync(shareMint, walletAdapter.publicKey),
    ])
    const [userBalance, shareBalance] = await Promise.all([
      connection.getTokenAccountBalance(getAssociatedTokenAddressSync(BASE_MINT, walletAdapter.publicKey)).catch(() => ({ value: { amount: '0' } })),
      connection.getTokenAccountBalance(shares).catch(() => ({ value: { amount: '0' } })),
    ])
    let totalBase = Number(base.value.amount), totalSecondary = Number(secondary.value.amount)
    const ownerPositions = await raydium.clmm.getOwnerPositionInfo({ programId: CLMM_ID })
    const activeMint = await awaitPositionMint()
    const activePosition = ownerPositions.find(item => item.nftMint.toBase58() === (activeMint ?? ''))
    if (activePosition) {
      const amounts = await PoolUtils.getAmountsFromLiquidity({ epochInfo: await connection.getEpochInfo(), poolInfo: poolData.poolInfo,
        tickLower: activePosition.tickLower, tickUpper: activePosition.tickUpper, liquidity: activePosition.liquidity, slippage: 0, add: false })
      const mintAIsBase = new PublicKey(poolData.poolInfo.mintA.address).equals(BASE_MINT)
      const amountA = Number(amounts.amountA.amount.toString()) + Number(activePosition.tokenFeesOwedA.toString())
      const amountB = Number(amounts.amountB.amount.toString()) + Number(activePosition.tokenFeesOwedB.toString())
      totalBase += mintAIsBase ? amountA : amountB
      totalSecondary += mintAIsBase ? amountB : amountA
    }
    $('base-assets').textContent = displayUnits(totalBase)
    $('secondary-assets').textContent = displayUnits(totalSecondary)
    $('total-assets').textContent = `${displayUnits(totalBase)} VTB + ${displayUnits(totalSecondary)} VTA`
    $('user-balance').textContent = displayUnits(userBalance.value.amount)
    $('user-shares').textContent = displayUnits(shareBalance.value.amount, 6)
    const active = await connection.getAccountInfo(vaultPosition)
    $('position-status').textContent = active ? 'Active' : 'No position'
    if (active) {
      const position = await program.account.vaultClmmPosition.fetch(vaultPosition)
      $('position-range').textContent = `${position.tickLower} to ${position.tickUpper} ticks`
    } else $('position-range').textContent = '—'
  } catch (error) {
    setStatus(`Could not refresh vault state · ${error?.message || String(error)}`, 'error')
  }
}
async function awaitPositionMint() {
  try {
    const position = await program.account.vaultClmmPosition.fetch(vaultPosition)
    return position.nftMint.toBase58()
  } catch { return null }
}
async function userPosition() {
  const [address] = PublicKey.findProgramAddressSync([Buffer.from('user_position'), vaultState.toBuffer(), walletAdapter.publicKey.toBuffer()], PROGRAM_ID)
  if (!(await connection.getAccountInfo(address))) {
    await program.methods.initializeUserPosition().accounts({ vaultState, userPosition: address, user: walletAdapter.publicKey, systemProgram: SystemProgram.programId }).rpc()
  }
  return address
}
async function deposit(event) {
  event.preventDefault()
  if (!walletAdapter) return setStatus('Connect a wallet first.', 'error')
  await send('Deposit', async () => {
    const source = await ensureAta(BASE_MINT, walletAdapter.publicKey)
    const shares = await ensureAta(shareMint, walletAdapter.publicKey)
    const position = await userPosition()
    return program.methods.deposit(baseUnits($('deposit-amount').value)).accounts({ vaultState, vaultPosition, vaultTokenAccount, shareMint, userTokenAccount: source, userShareAccount: shares, userPosition: position, user: walletAdapter.publicKey, tokenProgram: TOKEN_PROGRAM_ID }).rpc()
  })
}
async function withdraw(event) {
  event.preventDefault()
  if (!walletAdapter) return setStatus('Connect a wallet first.', 'error')
  if (await connection.getAccountInfo(vaultPosition)) return setStatus('The administrator must close the active CLMM position and restore base assets before withdrawals.', 'error')
  await send('Withdraw', async () => {
    const destination = await ensureAta(BASE_MINT, walletAdapter.publicKey)
    const shares = await ensureAta(shareMint, walletAdapter.publicKey)
    return program.methods.withdraw(baseUnits($('withdraw-amount').value, 6)).accounts({ vaultState, vaultPosition, vaultTokenAccount, shareMint, userTokenAccount: destination, userShareAccount: shares, user: walletAdapter.publicKey, tokenProgram: TOKEN_PROGRAM_ID }).rpc()
  })
}
async function adminSwap(event) {
  event.preventDefault()
  await send('Raydium swap', async () => {
    const amountIn = baseUnits($('swap-amount').value)
    const swapBaseToSecondary = $('swap-direction').value === 'base-to-secondary'
    const inputMint = swapBaseToSecondary ? BASE_MINT : SECONDARY_MINT
    const quote = PoolUtils.computeAmountOut({ poolInfo: poolData.computePoolInfo, tickArrayCache: poolData.tickData[POOL_ID.toBase58()], baseMint: inputMint, epochInfo: await connection.getEpochInfo(), amountIn, slippage: 0, catchLiquidityInsufficient: false })
    const expectedOut = quote.amountOut.amount
    const p = poolData.poolInfo, keys = poolData.poolKeys
    const poolBase = new PublicKey(p.mintA.address)
    const baseIsA = poolBase.equals(BASE_MINT)
    const poolVault0 = new PublicKey(keys.vault.A), poolVault1 = new PublicKey(keys.vault.B)
    const tx = await program.methods.swapRaydium(amountIn, expectedOut, 100, swapBaseToSecondary).accounts({
      admin: walletAdapter.publicKey, vaultState, vaultBaseTokenAccount: vaultTokenAccount,
      secondaryMint: SECONDARY_MINT, vaultSecondaryTokenAccount, secondaryTokenProgram: TOKEN_PROGRAM_ID,
      poolState: POOL_ID, ammConfig: new PublicKey(keys.config.id), observationState: new PublicKey(keys.observationId),
      poolVault0, poolVault1, baseMint: BASE_MINT, tokenProgram: TOKEN_PROGRAM_ID,
      tokenProgram2022: TOKEN_2022_PROGRAM_ID, memoProgram: MEMO_ID, clmmProgram: CLMM_ID,
    }).remainingAccounts(quote.remainingAccounts.map(pubkey => ({ pubkey, isWritable: true, isSigner: false }))).rpc()
    $('status').textContent = `SDK quote ${expectedOut.toString()} base units · minimum output ${expectedOut.muln(99).divn(100).toString()} · pool price ${poolData.poolInfo.price} → refreshing`
    return tx
  })
}
async function openPosition(event) {
  event.preventDefault()
  await send('Open CLMM position', async () => {
    const poolInfo = poolData.poolInfo, keys = poolData.poolKeys
    const spacing = poolInfo.config.tickSpacing
    let lower = Number($('tick-lower').value), upper = Number($('tick-upper').value)
    lower = Math.floor(lower / spacing) * spacing; upper = Math.ceil(upper / spacing) * spacing
    if (!(lower < upper)) throw new Error('Lower tick must be less than upper tick.')
    const maxRaw = baseUnits($('position-max').value)
    const amountA = maxRaw, amountB = maxRaw
    const liquidityInfo = getLiquidityFromAmounts({ poolInfo, tickLower: lower, tickUpper: upper, amountA, amountB, slippage: 0, add: true, epochInfo: await connection.getEpochInfo(), amountHasFee: false })
    const nftMint = anchor.web3.Keypair.generate()
    const nftAta = getAssociatedTokenAddressSync(nftMint.publicKey, vaultState, true, TOKEN_2022_PROGRAM_ID)
    const personal = getPdaPersonalPositionAddress(CLMM_ID, nftMint.publicKey).publicKey
    const startLower = TickUtils.getTickArrayStartIndexByTick(lower, spacing), startUpper = TickUtils.getTickArrayStartIndexByTick(upper, spacing)
    const lowerArray = getPdaTickArrayAddress(CLMM_ID, POOL_ID, startLower).publicKey, upperArray = getPdaTickArrayAddress(CLMM_ID, POOL_ID, startUpper).publicKey
    const poolBase = new PublicKey(poolInfo.mintA.address), baseIsA = poolBase.equals(BASE_MINT)
    const signature = await program.methods.openRaydiumPosition(lower, upper, startLower, startUpper, liquidityInfo.liquidity, amountA, amountB, baseIsA).accounts({
      admin: walletAdapter.publicKey, vaultState, vaultTokenAccount, vaultSecondaryTokenAccount, secondaryMint: SECONDARY_MINT,
      secondaryTokenProgram: TOKEN_PROGRAM_ID, vaultPosition, poolState: POOL_ID, positionNftMint: nftMint.publicKey,
      positionNftAccount: nftAta, personalPosition: personal, tickArrayLower: lowerArray, tickArrayUpper: upperArray,
      tokenVault0: new PublicKey(keys.vault.A), tokenVault1: new PublicKey(keys.vault.B), vault0Mint: poolBase,
      vault1Mint: new PublicKey(poolInfo.mintB.address), tickArrayBitmap: getPdaExBitmapAccount(CLMM_ID, POOL_ID).publicKey,
      clmmProgram: CLMM_ID, rent: anchor.web3.SYSVAR_RENT_PUBKEY, systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    }).signers([nftMint]).rpc()
    $('position-range').textContent = `${lower} to ${upper} ticks`
    return signature
  })
}
async function activePositionAccounts() {
  const position = await program.account.vaultClmmPosition.fetch(vaultPosition)
  const nftMint = position.nftMint, keys = poolData.poolKeys, info = poolData.poolInfo
  const personal = getPdaPersonalPositionAddress(CLMM_ID, nftMint).publicKey
  const nftAta = getAssociatedTokenAddressSync(nftMint, vaultState, true, TOKEN_2022_PROGRAM_ID)
  const tickLower = getPdaTickArrayAddress(CLMM_ID, POOL_ID, TickUtils.getTickArrayStartIndexByTick(position.tickLower, info.config.tickSpacing)).publicKey
  const tickUpper = getPdaTickArrayAddress(CLMM_ID, POOL_ID, TickUtils.getTickArrayStartIndexByTick(position.tickUpper, info.config.tickSpacing)).publicKey
  return { admin: walletAdapter.publicKey, vaultState, vaultTokenAccount, vaultSecondaryTokenAccount, secondaryMint: SECONDARY_MINT, secondaryTokenProgram: TOKEN_PROGRAM_ID,
    vaultPosition, poolState: POOL_ID, positionNftMint: nftMint, positionNftAccount: nftAta, personalPosition: personal,
    tokenVault0: new PublicKey(keys.vault.A), tokenVault1: new PublicKey(keys.vault.B), tickArrayLower: tickLower, tickArrayUpper: tickUpper,
    vault0Mint: new PublicKey(info.mintA.address), vault1Mint: new PublicKey(info.mintB.address), clmmProgram: CLMM_ID,
    tokenProgram: TOKEN_PROGRAM_ID, tokenProgram2022: TOKEN_2022_PROGRAM_ID, memoProgram: MEMO_ID, systemProgram: SystemProgram.programId }
}
async function collectFees() {
  if (!walletAdapter) return setStatus('Connect a wallet first.', 'error')
  await send('Collect CLMM fees', async () => program.methods.collectRaydiumFees().accounts(await activePositionAccounts()).rpc())
}
async function closePosition() {
  if (!walletAdapter) return setStatus('Connect a wallet first.', 'error')
  await send('Close CLMM position', async () => program.methods.closeRaydiumPosition(new anchor.BN($('minimum-out-0').value || '0'), new anchor.BN($('minimum-out-1').value || '0')).accounts(await activePositionAccounts()).rpc())
}

$('program-link').href = `https://explorer.solana.com/address/${PROGRAM_ID.toBase58()}?cluster=devnet`
$('pool-link').href = `https://explorer.solana.com/address/${POOL_ID.toBase58()}?cluster=devnet`
$('connect').addEventListener('click', () => initWallet().catch(error => setStatus(error.message, 'error')))
$('deposit-form').addEventListener('submit', event => deposit(event).catch(() => {}))
$('withdraw-form').addEventListener('submit', event => withdraw(event).catch(() => {}))
$('swap-form').addEventListener('submit', event => adminSwap(event).catch(() => {}))
$('open-form').addEventListener('submit', event => openPosition(event).catch(() => {}))
$('collect').addEventListener('click', () => collectFees().catch(() => {}))
$('close').addEventListener('click', () => closePosition().catch(() => {}))
$('swap-direction').addEventListener('change', () => {
  $('swap-input-label').textContent = $('swap-direction').value === 'base-to-secondary' ? 'VTB' : 'VTA'
})
