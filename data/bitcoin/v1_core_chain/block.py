import hashlib
import json


class Block:
    """A single block in the blockchain.

    Each block holds data and is cryptographically linked to its predecessor
    via the previous_hash field. The block's own hash is computed from its
    contents using SHA-256.
    """

    def __init__(self, index: int, timestamp: float, data: str, previous_hash: str):
        self.index = index
        self.timestamp = timestamp
        self.data = data
        self.previous_hash = previous_hash
        self.hash = self.compute_hash()

    def compute_hash(self) -> str:
        """Return the SHA-256 hash of this block's contents."""
        content = json.dumps(
            {
                "index": self.index,
                "timestamp": self.timestamp,
                "data": self.data,
                "previous_hash": self.previous_hash,
            },
            sort_keys=True,
        ).encode()
        return hashlib.sha256(content).hexdigest()

    def __repr__(self) -> str:
        return (
            f"Block(index={self.index}, "
            f"hash={self.hash[:16]}..., "
            f"prev={self.previous_hash[:16]}...) "
        )
