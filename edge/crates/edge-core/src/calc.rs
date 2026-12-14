//! Cart math (mirror of `pos-core/src/cart-calculations.ts`). Prices are whole guaranies WITH IVA.

use serde::{Deserialize, Serialize};

/// What the math needs from a product.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct PricedProduct {
    pub price: f64,
    pub iva: f64,
    #[serde(default)]
    pub discount: f64,
}

/// Result of pricing one line (same fields, same order of operations as the TypeScript).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineDetails {
    pub quantity: f64,
    pub subtotal: f64,
    #[serde(rename = "unitPriceWithIVA")]
    pub unit_price_with_iva: f64,
    #[serde(rename = "unitIVAAmount")]
    pub unit_iva_amount: f64,
    #[serde(rename = "lineIVAAmount")]
    pub line_iva_amount: f64,
    #[serde(rename = "lineTotalWithIVA")]
    pub line_total_with_iva: f64,
    pub discount_percent: f64,
    pub line_discount_amount: f64,
}

/// `Math.round` of JavaScript. Equal to `f64::round` for values >= 0 (prices always are).
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Product discount in percent, clamped to 0..=100 (`Number(d) || 0` in the TypeScript: NaN becomes 0).
pub fn clamp_discount(discount: f64) -> f64 {
    if discount.is_nan() {
        0.0
    } else {
        discount.clamp(0.0, 100.0)
    }
}

/// IVA rate of a product: 5 % or (anything else) 10 %.
pub fn iva_rate(iva: f64) -> f64 {
    if iva == 5.0 {
        0.05
    } else {
        0.10
    }
}

pub fn calculate_item_details(product: PricedProduct, quantity: f64) -> LineDetails {
    let rate = iva_rate(product.iva);
    let discount_percent = clamp_discount(product.discount);
    let list_price = product.price;
    let unit_price_with_iva = if discount_percent > 0.0 {
        js_round(list_price * (1.0 - discount_percent / 100.0))
    } else {
        list_price
    };
    let unit_price_without_iva = unit_price_with_iva / (1.0 + rate);
    let unit_iva_amount = unit_price_with_iva - unit_price_without_iva;
    LineDetails {
        quantity,
        subtotal: quantity * unit_price_without_iva,
        unit_price_with_iva,
        unit_iva_amount,
        line_iva_amount: quantity * unit_iva_amount,
        line_total_with_iva: quantity * unit_price_with_iva,
        discount_percent,
        line_discount_amount: quantity * (list_price - unit_price_with_iva),
    }
}

/// A priced line as the cart totals need it.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CartLine {
    pub iva: f64,
    pub subtotal: f64,
    #[serde(rename = "lineTotalWithIVA")]
    pub line_total_with_iva: f64,
    #[serde(default)]
    pub line_discount_amount: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CartTotals {
    pub subtotal_without_iva: f64,
    pub iva5_percent_amount: f64,
    pub iva10_percent_amount: f64,
    pub total_iva_amount: f64,
    pub total: f64,
    pub discount_total: f64,
    pub gross_total: f64,
}

pub fn calculate_cart_totals(cart: &[CartLine]) -> CartTotals {
    let subtotal_without_iva: f64 = cart.iter().map(|i| i.subtotal).fold(0.0, |a, b| a + b);
    let iva5: f64 = cart
        .iter()
        .filter(|i| i.iva == 5.0)
        .map(|i| i.line_total_with_iva / 21.0)
        .fold(0.0, |a, b| a + b);
    let iva10: f64 = cart
        .iter()
        .filter(|i| i.iva == 10.0)
        .map(|i| i.line_total_with_iva / 11.0)
        .fold(0.0, |a, b| a + b);
    let total: f64 = cart.iter().map(|i| i.line_total_with_iva).fold(0.0, |a, b| a + b);
    let discount_total: f64 = cart.iter().map(|i| i.line_discount_amount).fold(0.0, |a, b| a + b);
    CartTotals {
        subtotal_without_iva,
        iva5_percent_amount: iva5,
        iva10_percent_amount: iva10,
        total_iva_amount: iva5 + iva10,
        total,
        discount_total,
        gross_total: total + discount_total,
    }
}