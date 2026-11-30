/**
 * Тесты для Simple Vault на devnet
 *
 * Сценарий:
 *   1. Admin создаёт vault (initialize_vault)
 *   2. Пользователь A вносит 100 токенов → получает shares
 *   3. Пользователь B вносит 50 токенов → получает shares
 *   4. Пользователь A выводит половину своих shares
 *   5. Проверяем балансы и корректность долей
 */

import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import {
  createMint,
  createAccount,
  mintTo,
  getAccount,
  createTransferInstruction,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { assert } from "chai";
import { SimpleVault } from "../target/types/simple_vault";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

// Переводим SOL от admin → pubkey (обходит rate limit devnet airdrop)
async function fundFromAdmin(
  provider: anchor.AnchorProvider,
  admin: Keypair,
  pubkey: PublicKey,
  lamports = 0.3 * LAMPORTS_PER_SOL
) {
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: admin.publicKey,
      toPubkey: pubkey,
      lamports,
    })
  );
  await provider.sendAndConfirm(tx, [admin]);
  console.log(`  Funded → ${pubkey.toBase58().slice(0, 8)}... (${lamports / LAMPORTS_PER_SOL} SOL)`);
}

// Читаем баланс токен-аккаунта (возвращает число токенов)
async function tokenBalance(
  connection: anchor.web3.Connection,
  ata: PublicKey
): Promise<bigint> {
  const info = await getAccount(connection, ata);
  return info.amount;
}

// ─────────────────────────────────────────────────────────────────────────────
// Setup
// ─────────────────────────────────────────────────────────────────────────────

describe("simple_vault", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.SimpleVault as Program<SimpleVault>;
  const connection = provider.connection;

  // Кошельки участников
  const admin = (provider.wallet as anchor.Wallet).payer;
  const userA = Keypair.generate();
  const userB = Keypair.generate();
  const userC = Keypair.generate();

  // SPL-токен для практики (создаём сами)
  let tokenMint: PublicKey;

  // Токен-аккаунты пользователей
  let userATokenAccount: PublicKey;
  let userBTokenAccount: PublicKey;
  let userCTokenAccount: PublicKey;

  // Share-аккаунты пользователей
  let userAShareAccount: PublicKey;
  let userBShareAccount: PublicKey;
  let userCShareAccount: PublicKey;

  // PDAs
  let vaultStatePDA: PublicKey;
  let vaultTokenAccountPDA: PublicKey;
  let shareMintPDA: PublicKey;
  let vaultPositionPDA: PublicKey;
  let userAPositionPDA: PublicKey;
  let userBPositionPDA: PublicKey;
  let userCPositionPDA: PublicKey;

  // Количество токенов (decimals = 6, как USDC)
  const TOKEN_DECIMALS = 6;
  const DEPOSIT_A = new BN(100 * 10 ** TOKEN_DECIMALS); // 100 токенов
  const DEPOSIT_B = new BN(50 * 10 ** TOKEN_DECIMALS);  //  50 токенов

  // ─── before: airdrop + создание токена ─────────────────────────────────────
  before(async () => {
    console.log("\n=== Setup ===");

    // Финансируем пользователей переводом от admin (devnet airdrop имеет rate limit)
    await fundFromAdmin(provider, admin, userA.publicKey);
    await fundFromAdmin(provider, admin, userB.publicKey);
    await fundFromAdmin(provider, admin, userC.publicKey);

    // Создаём тестовый SPL-токен (admin = mint authority)
    tokenMint = await createMint(
      connection,
      admin,
      admin.publicKey, // mintAuthority
      null,            // freezeAuthority
      TOKEN_DECIMALS
    );
    console.log(`  Token mint: ${tokenMint.toBase58()}`);

    // Создаём токен-аккаунты для пользователей
    userATokenAccount = await createAccount(connection, admin, tokenMint, userA.publicKey);
    userBTokenAccount = await createAccount(connection, admin, tokenMint, userB.publicKey);
    userCTokenAccount = await createAccount(connection, admin, tokenMint, userC.publicKey);

    // Минтим начальные токены пользователям
    await mintTo(connection, admin, tokenMint, userATokenAccount, admin, 1000 * 10 ** TOKEN_DECIMALS);
    await mintTo(connection, admin, tokenMint, userBTokenAccount, admin, 1000 * 10 ** TOKEN_DECIMALS);
    await mintTo(connection, admin, tokenMint, userCTokenAccount, admin, 1000 * 10 ** TOKEN_DECIMALS);

    console.log(`  UserA token balance: 1000`);
    console.log(`  UserB token balance: 1000`);

    // Вычисляем PDAs
    [vaultStatePDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), tokenMint.toBuffer()],
      program.programId
    );
    [vaultTokenAccountPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault_tokens"), tokenMint.toBuffer()],
      program.programId
    );
    [shareMintPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("share_mint"), tokenMint.toBuffer()],
      program.programId
    );
    [vaultPositionPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("clmm_position"), vaultStatePDA.toBuffer()],
      program.programId
    );
    [userAPositionPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_position"), vaultStatePDA.toBuffer(), userA.publicKey.toBuffer()],
      program.programId
    );
    [userBPositionPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_position"), vaultStatePDA.toBuffer(), userB.publicKey.toBuffer()],
      program.programId
    );
    [userCPositionPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_position"), vaultStatePDA.toBuffer(), userC.publicKey.toBuffer()],
      program.programId
    );

    console.log(`  Vault PDA:        ${vaultStatePDA.toBase58()}`);
    console.log(`  Vault tokens PDA: ${vaultTokenAccountPDA.toBase58()}`);
    console.log(`  Share mint PDA:   ${shareMintPDA.toBase58()}`);

    // Создаём share-аккаунты для пользователей
    // (после initialize_vault, когда share_mint уже создан в chain)
  });

  // ─── 1. initialize_vault ───────────────────────────────────────────────────
  it("initialize_vault: создаёт vault PDA, token account и share mint", async () => {
    const tx = await program.methods
      .initializeVault()
      .accountsPartial({
        vaultState: vaultStatePDA,
        vaultTokenAccount: vaultTokenAccountPDA,
        shareMint: shareMintPDA,
        tokenMint: tokenMint,
        admin: admin.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .signers([admin])
      .rpc();

    console.log(`\n  initialize_vault tx: ${tx}`);

    // Проверяем vault state
    const vault = await program.account.vaultState.fetch(vaultStatePDA);
    assert.equal(vault.admin.toBase58(), admin.publicKey.toBase58());
    assert.equal(vault.tokenMint.toBase58(), tokenMint.toBase58());
    assert.equal(vault.totalTokens.toString(), "0");
    assert.equal(vault.totalShares.toString(), "0");

    // Теперь создаём share-аккаунты пользователей (share_mint уже существует)
    userAShareAccount = await createAccount(connection, admin, shareMintPDA, userA.publicKey);
    userBShareAccount = await createAccount(connection, admin, shareMintPDA, userB.publicKey);
    userCShareAccount = await createAccount(connection, admin, shareMintPDA, userC.publicKey);

    console.log(`  ✓ VaultState.totalTokens = 0, totalShares = 0`);
  });

  // ─── 2. User cards ────────────────────────────────────────────────────────
  it("initialize_user_position: создаёт отдельную карточку PDA для каждого пользователя", async () => {
    for (const [user, positionPDA] of [
      [userA, userAPositionPDA],
      [userB, userBPositionPDA],
      [userC, userCPositionPDA],
    ] as const) {
      await program.methods
        .initializeUserPosition()
        .accountsPartial({
          vaultState: vaultStatePDA,
          userPosition: positionPDA,
          user: user.publicKey,
          systemProgram: SystemProgram.programId,
        })
        .signers([user])
        .rpc();

      const position = await program.account.userPosition.fetch(positionPDA);
      assert.equal(position.vault.toBase58(), vaultStatePDA.toBase58());
      assert.equal(position.user.toBase58(), user.publicKey.toBase58());
      assert.equal(position.depositedAmount.toString(), "0");
    }
    assert.notEqual(userAPositionPDA.toBase58(), userBPositionPDA.toBase58());
    console.log("  ✓ Three users have separate cards with zero deposited amount");
  });

  it("rejects a zero deposit without changing balances or accounting", async () => {
    let failure: any;
    try {
      await program.methods.deposit(new BN(0)).accountsPartial({
        vaultState: vaultStatePDA, vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA, shareMint: shareMintPDA,
        userTokenAccount: userATokenAccount, userShareAccount: userAShareAccount,
        userPosition: userAPositionPDA, user: userA.publicKey, tokenProgram: TOKEN_PROGRAM_ID,
      }).signers([userA]).rpc();
    } catch (error) { failure = error; }
    assert.equal(failure?.error?.errorCode?.code, "ZeroAmount");
    assert.equal((await tokenBalance(connection, userATokenAccount)).toString(), "1000000000");
    assert.equal((await tokenBalance(connection, vaultTokenAccountPDA)).toString(), "0");
    assert.equal((await tokenBalance(connection, userAShareAccount)).toString(), "0");
  });

  it("rejects another wallet's token account as the deposit source", async () => {
    let failure: any;
    try {
      await program.methods.deposit(new BN(1)).accountsPartial({
        vaultState: vaultStatePDA, vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA, shareMint: shareMintPDA,
        userTokenAccount: userBTokenAccount, userShareAccount: userAShareAccount,
        userPosition: userAPositionPDA, user: userA.publicKey, tokenProgram: TOKEN_PROGRAM_ID,
      }).signers([userA]).rpc();
    } catch (error) { failure = error; }
    assert.equal(failure?.error?.errorCode?.code, "ConstraintTokenOwner");
    assert.equal((await tokenBalance(connection, vaultTokenAccountPDA)).toString(), "0");
    assert.equal((await tokenBalance(connection, userAShareAccount)).toString(), "0");
  });

  // ─── 3. UserA deposit 100 ──────────────────────────────────────────────────
  it("deposit: UserA вносит 100 токенов → получает 100 shares (1:1 первый депозит)", async () => {
    const balanceBefore = await tokenBalance(connection, userATokenAccount);

    const tx = await program.methods
      .deposit(DEPOSIT_A)
      .accountsPartial({
        vaultState: vaultStatePDA,
        vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA,
        shareMint: shareMintPDA,
        userTokenAccount: userATokenAccount,
        userShareAccount: userAShareAccount,
        userPosition: userAPositionPDA,
        user: userA.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userA])
      .rpc();

    console.log(`\n  UserA deposit tx: ${tx}`);

    const balanceAfter = await tokenBalance(connection, userATokenAccount);
    const sharesAfter = await tokenBalance(connection, userAShareAccount);
    const vault = await program.account.vaultState.fetch(vaultStatePDA);

    console.log(`  Token balance: ${balanceBefore} → ${balanceAfter} (−${DEPOSIT_A})`);
    console.log(`  Shares received: ${sharesAfter}`);
    console.log(`  Vault: tokens=${vault.totalTokens}, shares=${vault.totalShares}`);

    // Первый депозит: shares = tokens (1:1)
    assert.equal(sharesAfter.toString(), DEPOSIT_A.toString());
    assert.equal(vault.totalTokens.toString(), DEPOSIT_A.toString());
    assert.equal(vault.totalShares.toString(), DEPOSIT_A.toString());
    assert.equal(balanceBefore - balanceAfter, BigInt(DEPOSIT_A.toString()));
    const position = await program.account.userPosition.fetch(userAPositionPDA);
    assert.equal(position.depositedAmount.toString(), DEPOSIT_A.toString());

    console.log(`  ✓ shares = tokens (первый депозит 1:1)`);
  });

  // ─── 4. UserB deposit 50 ───────────────────────────────────────────────────
  it("deposit: UserB вносит 50 токенов → получает 50 shares (соотношение сохраняется)", async () => {
    const tx = await program.methods
      .deposit(DEPOSIT_B)
      .accountsPartial({
        vaultState: vaultStatePDA,
        vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA,
        shareMint: shareMintPDA,
        userTokenAccount: userBTokenAccount,
        userShareAccount: userBShareAccount,
        userPosition: userBPositionPDA,
        user: userB.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userB])
      .rpc();

    console.log(`\n  UserB deposit tx: ${tx}`);

    const vaultBal = await tokenBalance(connection, vaultTokenAccountPDA);
    const sharesBofB = await tokenBalance(connection, userBShareAccount);
    const vault = await program.account.vaultState.fetch(vaultStatePDA);

    console.log(`  UserB shares: ${sharesBofB}`);
    console.log(`  Vault tokens in account: ${vaultBal}`);
    console.log(`  Vault state: tokens=${vault.totalTokens}, shares=${vault.totalShares}`);

    // При 1:1 соотношении 50 токенов = 50 shares
    assert.equal(sharesBofB.toString(), DEPOSIT_B.toString());
    assert.equal(vault.totalTokens.toString(), DEPOSIT_A.add(DEPOSIT_B).toString());
    assert.equal(vault.totalShares.toString(), DEPOSIT_A.add(DEPOSIT_B).toString());
    const positionB = await program.account.userPosition.fetch(userBPositionPDA);
    assert.equal(positionB.depositedAmount.toString(), DEPOSIT_B.toString());

    // UserA владеет 100/150 = 66.7% vault, UserB — 50/150 = 33.3%
    const sharesA = await tokenBalance(connection, userAShareAccount);
    const total = BigInt(vault.totalShares.toString());
    console.log(
      `  UserA доля: ${Number(sharesA) / Number(total) * 100}%  ` +
      `UserB доля: ${Number(sharesBofB) / Number(total) * 100}%`
    );
    console.log(`  ✓ Доли корректны: A=${sharesA}, B=${sharesBofB}, total=${total}`);
  });

  // ─── 5. UserA withdraw половина shares ─────────────────────────────────────
  it("withdraw: UserA выводит 50 shares → получает 50 токенов обратно", async () => {
    const sharesA = await tokenBalance(connection, userAShareAccount);
    const halfShares = new BN(sharesA.toString()).divn(2);

    const tokensBefore = await tokenBalance(connection, userATokenAccount);

    const tx = await program.methods
      .withdraw(halfShares)
      .accountsPartial({
        vaultState: vaultStatePDA,
        vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA,
        shareMint: shareMintPDA,
        userTokenAccount: userATokenAccount,
        userShareAccount: userAShareAccount,
        user: userA.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userA])
      .rpc();

    console.log(`\n  UserA withdraw tx: ${tx}`);

    const sharesAAfter = await tokenBalance(connection, userAShareAccount);
    const tokensAfter = await tokenBalance(connection, userATokenAccount);
    const vault = await program.account.vaultState.fetch(vaultStatePDA);

    const tokensReceived = tokensAfter - tokensBefore;
    console.log(`  Shares сожжено: ${halfShares} (осталось ${sharesAAfter})`);
    console.log(`  Токены получены: +${tokensReceived}`);
    console.log(`  Vault state: tokens=${vault.totalTokens}, shares=${vault.totalShares}`);

    // UserA вывел 50 из 150 tokens = 50 токенов
    assert.equal(tokensReceived.toString(), halfShares.toString());
    assert.equal(sharesAAfter.toString(), halfShares.toString()); // осталось 50 shares

    console.log(`  ✓ Вывод корректен: получено ${tokensReceived} токенов за ${halfShares} shares`);
  });

  it("uses the observed vault balance when a third party donates tokens", async () => {
    // A direct SPL transfer does not call the program and therefore leaves its
    // cached totals unchanged. Share pricing must still include the donated value.
    const donation = new BN(100 * 10 ** TOKEN_DECIMALS);
    const transfer = new Transaction().add(createTransferInstruction(
      userCTokenAccount, vaultTokenAccountPDA, userC.publicKey, BigInt(donation.toString()),
    ));
    await provider.sendAndConfirm(transfer, [userC]);

    await program.methods.deposit(new BN(25 * 10 ** TOKEN_DECIMALS)).accountsPartial({
      vaultState: vaultStatePDA, vaultPosition: vaultPositionPDA,
      vaultTokenAccount: vaultTokenAccountPDA, shareMint: shareMintPDA,
      userTokenAccount: userCTokenAccount, userShareAccount: userCShareAccount,
      userPosition: userCPositionPDA, user: userC.publicKey, tokenProgram: TOKEN_PROGRAM_ID,
    }).signers([userC]).rpc();

    const sharesC = await tokenBalance(connection, userCShareAccount);
    const vault = await program.account.vaultState.fetch(vaultStatePDA);
    assert.equal(sharesC.toString(), "12500000");
    assert.equal(vault.totalTokens.toString(), "225000000");
    assert.equal(vault.totalShares.toString(), "112500000");
    assert.equal((await tokenBalance(connection, vaultTokenAccountPDA)).toString(), vault.totalTokens.toString());
  });

  it("rejects zero and over-balance withdrawals before burning shares", async () => {
    const sharesBefore = await tokenBalance(connection, userAShareAccount);
    const vaultBefore = await tokenBalance(connection, vaultTokenAccountPDA);
    for (const [requested, expectedCode] of [
      [new BN(0), "ZeroAmount"],
      [new BN(sharesBefore.toString()).addn(1), "InsufficientShares"],
    ] as const) {
      let failure: any;
      try {
        await program.methods.withdraw(requested).accountsPartial({
          vaultState: vaultStatePDA, vaultPosition: vaultPositionPDA,
          vaultTokenAccount: vaultTokenAccountPDA, shareMint: shareMintPDA,
          userTokenAccount: userATokenAccount, userShareAccount: userAShareAccount,
          user: userA.publicKey, tokenProgram: TOKEN_PROGRAM_ID,
        }).signers([userA]).rpc();
      } catch (error) { failure = error; }
      assert.equal(failure?.error?.errorCode?.code, expectedCode);
    }
    assert.equal((await tokenBalance(connection, userAShareAccount)).toString(), sharesBefore.toString());
    assert.equal((await tokenBalance(connection, vaultTokenAccountPDA)).toString(), vaultBefore.toString());
  });

  // ─── 6. Three-user lifecycle ───────────────────────────────────────────────
  it("три пользователя вносят средства и полностью выходят без остатка в vault", async () => {
    const DEPOSIT_C = new BN(25 * 10 ** TOKEN_DECIMALS);
    await program.methods
      .deposit(DEPOSIT_C)
      .accountsPartial({
        vaultState: vaultStatePDA,
        vaultPosition: vaultPositionPDA,
        vaultTokenAccount: vaultTokenAccountPDA,
        shareMint: shareMintPDA,
        userTokenAccount: userCTokenAccount,
        userShareAccount: userCShareAccount,
        userPosition: userCPositionPDA,
        user: userC.publicKey,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userC])
      .rpc();

    const actors = [
      { user: userA, token: userATokenAccount, shares: userAShareAccount, position: userAPositionPDA },
      { user: userB, token: userBTokenAccount, shares: userBShareAccount, position: userBPositionPDA },
      { user: userC, token: userCTokenAccount, shares: userCShareAccount, position: userCPositionPDA },
    ];

    for (const actor of actors) {
      const shares = await tokenBalance(connection, actor.shares);
      if (shares === BigInt(0)) continue;
      await program.methods
        .withdraw(new BN(shares.toString()))
        .accountsPartial({
          vaultState: vaultStatePDA,
          vaultPosition: vaultPositionPDA,
          vaultTokenAccount: vaultTokenAccountPDA,
          shareMint: shareMintPDA,
          userTokenAccount: actor.token,
          userShareAccount: actor.shares,
          user: actor.user.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([actor.user])
        .rpc();
    }

    const vault = await program.account.vaultState.fetch(vaultStatePDA);
    assert.equal(vault.totalTokens.toString(), "0");
    assert.equal(vault.totalShares.toString(), "0");
    assert.equal((await tokenBalance(connection, vaultTokenAccountPDA)).toString(), "0");
    for (const actor of actors) {
      assert.equal((await tokenBalance(connection, actor.shares)).toString(), "0");
    }
  });

  // ─── 7. Final accounting check ─────────────────────────────────────────────
  it("per-user cards retain cumulative deposits after withdrawal", async () => {
    const sharesA = await tokenBalance(connection, userAShareAccount);
    const sharesB = await tokenBalance(connection, userBShareAccount);
    const vault = await program.account.vaultState.fetch(vaultStatePDA);
    const vaultBal = await tokenBalance(connection, vaultTokenAccountPDA);
    assert.equal(sharesA.toString(), "0");
    assert.equal(sharesB.toString(), "0");
    assert.equal(vault.totalTokens.toString(), "0");
    assert.equal(vault.totalShares.toString(), "0");
    assert.equal(vaultBal.toString(), "0");
    assert.equal(
      (await program.account.userPosition.fetch(userAPositionPDA)).depositedAmount.toString(),
      DEPOSIT_A.toString(),
    );
    assert.equal(
      (await program.account.userPosition.fetch(userBPositionPDA)).depositedAmount.toString(),
      DEPOSIT_B.toString(),
    );
    assert.equal(
      (await program.account.userPosition.fetch(userCPositionPDA)).depositedAmount.toString(),
      (50 * 10 ** TOKEN_DECIMALS).toString(),
    );
  });
});
