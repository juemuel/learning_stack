from time import time

from block import Block


class Blockchain:
    """A linear chain of blocks starting from a genesis block."""

    def __init__(self):
        self.chain: list[Block] = [self._create_genesis_block()]

    def _create_genesis_block(self) -> Block:
        return Block(0, time(), "Genesis Block", "0")

    def add_block(self, data: str) -> Block:
        """Create and append a new block to the chain."""
        prev = self.chain[-1]
        block = Block(len(self.chain), time(), data, prev.hash)
        self.chain.append(block)
        return block

    def is_chain_valid(self) -> tuple[bool, str]:
        """Verify every block's hash and the hash-link between blocks.

        Returns (valid, message).
        """
        for i in range(1, len(self.chain)):
            current = self.chain[i]
            previous = self.chain[i - 1]

            if current.hash != current.compute_hash():
                return False, (
                    f"Block {i}: stored hash does not match recomputed hash "
                    f"(data may have been tampered with)"
                )

            if current.previous_hash != previous.hash:
                return False, (
                    f"Block {i}: previous_hash does not match block {i - 1}'s "
                    f"actual hash (chain link is broken)"
                )

        return True, "Chain is valid"
