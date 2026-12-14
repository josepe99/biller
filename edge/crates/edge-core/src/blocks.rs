//! A block is a range of invoice sequence numbers reserved for this edge by the cloud.
//! Numbers are handed out in order, once each; a number that was taken is never reused (gaps are
//! acceptable, duplicates are not).

use crate::error::CoreError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct NumberBlock {
    pub from_seq: u64,
    pub to_seq: u64,
    /// Next number to hand out; `to_seq + 1` when the block is exhausted.
    pub next_seq: u64,
}

impl NumberBlock {
    pub fn new(from_seq: u64, to_seq: u64) -> Result<Self, CoreError> {
        if from_seq == 0 || to_seq < from_seq {
            return Err(CoreError::InvalidBlock(format!("{from_seq}..{to_seq}")));
        }
        Ok(Self { from_seq, to_seq, next_seq: from_seq })
    }

    pub fn remaining(&self) -> u64 {
        (self.to_seq + 1).saturating_sub(self.next_seq)
    }

    pub fn is_exhausted(&self) -> bool {
        self.remaining() == 0
    }

    /// Takes the next number and advances. `None` when exhausted.
    pub fn take(&mut self) -> Option<u64> {
        if self.is_exhausted() {
            return None;
        }
        let n = self.next_seq;
        self.next_seq += 1;
        Some(n)
    }
}

/// Takes the next number from the first block that has one (blocks are ordered oldest first).
pub fn take_from(blocks: &mut [NumberBlock]) -> Result<(usize, u64), CoreError> {
    for (i, b) in blocks.iter_mut().enumerate() {
        if let Some(n) = b.take() {
            return Ok((i, n));
        }
    }
    Err(CoreError::NoInvoiceNumbers)
}

/// True when the remaining numbers are at or below `threshold_percent` of the total reserved
/// (the sync engine then asks for a new block before the cashier runs out).
pub fn needs_refill(blocks: &[NumberBlock], threshold_percent: u64) -> bool {
    let total: u64 = blocks.iter().map(|b| b.to_seq - b.from_seq + 1).sum();
    let left: u64 = blocks.iter().map(NumberBlock::remaining).sum();
    total == 0 || left * 100 <= total * threshold_percent
}
