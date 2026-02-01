import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { AnchorEscrow } from "../target/types/anchor_escrow";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  getAssociatedTokenAddress,
  getAccount,
} from "@solana/spl-token";
import assert from "assert";

describe("anchor-escrow", () => {
  // Configure the client to use the local cluster
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.AnchorEscrow as Program<AnchorEscrow>;

  // Test accounts
  let maker: Keypair;
  let taker: Keypair;
  let mintA: PublicKey;
  let mintB: PublicKey;
  let makerAtaA: PublicKey;
  let makerAtaB: PublicKey;
  let takerAtaA: PublicKey;
  let takerAtaB: PublicKey;

  // Escrow parameters
  const seed = new anchor.BN(Date.now());
  const depositAmount = new anchor.BN(1_000_000); // 1 token with 6 decimals
  const receiveAmount = new anchor.BN(2_000_000); // 2 tokens with 6 decimals

  before(async () => {
    // Create maker and taker keypairs
    maker = Keypair.generate();
    taker = Keypair.generate();

    // Airdrop SOL to maker and taker
    const makerAirdrop = await provider.connection.requestAirdrop(
      maker.publicKey,
      10 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(makerAirdrop);

    const takerAirdrop = await provider.connection.requestAirdrop(
      taker.publicKey,
      10 * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(takerAirdrop);

    // Create mints
    mintA = await createMint(
      provider.connection,
      maker,
      maker.publicKey,
      null,
      6
    );

    mintB = await createMint(
      provider.connection,
      taker,
      taker.publicKey,
      null,
      6
    );

    // Create token accounts
    makerAtaA = await createAssociatedTokenAccount(
      provider.connection,
      maker,
      mintA,
      maker.publicKey
    );

    takerAtaB = await createAssociatedTokenAccount(
      provider.connection,
      taker,
      mintB,
      taker.publicKey
    );

    // Mint tokens to maker and taker
    await mintTo(
      provider.connection,
      maker,
      mintA,
      makerAtaA,
      maker,
      10_000_000 // 10 tokens
    );

    await mintTo(
      provider.connection,
      taker,
      mintB,
      takerAtaB,
      taker,
      10_000_000 // 10 tokens
    );

    console.log("Setup complete!");
    console.log("Maker:", maker.publicKey.toString());
    console.log("Taker:", taker.publicKey.toString());
    console.log("Mint A:", mintA.toString());
    console.log("Mint B:", mintB.toString());
  });

  it("Makes an escrow offer", async () => {
    // Derive escrow PDA
    const [escrowPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("escrow"),
        maker.publicKey.toBuffer(),
        seed.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    // Derive vault ATA
    const vault = await getAssociatedTokenAddress(mintA, escrowPda, true);

    // Get maker's token balance before
    const makerBalanceBefore = await getAccount(provider.connection, makerAtaA);
    console.log("Maker balance before:", makerBalanceBefore.amount.toString());

    // Make the escrow
    const tx = await program.methods
      .make(seed, depositAmount, receiveAmount)
      .accountsPartial({
        maker: maker.publicKey,
        mintA: mintA,
        mintB: mintB,
        makerAtaA: makerAtaA,
        escrow: escrowPda,
        vault: vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([maker])
      .rpc();

    console.log("Make escrow tx:", tx);

    // Verify escrow account
    const escrowAccount = await program.account.escrow.fetch(escrowPda);
    assert.ok(escrowAccount.maker.equals(maker.publicKey));
    assert.ok(escrowAccount.mintA.equals(mintA));
    assert.ok(escrowAccount.mintB.equals(mintB));
    assert.equal(escrowAccount.receive.toString(), receiveAmount.toString());
    assert.equal(escrowAccount.seed.toString(), seed.toString());

    // Verify vault has tokens
    const vaultAccount = await getAccount(provider.connection, vault);
    assert.equal(vaultAccount.amount.toString(), depositAmount.toString());

    // Verify maker's balance decreased
    const makerBalanceAfter = await getAccount(provider.connection, makerAtaA);
    console.log("Maker balance after:", makerBalanceAfter.amount.toString());
    assert.equal(
      BigInt(makerBalanceBefore.amount) - BigInt(makerBalanceAfter.amount),
      BigInt(depositAmount.toString())
    );

    console.log("✅ Make escrow test passed!");
  });

  it("Takes an escrow offer", async () => {
    // Derive escrow PDA
    const [escrowPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("escrow"),
        maker.publicKey.toBuffer(),
        seed.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    // Derive vault ATA
    const vault = await getAssociatedTokenAddress(mintA, escrowPda, true);

    // Create/get taker's token account for mint A (to receive tokens)
    takerAtaA = await getAssociatedTokenAddress(mintA, taker.publicKey);

    // Create/get maker's token account for mint B (to receive tokens)
    makerAtaB = await getAssociatedTokenAddress(mintB, maker.publicKey);

    // Get balances before
    const takerBBalanceBefore = await getAccount(provider.connection, takerAtaB);
    console.log("Taker B balance before:", takerBBalanceBefore.amount.toString());

    // Take the escrow
    const tx = await program.methods
      .take()
      .accountsPartial({
        taker: taker.publicKey,
        maker: maker.publicKey,
        mintA: mintA,
        mintB: mintB,
        takerAtaA: takerAtaA,
        takerAtaB: takerAtaB,
        makerAtaB: makerAtaB,
        escrow: escrowPda,
        vault: vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([taker])
      .rpc();

    console.log("Take escrow tx:", tx);

    // Verify taker received mint A tokens
    const takerABalance = await getAccount(provider.connection, takerAtaA);
    console.log("Taker A balance after:", takerABalance.amount.toString());
    assert.equal(takerABalance.amount.toString(), depositAmount.toString());

    // Verify maker received mint B tokens
    const makerBBalance = await getAccount(provider.connection, makerAtaB);
    console.log("Maker B balance after:", makerBBalance.amount.toString());
    assert.equal(makerBBalance.amount.toString(), receiveAmount.toString());

    // Verify escrow account is closed
    try {
      await program.account.escrow.fetch(escrowPda);
      assert.fail("Escrow account should be closed");
    } catch (e) {
      assert.ok(e.message.includes("Account does not exist"));
    }

    console.log("✅ Take escrow test passed!");
  });

  it("Refunds an escrow offer", async () => {
    // Create a new escrow for refund test
    const refundSeed = new anchor.BN(Date.now() + 1);
    const refundDeposit = new anchor.BN(500_000);
    const refundReceive = new anchor.BN(1_000_000);

    // Derive escrow PDA
    const [escrowPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("escrow"),
        maker.publicKey.toBuffer(),
        refundSeed.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    );

    // Derive vault ATA
    const vault = await getAssociatedTokenAddress(mintA, escrowPda, true);

    // Get maker's balance before
    const makerBalanceBefore = await getAccount(provider.connection, makerAtaA);
    console.log("Maker balance before refund:", makerBalanceBefore.amount.toString());

    // Make escrow
    await program.methods
      .make(refundSeed, refundDeposit, refundReceive)
      .accountsPartial({
        maker: maker.publicKey,
        mintA: mintA,
        mintB: mintB,
        makerAtaA: makerAtaA,
        escrow: escrowPda,
        vault: vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([maker])
      .rpc();

    // Verify escrow was created
    const escrowAccount = await program.account.escrow.fetch(escrowPda);
    assert.ok(escrowAccount.maker.equals(maker.publicKey));

    // Get maker's balance after making escrow
    const makerBalanceAfterMake = await getAccount(provider.connection, makerAtaA);
    console.log("Maker balance after make:", makerBalanceAfterMake.amount.toString());

    // Refund the escrow
    const tx = await program.methods
      .refund()
      .accountsPartial({
        maker: maker.publicKey,
        mintA: mintA,
        makerAtaA: makerAtaA,
        escrow: escrowPda,
        vault: vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([maker])
      .rpc();

    console.log("Refund escrow tx:", tx);

    // Verify maker got tokens back
    const makerBalanceAfterRefund = await getAccount(provider.connection, makerAtaA);
    console.log("Maker balance after refund:", makerBalanceAfterRefund.amount.toString());
    assert.equal(
      makerBalanceAfterRefund.amount.toString(),
      makerBalanceBefore.amount.toString()
    );

    // Verify escrow account is closed
    try {
      await program.account.escrow.fetch(escrowPda);
      assert.fail("Escrow account should be closed");
    } catch (e) {
      assert.ok(e.message.includes("Account does not exist"));
    }

    console.log("✅ Refund escrow test passed!");
  });
});
