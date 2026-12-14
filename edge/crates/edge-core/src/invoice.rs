//! Invoice number `PPP-MMM-SSSSSSS` (mirror of `pos-core/src/invoice-number.ts`).

use crate::error::CoreError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedInvoice {
    pub prefix: String,
    pub middle: String,
    pub sequence: u64,
}

/// Formats an invoice number. `seq` is the number to print (blocks hand out the number itself).
pub fn format_invoice_number(prefix: &str, middle: &str, seq: u64) -> String {
    let p = if prefix.is_empty() { "001" } else { prefix };
    let m = if middle.is_empty() { "001" } else { middle };
    format!("{p:0>3}-{m:0>3}-{seq:0>7}")
}

pub fn is_valid_invoice_number(s: &str) -> bool {
    parse_invoice_number(s).is_some()
}

pub fn parse_invoice_number(s: &str) -> Option<ParsedInvoice> {
    let parts: Vec<&str> = s.split('-').collect();
    let [p, m, q] = parts.as_slice() else { return None };
    let digits = |x: &str, n: usize| x.len() == n && x.bytes().all(|b| b.is_ascii_digit());
    if !(digits(p, 3) && digits(m, 3) && digits(q, 7)) {
        return None;
    }
    Some(ParsedInvoice { prefix: (*p).into(), middle: (*m).into(), sequence: q.parse().ok()? })
}

pub fn parse_or_err(s: &str) -> Result<ParsedInvoice, CoreError> {
    parse_invoice_number(s).ok_or_else(|| CoreError::InvalidInvoiceNumber(s.to_string()))
}
