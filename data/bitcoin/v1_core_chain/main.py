"""
Version 1 -- Core Chain Data Structure
=====================================

Demonstrates:
  - Creating a blockchain with a genesis block
  - Adding blocks containing transaction-like data
  - Validating the chain (hash integrity + chain linkage)
  - Detecting two types of tampering:
    1. Modifying block data without recomputing the hash
    2. Recomputing the hash after modification (breaks the chain link anyway)

Run:  python main.py
"""

import time

from blockchain import Blockchain


def print_separator(title: str = "") -> None:
    if title:
        print(f"\n{'=' * 60}\n  {title}\n{'=' * 60}")
    else:
        print("=" * 60)


def print_block(block) -> None:
    print(f"  Block #{block.index}")
    print(f"    Timestamp   : {block.timestamp:.6f}")
    print(f"    Data        : {block.data}")
    print(f"    Prev Hash   : {block.previous_hash[:32]}...")
    print(f"    Hash        : {block.hash[:32]}...")


def main() -> None:
    print("=" * 60)
    print("  BLOCKCHAIN v1 -- Core Chain Data Structure")
    print("=" * 60)

    # ── 1. Create blockchain (genesis block is created automatically) ──────
    print_separator("1. Creating blockchain")
    chain = Blockchain()
    print(f"  Genesis block created!")
    print_block(chain.chain[0])

    # ── 2. Mine a few blocks (no PoW yet -- instant creation) ───────────────
    print_separator("2. Adding blocks")
    transactions = [
        "Alice -> Bob: 10 coins",
        "Bob -> Charlie: 5 coins",
        "Charlie -> Dave: 2 coins",
        "Eve -> Frank: 8 coins",
    ]
    for tx in transactions:
        time.sleep(0.001)  # ensure distinct timestamps
        blk = chain.add_block(tx)
        print_block(blk)
        print()

    # ── 3. Validate the honest chain ───────────────────────────────────────
    print_separator("3. Validating the honest chain")
    valid, msg = chain.is_chain_valid()
    print(f"  Result: {msg}")

    # ── 4. Attack 1 -- modify block data without recomputing hash ───────────
    print_separator("4. Tamper detection -- modify block data")
    chain.chain[2].data = "Bob -> Charlie: 999999 coins (ILLEGAL!)"
    print(f"  Tampered block #2 data -> '{chain.chain[2].data}'")

    valid, msg = chain.is_chain_valid()
    print(f"  Validation: {msg}")

    # ── 5. Attack 2 -- recompute hash after data change ─────────────────────
    print_separator("5. Attempted cover-up -- recompute hash after tampering")
    chain.chain[2].hash = chain.chain[2].compute_hash()
    print(f"  Recalculated block #2 hash -> {chain.chain[2].hash[:32]}...")

    valid, msg = chain.is_chain_valid()
    print(f"  Validation: {msg}")
    print(f"  -> Even though block #2's hash is now self-consistent,")
    print(f"    block #3's previous_hash still points to the OLD hash.")
    print(f"    To cover the tampering, the attacker would need to")
    print(f"    recompute EVERY subsequent block -- infeasible with PoW.")

    print_separator("Demo complete")


if __name__ == "__main__":
    main()
