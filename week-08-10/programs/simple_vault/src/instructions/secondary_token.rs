use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{VaultError, VaultState};

#[derive(Accounts)]
pub struct InitializeSecondaryVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
        constraint = vault_state.admin == admin.key() @ VaultError::Unauthorized,
    )]
    pub vault_state: Account<'info, VaultState>,

    pub secondary_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init_if_needed,
        payer = admin,
        associated_token::mint = secondary_mint,
        associated_token::authority = vault_state,
        associated_token::token_program = token_program,
    )]
    pub vault_secondary_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn initialize_handler(ctx: Context<InitializeSecondaryVault>) -> Result<()> {
    require_keys_neq!(
        ctx.accounts.secondary_mint.key(),
        ctx.accounts.vault_state.token_mint,
        VaultError::InvalidTokenPair
    );
    msg!("Secondary token vault ready: {}", ctx.accounts.vault_secondary_token_account.key());
    Ok(())
}

#[derive(Accounts)]
pub struct FundSecondaryVault<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [b"vault", vault_state.token_mint.as_ref()],
        bump = vault_state.bump,
        constraint = vault_state.admin == admin.key() @ VaultError::Unauthorized,
    )]
    pub vault_state: Account<'info, VaultState>,

    pub secondary_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = secondary_mint,
        associated_token::authority = vault_state,
        associated_token::token_program = token_program,
    )]
    pub vault_secondary_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = secondary_mint,
        token::authority = admin,
        token::token_program = token_program,
    )]
    pub admin_token_account: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

pub fn fund_handler(ctx: Context<FundSecondaryVault>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::ZeroAmount);
    token_interface::transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            TransferChecked {
                from: ctx.accounts.admin_token_account.to_account_info(),
                mint: ctx.accounts.secondary_mint.to_account_info(),
                to: ctx.accounts.vault_secondary_token_account.to_account_info(),
                authority: ctx.accounts.admin.to_account_info(),
            },
        ),
        amount,
        ctx.accounts.secondary_mint.decimals,
    )?;
    msg!("Funded secondary vault with {} base units", amount);
    Ok(())
}
