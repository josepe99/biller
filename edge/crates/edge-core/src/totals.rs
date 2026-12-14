//! Totals stamped on a sale when it is charged (mirror of `pos-core/src/sale-totals.ts`).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleLine {
    pub total: f64,
    pub iva: f64,
    pub unit_price: f64,
    pub list_price: Option<f64>,
    pub quantity: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SaleTotals {
    pub total: f64,
    pub subtotal: f64,
    pub tax: f64,
    pub discount: f64,
}

/// IVA 10 % = total / 11, IVA 5 % = total / 21 (anything else counts as 10 %).
pub fn compute_sale_totals(lines: &[SaleLine]) -> SaleTotals {
    let (mut total, mut tax, mut discount) = (0.0, 0.0, 0.0);
    for l in lines {
        total += l.total;
        tax += l.total / if l.iva == 5.0 { 21.0 } else { 11.0 };
        discount += (l.list_price.unwrap_or(l.unit_price) - l.unit_price) * l.quantity;
    }
    SaleTotals { total, subtotal: total - tax, tax, discount }
}
