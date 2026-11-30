use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, MintTo, Token, TokenAccount, Transfer};

pub mod instructions;
use instructions::*;

declare_id!("37PfigNAsLbR5tvELUntMGqXhtaYHufvtrP78ZbD2iW5");

/// Calculate shares against observed SPL balances, not cached counters that
/// may miss unsolicited transfers to the vault's deterministic token account.
fn shares_for_deposit(amount: u64, assets_before: u64, shares_before: u64) -> Result<u64> {
    require!(amount > 0, VaultError::ZeroAmount);
    if shares_before == 0 {
        return Ok(amount);
    }

    require!(assets_before > 0, VaultError::VaultEmpty);
    let shares = (amount as u128)
        .checked_mul(shares_before as u128)
        .and_then(|value| value.checked_div(assets_before as u128))
        .and_then(|value| u64::try_from(value).ok())
        .ok_or(VaultError::MathOverflow)?;
    require!(shares > 0, VaultError::SharesTooSmall);
    Ok(shares)
}

/// Calculate pro-rata output from live token-account and mint values.
fn tokens_for_withdrawal(
    shares: u64,
    assets_before: u64,
    shares_before: u64,
    user_shares: u64,
) -> Result<u64> {
    require!(shares > 0, VaultError::ZeroAmount);
    require!(
        shares <= user_shares && shares <= shares_before,
        VaultError::InsufficientShares
    );
    require!(
        shares_before > 0 && assets_before > 0,
        VaultError::VaultEmpty
    );

    let tokens = (shares as u128)
        .checked_mul(assets_before as u128)
        .and_then(|value| value.checked_div(shares_before as u128))
        .and_then(|value| u64::try_from(value).ok())
        .ok_or(VaultError::MathOverflow)?;
    require!(tokens > 0, VaultError::WithdrawTooSmall);
    Ok(tokens)
}

// ─────────────────────────────────────────────────────────────────────────────
// Program entry points
// ─────────────────────────────────────────────────────────────────────────────

#[program]
pub mod simple_vault {
    use super::*;

    /// Создать vault для конкретного SPL-токена.
    /// Создаёт: VaultState PDA, vault_token_account PDA, share_mint PDA.
    pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
        let vault = &mut ctx.accounts.vault_state;
        vault.admin = ctx.accounts.admin.key();
        vault.token_mint = ctx.accounts.token_mint.key();
        vault.vault_token_account = ctx.accounts.vault_token_account.key();
        vault.share_mint = ctx.accounts.share_mint.key();
        vault.total_tokens = 0;
        vault.total_shares = 0;
        vault.bump = ctx.bumps.vault_state;

        msg!("Vault initialized for mint: {}", vault.token_mint);
        Ok(())
    }

    /// Пользователь вносит `amount` токенов → получает shares.
    ///
    /// First deposit: one raw share unit per raw token unit. Later deposits use
    /// the observed token-account balance and actual share-mint supply.
    /// Создать персональную карточку пользователя (PDA) для данного vault.
    pub fn initialize_user_position(ctx: Context<InitializeUserPosition>) -> Result<()> {
        let position = &mut ctx.accounts.user_position;
        position.vault = ctx.accounts.vault_state.key();
        position.user = ctx.accounts.user.key();
        position.deposited_amount = 0;
        position.bump = ctx.bumps.user_position;
        msg!("User position initialized for: {}", position.user);
        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, VaultError::ZeroAmount);
        require!(
            ctx.accounts.vault_position.data_is_empty(),
            VaultError::PositionActive
        );

        let assets_before = ctx.accounts.vault_token_account.amount;
        let shares_before = ctx.accounts.share_mint.supply;
        let shares = shares_for_deposit(amount, assets_before, shares_before)?;
        let deposited_amount = ctx
            .accounts
            .user_position
            .deposited_amount
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;
        let _assets_after = assets_before
            .checked_add(amount)
            .ok_or(VaultError::MathOverflow)?;
        let _shares_after = shares_before
            .checked_add(shares)
            .ok_or(VaultError::MathOverflow)?;

        // 1. CPI: transfer tokens user → vault_token_account
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.user_token_account.to_account_info(),
                    to: ctx.accounts.vault_token_account.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            amount,
        )?;

        // 2. CPI: mint_to shares → user_share_account
        let token_mint_key = ctx.accounts.vault_state.token_mint;
        let seeds = &[
            b"vault".as_ref(),
            token_mint_key.as_ref(),
            &[ctx.accounts.vault_state.bump],
        ];
        let signer = &[&seeds[..]];

        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.share_mint.to_account_info(),
                    to: ctx.accounts.user_share_account.to_account_info(),
                    authority: ctx.accounts.vault_state.to_account_info(),
                },
                signer,
            ),
            shares,
        )?;

        // Refresh after the token-program CPIs. These observed values also
        // reconcile unsolicited transfers into the deterministic vault account.
        ctx.accounts.vault_token_account.reload()?;
        ctx.accounts.share_mint.reload()?;

        // 3. Keep cached totals equal to the token program's source of truth.
        let vault = &mut ctx.accounts.vault_state;
        vault.total_tokens = ctx.accounts.vault_token_account.amount;
        vault.total_shares = ctx.accounts.share_mint.supply;

        // Preserve a user's lifetime contribution separately from aggregate vault totals.
        let position = &mut ctx.accounts.user_position;
        position.deposited_amount = deposited_amount;

        msg!(
            "Deposit: {} tokens → {} shares (user_deposited={}, total_tokens={}, total_shares={})",
            amount,
            shares,
            position.deposited_amount,
            vault.total_tokens,
            vault.total_shares
        );
        Ok(())
    }

    /// Пользователь сжигает `shares_amount` shares → получает токены обратно.
    ///
    /// Price shares from the actual SPL balance and mint supply, then burn the
    /// user's shares and transfer tokens with the vault PDA as authority.
    pub fn withdraw(ctx: Context<Withdraw>, shares_amount: u64) -> Result<()> {
        require!(shares_amount > 0, VaultError::ZeroAmount);
        require!(
            ctx.accounts.vault_position.data_is_empty(),
            VaultError::PositionActive
        );

        let assets_before = ctx.accounts.vault_token_account.amount;
        let shares_before = ctx.accounts.share_mint.supply;
        let tokens_out = tokens_for_withdrawal(
            shares_amount,
            assets_before,
            shares_before,
            ctx.accounts.user_share_account.amount,
        )?;
        require!(
            tokens_out <= assets_before,
            VaultError::InsufficientVaultLiquidity
        );

        // 1. CPI: burn shares from user_share_account
        let token_mint_key = ctx.accounts.vault_state.token_mint;
        let seeds = &[
            b"vault".as_ref(),
            token_mint_key.as_ref(),
            &[ctx.accounts.vault_state.bump],
        ];
        let signer = &[&seeds[..]];

        token::burn(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Burn {
                    mint: ctx.accounts.share_mint.to_account_info(),
                    from: ctx.accounts.user_share_account.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            shares_amount,
        )?;

        // 2. CPI: transfer tokens vault_token_account → user (подписывает vault PDA)
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.vault_token_account.to_account_info(),
                    to: ctx.accounts.user_token_account.to_account_info(),
                    authority: ctx.accounts.vault_state.to_account_info(),
                },
                signer,
            ),
            tokens_out,
        )?;

        ctx.accounts.vault_token_account.reload()?;
        ctx.accounts.share_mint.reload()?;

        // Reconcile cached counters to the SPL accounts after both CPIs.
        let vault = &mut ctx.accounts.vault_state;
        vault.total_tokens = ctx.accounts.vault_token_account.amount;
        vault.total_shares = ctx.accounts.share_mint.supply;

        msg!(
            "Withdraw: {} shares → {} tokens (total_tokens={}, total_shares={})",
            shares_amount,
            tokens_out,
            vault.total_tokens,
            vault.total_shares
        );
        Ok(())
    }

    /// Create the Vault's associated token account for a second SPL/Token-2022 mint.
    pub fn initialize_secondary_vault(ctx: Context<InitializeSecondaryVault>) -> Result<()> {
        instructions::secondary_token::initialize_handler(ctx)
    }

    /// Admin-only funding path for the second token held for swaps and CLMM positions.
    pub fn fund_secondary_vault(ctx: Context<FundSecondaryVault>, amount: u64) -> Result<()> {
        instructions::secondary_token::fund_handler(ctx, amount)
    }

    /// Swap the base vault token for its configured secondary token through Raydium CLMM.
    /// `expected_amount_out` must be quoted from current pool state by the client.
    pub fn swap_raydium<'a, 'b, 'c: 'info, 'info>(
        ctx: Context<'a, 'b, 'c, 'info, SwapRaydium<'info>>,
        amount_in: u64,
        expected_amount_out: u64,
        slippage_bps: u16,
        swap_base_to_secondary: bool,
    ) -> Result<()> {
        instructions::swap::handler(
            ctx,
            amount_in,
            expected_amount_out,
            slippage_bps,
            swap_base_to_secondary,
        )
    }

    /// Collect the accrued CLMM fees to both vault token accounts without removing liquidity.
    pub fn collect_raydium_fees<'a, 'b, 'c: 'info, 'info>(
        ctx: Context<'a, 'b, 'c, 'info, CloseRaydiumPosition<'info>>,
    ) -> Result<()> {
        instructions::close_position::collect_fees(ctx)
    }

    /// Закрыть позицию в Raydium CLMM через CPI.
    /// Выводит всю ликвидность обратно в vault, сжигает position NFT.
    pub fn close_raydium_position<'a, 'b, 'c: 'info, 'info>(
        ctx: Context<'a, 'b, 'c, 'info, CloseRaydiumPosition<'info>>,
        amount_0_min: u64,
        amount_1_min: u64,
    ) -> Result<()> {
        instructions::close_position::handler(ctx, amount_0_min, amount_1_min)
    }

    /// Открыть позицию в Raydium CLMM через CPI.
    /// Vault PDA = владелец NFT позиции.
    /// Токены берутся из vault_token_account (MyToken) + vault_wsol_account (wSOL).
    pub fn open_raydium_position<'a, 'b, 'c: 'info, 'info>(
        ctx: Context<'a, 'b, 'c, 'info, OpenRaydiumPosition<'info>>,
        tick_lower_index: i32,
        tick_upper_index: i32,
        tick_array_lower_start_index: i32,
        tick_array_upper_start_index: i32,
        liquidity: u128,
        amount_0_max: u64,
        amount_1_max: u64,
        base_on_token_0: bool,
    ) -> Result<()> {
        instructions::open_position::handler(
            ctx,
            tick_lower_index,
            tick_upper_index,
            tick_array_lower_start_index,
            tick_array_upper_start_index,
            liquidity,
            amount_0_max,
            amount_1_max,
            base_on_token_0,
        )
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Accounts
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    /// VaultState PDA — seeds: ["vault", token_mint]
    #[account(
        init,
        payer = admin,
        space = VaultState::LEN,
        seeds = [b"vault", token_mint.key().as_ref()],
        bump,
    )]
    pub vault_state: Account<'info, VaultState>,

    /// Token account, принадлежащий vault PDA — хранит депозиты пользователей
    #[account(
        init,
        payer = admin,
        token::mint = token_mint,
        token::authority = vault_state,
        seeds = [b"vault_tokens", token_mint.key().as_ref()],
        bump,
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    /// Mint для shares — выпускается vault PDA
    #[account(
        init,
        payer = admin,
        mint::decimals = token_mint.decimals,
        mint::authority = vault_state,
        seeds = [b"share_mint", token_mint.key().as_ref()],
        bump,
    )]
    pub share_mint: Account<'info, Mint>,

    /// SPL-токен, который принимает vault (например, USDC или тестовый токен)
    pub token_mint: Account<'info, Mint>,

    #[account(mut)]
    pub admin: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct InitializeUserPosition<'info> {
    /// Vault должен быть существующим и соответствовать mint.
    #[account(
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
    )]
    pub vault_state: Account<'info, VaultState>,

    /// Персональная карточка: уникальна для пользователя в рамках vault.
    #[account(
        init,
        payer = user,
        space = UserPosition::LEN,
        seeds = [b"user_position", vault_state.key().as_ref(), user.key().as_ref()],
        bump,
    )]
    pub user_position: Account<'info, UserPosition>,

    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(
        mut,
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
    )]
    pub vault_state: Account<'info, VaultState>,

    /// Deposits are paused while the share price cannot be derived from liquid base assets.
    /// CHECK: Seeds bind the active-position marker to this vault.
    #[account(seeds = [b"clmm_position", vault_state.key().as_ref()], bump)]
    pub vault_position: UncheckedAccount<'info>,

    /// Vault token account — принимает токены
    #[account(
        mut,
        seeds = [b"vault_tokens", vault_state.token_mint.as_ref()],
        bump,
        token::mint = vault_state.token_mint,
        token::authority = vault_state,
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    /// Share mint — vault чеканит shares
    #[account(
        mut,
        seeds = [b"share_mint", vault_state.token_mint.as_ref()],
        bump,
        mint::authority = vault_state,
    )]
    pub share_mint: Account<'info, Mint>,

    /// Токен-аккаунт пользователя (источник токенов)
    #[account(
        mut,
        token::mint = vault_state.token_mint,
        token::authority = user,
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    /// Share-аккаунт пользователя (получает shares)
    #[account(
        mut,
        token::mint = share_mint,
        token::authority = user,
    )]
    pub user_share_account: Account<'info, TokenAccount>,

    /// Per-user card is constrained to this vault and signer, preventing cross-user updates.
    #[account(
        mut,
        seeds = [b"user_position", vault_state.key().as_ref(), user.key().as_ref()],
        bump = user_position.bump,
        constraint = user_position.vault == vault_state.key() @ VaultError::Unauthorized,
        constraint = user_position.user == user.key() @ VaultError::Unauthorized,
    )]
    pub user_position: Account<'info, UserPosition>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    #[account(
        mut,
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
    )]
    pub vault_state: Account<'info, VaultState>,

    /// The deterministic active-position PDA must be uninitialized before withdrawals.
    /// CHECK: Seeds bind this account to the vault; an empty account means no active position.
    #[account(seeds = [b"clmm_position", vault_state.key().as_ref()], bump)]
    pub vault_position: UncheckedAccount<'info>,

    /// Vault token account — отправляет токены пользователю
    #[account(
        mut,
        seeds = [b"vault_tokens", vault_state.token_mint.as_ref()],
        bump,
        token::mint = vault_state.token_mint,
        token::authority = vault_state,
    )]
    pub vault_token_account: Account<'info, TokenAccount>,

    /// Share mint — сжигает shares
    #[account(
        mut,
        seeds = [b"share_mint", vault_state.token_mint.as_ref()],
        bump,
        mint::authority = vault_state,
    )]
    pub share_mint: Account<'info, Mint>,

    /// Токен-аккаунт пользователя (получает токены)
    #[account(
        mut,
        token::mint = vault_state.token_mint,
        token::authority = user,
    )]
    pub user_token_account: Account<'info, TokenAccount>,

    /// Share-аккаунт пользователя (источник shares для сжигания)
    #[account(
        mut,
        token::mint = share_mint,
        token::authority = user,
    )]
    pub user_share_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
}

// ─────────────────────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────────────────────

#[account]
#[derive(Default)]
pub struct VaultState {
    pub admin: Pubkey,               // 32
    pub token_mint: Pubkey,          // 32  — SPL-токен принимаемый vault'ом
    pub vault_token_account: Pubkey, // 32  — PDA хранящий токены
    pub share_mint: Pubkey,          // 32  — mint для shares
    pub total_tokens: u64,           // 8   — всего токенов в vault
    pub total_shares: u64,           // 8   — всего выпущенных shares
    pub bump: u8,                    // 1   — bump vault PDA
}

impl VaultState {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 32 + 8 + 8 + 1;
}

#[account]
pub struct UserPosition {
    pub vault: Pubkey,         // 32 — vault, к которому относится карточка
    pub user: Pubkey,          // 32 — владелец карточки
    pub deposited_amount: u64, // 8 — совокупные исторические депозиты пользователя
    pub bump: u8,              // 1 — bump PDA
}

impl UserPosition {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 1;
}

#[account]
pub struct VaultClmmPosition {
    pub vault: Pubkey,
    pub pool: Pubkey,
    pub nft_mint: Pubkey,
    pub tick_lower: i32,
    pub tick_upper: i32,
    pub bump: u8,
}

impl VaultClmmPosition {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 4 + 4 + 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

#[error_code]
pub enum VaultError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Shares would be zero — deposit too small")]
    SharesTooSmall,
    #[msg("Withdraw amount too small")]
    WithdrawTooSmall,
    #[msg("Vault is empty")]
    VaultEmpty,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Unauthorized: only admin can call this")]
    Unauthorized,
    #[msg("tick_lower must be less than tick_upper")]
    InvalidTickRange,
    #[msg("The pool must contain exactly the vault's base and secondary token mints")]
    InvalidTokenPair,
    #[msg("Slippage must be at most 10,000 basis points")]
    InvalidSlippage,
    #[msg("A Raydium pool account does not match the loaded pool")]
    InvalidPoolAccount,
    #[msg("Position NFT does not match the Vault's recorded active position")]
    InvalidPosition,
    #[msg("Withdrawals are disabled while the Vault has an active CLMM position")]
    PositionActive,
    #[msg("The signer does not hold enough shares for this withdrawal")]
    InsufficientShares,
    #[msg("The vault token account does not have the calculated withdrawal amount")]
    InsufficientVaultLiquidity,
}

#[cfg(test)]
mod vault_math_tests {
    use super::*;

    #[test]
    fn first_deposit_mints_one_raw_share_per_raw_token() {
        assert_eq!(shares_for_deposit(25, 0, 0).unwrap(), 25);
    }

    #[test]
    fn deposit_uses_observed_assets_after_yield_or_donation() {
        // 1,000 shares back 1,100 tokens; a 110-token deposit gets 100 shares.
        assert_eq!(shares_for_deposit(110, 1_100, 1_000).unwrap(), 100);
    }

    #[test]
    fn deposit_rejects_zero_and_share_dust() {
        assert!(shares_for_deposit(0, 1_000, 1_000).is_err());
        assert!(shares_for_deposit(1, 1_000_000, 1).is_err());
    }

    #[test]
    fn withdrawal_is_pro_rata_and_last_share_gets_rounding_remainder() {
        assert_eq!(tokens_for_withdrawal(3, 10, 6, 3).unwrap(), 5);
        assert_eq!(tokens_for_withdrawal(1, 10, 3, 1).unwrap(), 3);
        assert_eq!(tokens_for_withdrawal(3, 10, 3, 3).unwrap(), 10);
    }

    #[test]
    fn withdrawal_rejects_zero_insufficient_shares_and_empty_backing() {
        assert!(tokens_for_withdrawal(0, 10, 10, 10).is_err());
        assert!(tokens_for_withdrawal(11, 10, 10, 11).is_err());
        assert!(tokens_for_withdrawal(2, 10, 10, 1).is_err());
        assert!(tokens_for_withdrawal(1, 0, 10, 1).is_err());
    }
}
