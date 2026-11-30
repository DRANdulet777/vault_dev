pub mod close_position;
pub mod open_position;
pub mod secondary_token;
pub mod swap;

pub use close_position::CloseRaydiumPosition;
pub use open_position::OpenRaydiumPosition;
pub use secondary_token::{FundSecondaryVault, InitializeSecondaryVault};
pub use swap::SwapRaydium;

// Anchor's #[program] macro resolves generated client-account modules from the crate root.
pub(crate) use close_position::__client_accounts_close_raydium_position;
pub(crate) use open_position::__client_accounts_open_raydium_position;
pub(crate) use secondary_token::__client_accounts_fund_secondary_vault;
pub(crate) use secondary_token::__client_accounts_initialize_secondary_vault;
pub(crate) use swap::__client_accounts_swap_raydium;
