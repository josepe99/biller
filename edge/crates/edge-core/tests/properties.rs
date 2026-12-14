use edge_core::blocks::*;
use edge_core::calc::*;
use edge_core::invoice::*;
use edge_core::totals::*;
use proptest::prelude::*;

proptest! {
    #[test]
    fn line_total_is_quantity_times_unit_price(price in 1u32..5_000_000, qty in 1u32..1000, disc in 0u32..=100, iva in prop::sample::select(vec![5.0, 10.0])) {
        let d = calculate_item_details(PricedProduct { price: price as f64, iva, discount: disc as f64 }, qty as f64);
        prop_assert_eq!(d.line_total_with_iva, qty as f64 * d.unit_price_with_iva);
        prop_assert!(d.unit_price_with_iva <= price as f64);
        prop_assert!(d.line_discount_amount >= 0.0);
    }

    #[test]
    fn discount_is_clamped(d in -1000.0f64..1000.0) {
        let c = clamp_discount(d);
        prop_assert!((0.0..=100.0).contains(&c));
    }

    #[test]
    fn subtotal_plus_tax_is_total(lines in prop::collection::vec((1u32..1_000_000, 1u32..50, prop::sample::select(vec![5.0f64, 10.0])), 1..8)) {
        let l: Vec<SaleLine> = lines.iter().map(|(p, q, iva)| SaleLine { total: (*p as f64) * (*q as f64), iva: *iva, unit_price: *p as f64, list_price: None, quantity: *q as f64 }).collect();
        let t = compute_sale_totals(&l);
        prop_assert!((t.subtotal + t.tax - t.total).abs() < 1e-6);
        prop_assert_eq!(t.discount, 0.0);
    }

    #[test]
    fn invoice_number_roundtrips(p in 0u32..1000, m in 0u32..1000, s in 0u64..10_000_000) {
        let n = format_invoice_number(&format!("{p:03}"), &format!("{m:03}"), s);
        prop_assert!(is_valid_invoice_number(&n));
        let parsed = parse_invoice_number(&n).unwrap();
        prop_assert_eq!(parsed.sequence, s);
        prop_assert_eq!(parsed.prefix, format!("{p:03}"));
    }

    /// Numbers are never repeated and never leave the block, however they are taken.
    #[test]
    fn blocks_never_repeat_numbers(sizes in prop::collection::vec(1u64..30, 1..5), takes in 0usize..200) {
        let mut start = 1;
        let mut blocks: Vec<NumberBlock> = sizes.iter().map(|s| { let b = NumberBlock::new(start, start + s - 1).unwrap(); start += s + 5; b }).collect();
        let mut seen = std::collections::HashSet::new();
        for _ in 0..takes {
            match take_from(&mut blocks) {
                Ok((i, n)) => {
                    prop_assert!(n >= blocks[i].from_seq && n <= blocks[i].to_seq);
                    prop_assert!(seen.insert(n), "number {} handed out twice", n);
                }
                Err(e) => prop_assert_eq!(e.code(), "NO_INVOICE_NUMBERS"),
            }
        }
    }
}

#[test]
fn invoice_format_matches_typescript_examples() {
    assert_eq!(format_invoice_number("001", "001", 1), "001-001-0000001");
    assert_eq!(format_invoice_number("1", "2", 42), "001-002-0000042");
    assert_eq!(format_invoice_number("", "", 7), "001-001-0000007");
    assert!(parse_invoice_number("001-001-000001").is_none());
    assert!(parse_invoice_number("abc-001-0000001").is_none());
    assert!(parse_invoice_number("001-001-0000001-9").is_none());
}

#[test]
fn block_edge_cases() {
    assert!(NumberBlock::new(0, 5).is_err());
    assert!(NumberBlock::new(5, 4).is_err());
    let mut b = NumberBlock::new(3, 3).unwrap();
    assert_eq!(b.remaining(), 1);
    assert_eq!(b.take(), Some(3));
    assert!(b.is_exhausted());
    assert_eq!(b.take(), None);
    assert!(needs_refill(&[b], 20));
    assert!(needs_refill(&[], 20));
    let fresh = [NumberBlock::new(1, 100).unwrap()];
    assert!(!needs_refill(&fresh, 20));
}
