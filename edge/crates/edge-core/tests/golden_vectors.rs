//! Golden vectors generated from the TypeScript implementation (`pos-core/fixtures/cart-vectors.json`).
//! Results must be IDENTICAL (bit for bit), not "close".

use edge_core::calc::*;
use edge_core::totals::*;
use serde::Deserialize;

#[derive(Deserialize)]
struct Item {
    input: ItemIn,
    output: LineDetails,
}
#[derive(Deserialize)]
struct ItemIn {
    price: f64,
    iva: f64,
    discount: f64,
    quantity: f64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CartIn {
    price: f64,
    iva: f64,
    discount: f64,
    quantity: f64,
}
#[derive(Deserialize)]
struct Cart {
    lines: Vec<CartIn>,
    output: CartTotals,
}
#[derive(Deserialize)]
struct Totals {
    lines: Vec<SaleLine>,
    output: SaleTotals,
}
#[derive(Deserialize)]
struct Vectors {
    items: Vec<Item>,
    carts: Vec<Cart>,
    #[serde(rename = "saleTotals")]
    sale_totals: Vec<Totals>,
}

fn vectors() -> Vectors {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../pos-core/fixtures/cart-vectors.json");
    serde_json::from_str(&std::fs::read_to_string(path).expect("fixture")).expect("parse")
}

#[test]
fn item_details_match_typescript() {
    let v = vectors();
    assert!(v.items.len() >= 400);
    for (i, it) in v.items.iter().enumerate() {
        let got = calculate_item_details(
            PricedProduct { price: it.input.price, iva: it.input.iva, discount: it.input.discount },
            it.input.quantity,
        );
        assert_eq!(got, it.output, "item vector #{i}: {:?}", it.input.price);
    }
}

#[test]
fn cart_totals_match_typescript() {
    let v = vectors();
    assert!(v.carts.len() >= 60);
    for (i, c) in v.carts.iter().enumerate() {
        let lines: Vec<CartLine> = c
            .lines
            .iter()
            .map(|l| {
                let d = calculate_item_details(
                    PricedProduct { price: l.price, iva: l.iva, discount: l.discount },
                    l.quantity,
                );
                CartLine {
                    iva: l.iva,
                    subtotal: d.subtotal,
                    line_total_with_iva: d.line_total_with_iva,
                    line_discount_amount: d.line_discount_amount,
                }
            })
            .collect();
        assert_eq!(calculate_cart_totals(&lines), c.output, "cart vector #{i}");
    }
}

#[test]
fn sale_totals_match_typescript() {
    let v = vectors();
    assert!(v.sale_totals.len() >= 60);
    for (i, t) in v.sale_totals.iter().enumerate() {
        assert_eq!(compute_sale_totals(&t.lines), t.output, "sale totals vector #{i}");
    }
}