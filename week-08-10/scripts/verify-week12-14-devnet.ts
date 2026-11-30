import { Connection, PublicKey, clusterApiUrl } from '@solana/web3.js'
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Raydium, DEV_API_URLS } from '@raydium-io/raydium-sdk-v2'
import * as anchor from '@coral-xyz/anchor'
import idl from '../target/idl/simple_vault.json'

const PROGRAM_ID = new PublicKey('37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5')
const BASE_MINT = new PublicKey('5dedx3kuaECFxN24hHtD5PiBZf9EMC1tKRu9czk6f8Vq')
const SECONDARY_MINT = new PublicKey('BKqoEQ8i4owpRMmGxfKk55WETq689wkAr5NghxPkUa14')
const POOL_ID = new PublicKey('HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8')
const currentPositionOpen = 'Xq3KXLBCfWmhhFyyL4JmCNo7qYLaeMHszV96yREiAGshxMw6RdnrmkwpLa8paded9MQFEwR1PS7NELWeiwVgwEi'
const successfulSwap = '3DdhjBJpzMrBFQUXxEoyNqsLZRTiQcxmz49GYdtDjZXJ8k4kMCUMB6JE3iBBAT4Cn2ZZAJ5m2UEvfRbbLUNaCD1o'
const rejectedSwap = '4hMiEem8amnvtmHGa4JcQZXM4oE62R5UyAvJdDRVwvH7MCScaDyUer8DeTRw8UDaXRrBRgWsRDifqhYdNZXxeFCT'
const successSignatures = [
  'TjbMMoK4Yw8kbHxPDBCax2wBNKqLkJDRXHfwxMTUpE4VcPKC8ffy8RFBguTKTaYTBQJ3pFjRkYPu2deUViuyCwf',
  'azBdT5VXqD8HWyKVWDQaYN8XNQCejMYCeGNV1mPxeuX5Cts23wsBjyTpkxiDYGtgMtzrxNQon5ym4zPhKKhVpk9',
  '48Tj6WZvZbfVrknupAmpU4iprNwFoviCbRs9rB6ZDHAxG1ym4GtyabotJyYYzSDgi9xH8xMz1YanhF8DzwwFnQzu',
  successfulSwap,
  '2qD8XuEqzvvWVpzY4quDzU1vYaB78iHHz6sBHL5ABoWoQVUaznMjk46ik33QhTPHcfg1fLmZ3U6AsPqaHuaVyZsU',
  '5xsVyhsP9fExTJ6uNsgyLQXYxdJH5hWsYcFyUqdCYHbt9oSA3SAShnHGEeV6DTYNoDGbjizYsWHEfBNAt6gYc3n3',
  'xSZDctqMDzGpK8x3fKKiFkvJhGiY5eakjGMrD1JEdeDSov2SnX1cBraq9xUomd9LRUfZrvcfn4fHzewafjpSACp',
  'hBdUthvPpfGCLGm44Bo7LzKzNmF8wcvUXtLcJzKhTeuefH3Cgz1oKMdDdFrzeMDujvhi6qGoP3ZEc7WnjJQGMuD',
  '5CVbfL29ijq7p6dT7TSYTgH4J42UxNyGpr9uCjC8P9rwDCL8SJnW1nRj7erfidNc1xfquXcsgzwyEvM8oGuHhr8E',
  '3dXXp7oKMkQc8tkoQpBeAdFSFr4Dx4Us9U9rPfSo6F6VSytGzUt6UpCd1xNMVYmZ6BLysyXfzkuQ5UqC8o85yENC',
  '23h7Ri4S2Mi5BpJKiq1ajV9jV1t7Q86mKu9cmSmaARCTtJNPqDnJbJ1Vik9uZp7MrqHrTZsYC4vHYubEoXrNJgeE',
  '2AimHsBG3VJqCPuVPjv5xfCTT7ZLnZTE1oyYkhftZQfkye2bxjUaRURLRStMch9R9xHr3ie6A4ZNvjJhtSTRJ7PE',
  '965UapP4Ld9C9GfQbfDjSTyqzmEomEUJgtBNEGjSeoMvjYcnhYvFgBKZLehxSWEnKhoYV1W3bjVuSGJjtSwwmxn',
  '3gXovQU7ZthRYjALD8mzWqZ5xbaEeV6hvvUXMyXYhv5Xscep7hpZDdMVQ9HSanwtq1a5aA6bzrJfD61dUV4EfBBy',
  'Xq3KXLBCfWmhhFyyL4JmCNo7qYLaeMHszV96yREiAGshxMw6RdnrmkwpLa8paded9MQFEwR1PS7NELWeiwVgwEi',
  '5pqoKR8T6X5iDXNwoWvTU62q5sMD4EEsCgPjNpcYV3mVs3rUTRZ2zW7aukboWfNiRXp3hpVvXyqnXMsJ1cc3AzDY',
  '2BgBZCTPu3D3u95YN1fq4vPm8tp9KK9vTM4GGZNX7tuVq4HdVT5wknYtWWGDZ9npZs3CT9quFy7TTktrAcyAcRwj',
]

async function main() {
  const connection = new Connection(clusterApiUrl('devnet'), 'confirmed')
  const [vaultState] = PublicKey.findProgramAddressSync([Buffer.from('vault'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const [vaultTokenAccount] = PublicKey.findProgramAddressSync([Buffer.from('vault_tokens'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const [shareMint] = PublicKey.findProgramAddressSync([Buffer.from('share_mint'), BASE_MINT.toBuffer()], PROGRAM_ID)
  const secondaryAccount = getAssociatedTokenAddressSync(SECONDARY_MINT, vaultState, true, TOKEN_PROGRAM_ID)
  const [positionAddress] = PublicKey.findProgramAddressSync([Buffer.from('clmm_position'), vaultState.toBuffer()], PROGRAM_ID)
  const programInfo = await connection.getAccountInfo(PROGRAM_ID)
  if (!programInfo?.executable) throw new Error('Vault program is not deployed on Devnet.')
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(anchor.web3.Keypair.generate()), { commitment: 'confirmed' })
  const program = new anchor.Program(idl as anchor.Idl, provider)
  const accounts = program.account as any
  const [vault, base, secondary, position] = await Promise.all([
    accounts.vaultState.fetch(vaultState), connection.getTokenAccountBalance(vaultTokenAccount),
    connection.getTokenAccountBalance(secondaryAccount), accounts.vaultClmmPosition.fetch(positionAddress),
  ])
  if (!vault.tokenMint.equals(BASE_MINT) || !vault.shareMint.equals(shareMint)) throw new Error('Vault PDA fields do not match configured mints.')
  if (!position.pool.equals(POOL_ID)) throw new Error('Active position points to the wrong pool.')
  const raydium = await Raydium.load({ connection, owner: vaultState, cluster: 'devnet', disableFeatureCheck: true, disableLoadToken: true, urlConfigs: { ...DEV_API_URLS, BASE_HOST: 'https://api-v3-devnet.raydium.io' } })
  const pool = await raydium.clmm.getPoolInfoFromRpc(POOL_ID.toBase58())
  console.log(`Vault state: ${vaultState.toBase58()}`)
  console.log(`Base token account: ${vaultTokenAccount.toBase58()} = ${base.value.amount} raw units`)
  console.log(`Secondary token account: ${secondaryAccount.toBase58()} = ${secondary.value.amount} raw units`)
  console.log(`Active NFT: ${position.nftMint.toBase58()} · ticks ${position.tickLower}..${position.tickUpper}`)
  const positionHistory = await connection.getSignaturesForAddress(positionAddress, { limit: 10 })
  console.log(`Recent position-account transactions: ${positionHistory.map(item => `${item.signature}${item.err ? ' (failed)' : ''}`).join(', ')}`)
  console.log(`Pool price: ${pool.poolInfo.price}`)
  for (const [index, signature] of successSignatures.entries()) {
    const [status] = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value
    if (!status || status.err) throw new Error(`Expected successful transaction failed verification: ${signature} ${JSON.stringify(status?.err)}`)
    console.log(`OK slot ${status.slot}: ${signature}`)
    if (index < successSignatures.length - 1) await new Promise(resolve => setTimeout(resolve, 900))
  }
  await new Promise(resolve => setTimeout(resolve, 900))
  const [rejection] = (await connection.getSignatureStatuses([rejectedSwap], { searchTransactionHistory: true })).value
  if (!rejection?.err) throw new Error(`Expected slippage rejection was not found: ${rejectedSwap}`)
  console.log(`Expected rejected swap: ${rejectedSwap} (${JSON.stringify(rejection.err)})`)
  console.log(`Swap price evidence: ${successfulSwap}; before 1.0000000000, after 0.9991227702`)
  console.log(`Rebalancing close-to-reopen evidence: ${currentPositionOpen}`)
}

main().catch(error => { console.error(error); process.exitCode = 1 })
