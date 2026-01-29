use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]

pub struct Escrow{
    pub seed: u64,
    pub maker: Pubkey,
    
}