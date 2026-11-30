import { Connection, PublicKey, clusterApiUrl } from '@solana/web3.js'

const connection = new Connection(clusterApiUrl('devnet'), 'confirmed')

const evidence = {
  poolId: 'HRZgYcmpFyz56j9zBXnbzBHPoe8YU7LLhapsSrZkXRY8',
  positionNftMint: 'EEPX2kjYMEVFBQrhgtgWNuLfqFYN3PPTvwGr2TNwGPYY',
  transactions: {
    poolCreation: '5mKJJCnruo7FynruV61EhWbhUEumKhVKomqrHfM7gxRGWoGW32D7BN42x2xHQqNvErzwrR988ssaAbYL4QnUPpNj',
    positionOpening: '5pFSR37R3jnhfo16zoG9obkyJxAH8vsdoZTxdje86xdwEbcHuGkkRAmEGavZcQUNA3GuHn5iWK2qoEFFtk7oYqaG',
  },
}

async function verifyTransaction(label: string, signature: string) {
  const result = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })
  const status = result.value[0]
  if (!status) throw new Error(`${label}: signature not found in Devnet history`)
  if (status.err) throw new Error(`${label}: transaction failed: ${JSON.stringify(status.err)}`)
  console.log(`${label}: confirmed at slot ${status.slot} (${status.confirmationStatus ?? 'confirmed'})`)
}

async function main() {
  const poolId = new PublicKey(evidence.poolId)
  const nftMint = new PublicKey(evidence.positionNftMint)
  const [poolInfo, nftInfo] = await Promise.all([
    connection.getAccountInfo(poolId, 'confirmed'),
    connection.getAccountInfo(nftMint, 'confirmed'),
  ])

  if (!poolInfo) throw new Error(`Pool account not found: ${poolId.toBase58()}`)
  if (!nftInfo) throw new Error(`Position NFT mint not found: ${nftMint.toBase58()}`)

  console.log(`Devnet pool account exists: ${poolId.toBase58()}`)
  console.log(`Pool owner program: ${poolInfo.owner.toBase58()}`)
  console.log(`Position NFT mint account exists: ${nftMint.toBase58()}`)
  console.log(`NFT mint owner program: ${nftInfo.owner.toBase58()}`)
  await verifyTransaction('Pool creation', evidence.transactions.poolCreation)
  await verifyTransaction('Position opening', evidence.transactions.positionOpening)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
