use anchor_lang::prelude::*;
use anchor_spl::memo::Memo;
use anchor_spl::token::Token;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use raydium_clmm_cpi::{
    cpi,
    states::{AmmConfig, ObservationState, PoolState},
};

use crate::{VaultError, VaultState};

pub fn calculate_min_amount_out(expected_amount_out: u64, slippage_bps: u16) -> Result<u64> {
    require!(slippage_bps <= 10_000, VaultError::InvalidSlippage);
    let min_amount_out = (expected_amount_out as u128)
        .checked_mul(10_000u128 - slippage_bps as u128)
        .and_then(|n| n.checked_div(10_000))
        .and_then(|n| u64::try_from(n).ok())
        .ok_or(VaultError::MathOverflow)?;
    require!(min_amount_out > 0, VaultError::WithdrawTooSmall);
    Ok(min_amount_out)
}

#[derive(Accounts)]
pub struct SwapRaydium<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
        constraint = vault_state.admin == admin.key() @ VaultError::Unauthorized,
    )]
    pub vault_state: Account<'info, VaultState>,

    #[account(
        mut,
        seeds = [b"vault_tokens", vault_state.token_mint.as_ref()],
        bump,
        token::mint = vault_state.token_mint,
        token::authority = vault_state,
    )]
    pub vault_base_token_account: Account<'info, anchor_spl::token::TokenAccount>,

    pub secondary_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = secondary_mint,
        associated_token::authority = vault_state,
        associated_token::token_program = secondary_token_program,
    )]
    pub vault_secondary_token_account: InterfaceAccount<'info, TokenAccount>,

    pub secondary_token_program: Interface<'info, TokenInterface>,

    #[account(mut)]
    pub pool_state: AccountLoader<'info, PoolState>,

    #[account(address = pool_state.load()?.amm_config)]
    pub amm_config: Box<Account<'info, AmmConfig>>,

    #[account(mut, address = pool_state.load()?.observation_key)]
    pub observation_state: AccountLoader<'info, ObservationState>,

    #[account(mut)]
    pub pool_vault_0: InterfaceAccount<'info, TokenAccount>,

    #[account(mut)]
    pub pool_vault_1: InterfaceAccount<'info, TokenAccount>,

    pub base_mint: InterfaceAccount<'info, Mint>,

    pub token_program: Program<'info, Token>,
    pub token_program_2022: Program<'info, Token2022>,
    pub memo_program: Program<'info, Memo>,

    /// CHECK: Fixed to the Devnet Raydium CLMM program by its address constraint.
    #[account(address = raydium_clmm_cpi::id())]
    pub clmm_program: UncheckedAccount<'info>,
}

pub fn handler<'a, 'b, 'c: 'info, 'info>(
    ctx: Context<'a, 'b, 'c, 'info, SwapRaydium<'info>>,
    amount_in: u64,
    expected_amount_out: u64,
    slippage_bps: u16,
    swap_base_to_secondary: bool,
) -> Result<()> {
    require!(amount_in > 0, VaultError::ZeroAmount);
    require!(expected_amount_out > 0, VaultError::ZeroAmount);
    require!(slippage_bps <= 10_000, VaultError::InvalidSlippage);
    require_keys_eq!(ctx.accounts.base_mint.key(), ctx.accounts.vault_state.token_mint);
    require_keys_neq!(ctx.accounts.secondary_mint.key(), ctx.accounts.base_mint.key(), VaultError::InvalidTokenPair);

    let (input_account, output_account, input_mint, output_mint) = if swap_base_to_secondary {
        (
            ctx.accounts.vault_base_token_account.to_account_info(),
            ctx.accounts.vault_secondary_token_account.to_account_info(),
            ctx.accounts.base_mint.to_account_info(),
            ctx.accounts.secondary_mint.to_account_info(),
        )
    } else {
        (
            ctx.accounts.vault_secondary_token_account.to_account_info(),
            ctx.accounts.vault_base_token_account.to_account_info(),
            ctx.accounts.secondary_mint.to_account_info(),
            ctx.accounts.base_mint.to_account_info(),
        )
    };

    require_keys_eq!(
        ctx.accounts.vault_base_token_account.mint,
        ctx.accounts.base_mint.key(),
        VaultError::InvalidTokenPair
    );
    require_keys_eq!(
        ctx.accounts.vault_secondary_token_account.mint,
        ctx.accounts.secondary_mint.key(),
        VaultError::InvalidTokenPair
    );

    let pool = ctx.accounts.pool_state.load()?;
    let base_is_token_0 = pool.token_mint_0 == ctx.accounts.base_mint.key();
    let pair_matches = if base_is_token_0 {
        pool.token_mint_1 == ctx.accounts.secondary_mint.key()
    } else {
        pool.token_mint_0 == ctx.accounts.secondary_mint.key()
            && pool.token_mint_1 == ctx.accounts.base_mint.key()
    };
    require!(pair_matches, VaultError::InvalidTokenPair);

    let input_is_token_0 = if swap_base_to_secondary { base_is_token_0 } else { !base_is_token_0 };
    let (input_pool_vault, output_pool_vault) = if input_is_token_0 {
        (ctx.accounts.pool_vault_0.to_account_info(), ctx.accounts.pool_vault_1.to_account_info())
    } else {
        (ctx.accounts.pool_vault_1.to_account_info(), ctx.accounts.pool_vault_0.to_account_info())
    };
    let expected_pool_vault_0 = pool.token_vault_0;
    let expected_pool_vault_1 = pool.token_vault_1;
    drop(pool);
    require_keys_eq!(ctx.accounts.pool_vault_0.key(), expected_pool_vault_0, VaultError::InvalidPoolAccount);
    require_keys_eq!(ctx.accounts.pool_vault_1.key(), expected_pool_vault_1, VaultError::InvalidPoolAccount);

    let min_amount_out = calculate_min_amount_out(expected_amount_out, slippage_bps)?;

    let token_mint_key = ctx.accounts.vault_state.token_mint;
    let bump = ctx.accounts.vault_state.bump;
    let signer_seeds: &[&[&[u8]]] = &[&[b"vault", token_mint_key.as_ref(), &[bump]]];

    let cpi_accounts = cpi::accounts::SwapSingleV2 {
        payer: ctx.accounts.vault_state.to_account_info(),
        amm_config: ctx.accounts.amm_config.to_account_info(),
        pool_state: ctx.accounts.pool_state.to_account_info(),
        input_token_account: input_account,
        output_token_account: output_account,
        input_vault: input_pool_vault,
        output_vault: output_pool_vault,
        observation_state: ctx.accounts.observation_state.to_account_info(),
        token_program: ctx.accounts.token_program.to_account_info(),
        token_program_2022: ctx.accounts.token_program_2022.to_account_info(),
        memo_program: ctx.accounts.memo_program.to_account_info(),
        input_vault_mint: input_mint,
        output_vault_mint: output_mint,
    };

    let remaining = ctx.remaining_accounts.to_vec();
    let cpi_ctx = CpiContext::new_with_signer(
        ctx.accounts.clmm_program.to_account_info(),
        cpi_accounts,
        signer_seeds,
    )
    .with_remaining_accounts(remaining);

    cpi::swap_v2(cpi_ctx, amount_in, min_amount_out, 0, true)?;
    ctx.accounts.vault_base_token_account.reload()?;
    ctx.accounts.vault_state.total_tokens = ctx.accounts.vault_base_token_account.amount;
    msg!(
        "Raydium swap complete: input={} expected_output={} minimum_output={} slippage_bps={}",
        amount_in,
        expected_amount_out,
        min_amount_out,
        slippage_bps
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::calculate_min_amount_out;

    #[test]
    fn one_percent_slippage_keeps_ninety_nine_percent_of_quote() {
        assert_eq!(calculate_min_amount_out(10_000, 100).unwrap(), 9_900);
    }

    #[test]
    fn zero_slippage_requires_the_full_quote() {
        assert_eq!(calculate_min_amount_out(10_000, 0).unwrap(), 10_000);
    }

    #[test]
    fn slippage_above_one_hundred_percent_is_rejected() {
        assert!(calculate_min_amount_out(10_000, 10_001).is_err());
    }

    #[test]
    fn tiny_quote_that_rounds_minimum_to_zero_is_rejected_by_instruction() {
        assert!(calculate_min_amount_out(1, 10_000).is_err());
    }
}
