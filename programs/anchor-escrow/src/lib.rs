use anchor_lang::prelude::*;

declare_id!("9ensP7G2hgUTwmmi5Gkoo984qpUTd1XTm5rvCzutfasH");

#[program]
pub mod anchor_escrow {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        msg!("Greetings from: {:?}", ctx.program_id);
        Ok(())
    }
}

#[derive(Accounts)]
pub struct Initialize {}
