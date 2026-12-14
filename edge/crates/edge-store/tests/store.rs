mod common;
use common::*;
use edge_store::sales::PaymentInput;
use edge_store::Store;
use serde_json::{json, Map};

fn cash(amount: f64) -> Vec<PaymentInput> {
    vec![PaymentInput { method: "CASH".into(), amount, voucher_identifier: None }]
}

#[test]
fn migration_runs_once_and_records_the_schema_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("edge.db");
    assert_eq!(Store::open(&path).unwrap().schema_version().unwrap(), 1);
    // reopening an existing database migrates nothing and keeps the data
    let s = Store::open(&path).unwrap();
    s.seed(&fixture()).unwrap();
    drop(s);
    let s = Store::open(&path).unwrap();
    assert_eq!(s.schema_version().unwrap(), 1);
    assert!(s.product_by_barcode("7790000000001").unwrap().is_some());
}

mod auth {
    use super::*;

    #[test]
    fn logs_in_with_a_hash_made_by_bcryptjs() {
        let s = seeded();
        let session = s.login("cajero@pos.com", "caja123", None, None).unwrap();
        assert_eq!(session.user.id, CASHIER);
        assert!(session.permissions.contains(&"sales:create".to_string()));
        assert!(session.permissions.contains(&"cashRegister:manage".to_string()));
        // case-insensitive email, admin hash too
        assert!(s.login("ADMIN@pos.com", "admin123", None, None).is_ok());
    }

    #[test]
    fn rejects_bad_credentials_without_saying_which_part_was_wrong() {
        let s = seeded();
        let a = s.login("cajero@pos.com", "mala", None, None).unwrap_err();
        let b = s.login("nadie@pos.com", "caja123", None, None).unwrap_err();
        assert_eq!(a.code, "INVALID_CREDENTIALS");
        assert_eq!(a, b);
    }

    #[test]
    fn five_wrong_passwords_lock_the_account_even_for_the_right_one() {
        let s = seeded();
        for _ in 0..5 {
            assert_eq!(s.login("cajero@pos.com", "mala", None, None).unwrap_err().code, "INVALID_CREDENTIALS");
        }
        assert_eq!(s.login("cajero@pos.com", "caja123", None, None).unwrap_err().code, "ACCOUNT_LOCKED");
    }

    #[test]
    fn a_good_login_resets_the_failure_counter() {
        let s = seeded();
        for _ in 0..4 {
            let _ = s.login("cajero@pos.com", "mala", None, None);
        }
        s.login("cajero@pos.com", "caja123", None, None).unwrap();
        for _ in 0..4 {
            let _ = s.login("cajero@pos.com", "mala", None, None);
        }
        assert!(s.login("cajero@pos.com", "caja123", None, None).is_ok());
    }

    #[test]
    fn sessions_validate_expire_and_end() {
        let s = seeded();
        let id = s.login("cajero@pos.com", "caja123", None, None).unwrap().id;
        assert_eq!(s.session(&id).unwrap().user.id, CASHIER);
        s.heartbeat(&id).unwrap();

        s.tx(|tx| Ok(tx.execute("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?1", [&id])?)).unwrap();
        assert_eq!(s.session(&id).unwrap_err().code, "SESSION_EXPIRED");
        assert_eq!(s.purge_expired_sessions().unwrap(), 1);

        let id = s.login("cajero@pos.com", "caja123", None, None).unwrap().id;
        s.logout(&id).unwrap();
        assert_eq!(s.session(&id).unwrap_err().code, "SESSION_EXPIRED");
        assert_eq!(s.session("no-such-token").unwrap_err().code, "SESSION_EXPIRED");
    }

    #[test]
    fn a_user_deleted_in_the_cloud_loses_the_session() {
        let s = seeded();
        let id = s.login("cajero@pos.com", "caja123", None, None).unwrap().id;
        s.apply_page(
            "users",
            &[json!({ "id": CASHIER, "email": "cajero@pos.com", "name": "Carla", "lastname": "Cajera", "password": "x", "role": "USER",
                      "deletedAt": "2026-02-01T00:00:00.000Z", "updatedAt": "2026-02-01T00:00:00.000Z" })],
        )
        .unwrap();
        assert_eq!(s.session(&id).unwrap_err().code, "SESSION_EXPIRED");
        assert_eq!(s.login("cajero@pos.com", "caja123", None, None).unwrap_err().code, "INVALID_CREDENTIALS");
    }

    #[test]
    fn admin_password_authorizes_and_locks_after_five_failures() {
        let s = seeded();
        assert_eq!(s.authorize_admin(CASHIER, "admin123").unwrap(), ADMIN);
        for _ in 0..5 {
            assert_eq!(s.authorize_admin(CASHIER, "mala").unwrap_err().code, "ADMIN_AUTH_INVALID");
        }
        assert_eq!(s.authorize_admin(CASHIER, "admin123").unwrap_err().code, "ADMIN_AUTH_LOCKED");
        // another requester is not affected
        assert!(s.authorize_admin(ADMIN, "admin123").is_ok());
        // an empty password never matches
        assert_eq!(s.authorize_admin(ADMIN, "").unwrap_err().code, "ADMIN_AUTH_INVALID");
    }
}

mod catalog {
    use super::*;
    use edge_store::catalog::ProductSearch;

    #[test]
    fn finds_by_barcode_and_searches_with_pagination() {
        let s = seeded();
        assert_eq!(s.product_by_barcode("7790000000001").unwrap().unwrap().name, "Yerba Mate 500g");
        assert!(s.product_by_barcode("0000").unwrap().is_none());
        let page = s
            .search_products(&ProductSearch { search: Some("a".into()), page: Some(1), page_size: Some(2), ..Default::default() })
            .unwrap();
        assert_eq!((page.items.len(), page.page, page.page_size), (2, 1, 2));
        assert!(page.total_count >= 3 && page.total_pages >= 2);
        assert_eq!(
            s.search_products(&ProductSearch { search: Some("no-existe-xyz".into()), ..Default::default() }).unwrap().total_count,
            0
        );
    }

    #[test]
    fn percent_and_underscore_are_not_wildcards() {
        let s = seeded();
        assert_eq!(s.search_products(&ProductSearch { search: Some("%".into()), ..Default::default() }).unwrap().total_count, 0);
        assert_eq!(s.search_products(&ProductSearch { search: Some("_".into()), ..Default::default() }).unwrap().total_count, 0);
    }

    #[test]
    fn deleted_products_disappear() {
        let s = seeded();
        s.apply_page(
            "products",
            &[json!({ "id": YERBA, "name": "Yerba", "price": 1, "iva": 10, "barcode": "7790000000001",
            "deletedAt": "2026-02-01T00:00:00.000Z", "updatedAt": "2026-02-01T00:00:00.000Z" })],
        )
        .unwrap();
        assert!(s.product_by_barcode("7790000000001").unwrap().is_none());
        s.apply_page(
            "tombstones",
            &[json!({ "id": "t1", "entity": "products", "entityId": ACEITE, "deletedAt": "2026-02-02T00:00:00.000Z" })],
        )
        .unwrap();
        assert!(s.product(ACEITE).unwrap().is_none());
    }

    #[test]
    fn customers_by_name_or_ruc_and_ruc_without_check_digit() {
        let s = seeded();
        assert_eq!(s.suggest_customers("Marta").unwrap().len(), 1);
        assert_eq!(s.suggest_customers("9988776").unwrap().len(), 1);
        assert!(s.suggest_customers("").unwrap().is_empty());
        assert!(s.customer_by_ruc("9988776-5").unwrap().is_some());
        assert!(s.customer_by_ruc("9988776").unwrap().is_some());
        assert!(s.customer_by_ruc("1111111-1").unwrap().is_none());
    }

    #[test]
    fn creating_a_customer_queues_exactly_one_upsert() {
        let s = seeded();
        let c = s.create_customer("Nuevo Cliente", "5555555-5", Some("a@b.com"), None, None).unwrap();
        assert!(c.id.starts_with("c_"));
        assert_eq!(s.suggest_customers("Nuevo").unwrap()[0].id, c.id);
        let pending = s.read(|c| edge_store::outbox::list(c, Some("pending"))).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].kind, "customer.upsert");
        assert_eq!(pending[0].payload["ruc"], "5555555-5");
        assert_eq!(pending[0].payload["clientId"].as_str().unwrap(), c.id.trim_start_matches("c_"));
        // duplicate RUC, missing RUC and missing name are refused and queue nothing
        assert_eq!(s.create_customer("Otro", "5555555-5", None, None, None).unwrap_err().code, "CUSTOMER_RUC_EXISTS");
        assert_eq!(s.create_customer("Otro", " ", None, None, None).unwrap_err().code, "INVALID_CUSTOMER");
        assert_eq!(s.create_customer(" ", "1", None, None, None).unwrap_err().code, "INVALID_CUSTOMER");
        assert_eq!(s.read(|c| edge_store::outbox::list(c, None)).unwrap().len(), 1);
    }
}

mod cash {
    use super::*;

    #[test]
    fn opens_once_per_checkout_and_per_user_and_queues_the_command() {
        let s = seeded();
        let r = s.open_register(CASHIER, CHECKOUT, 5000.0, Some("turno mañana")).unwrap();
        assert_eq!((r.status.as_str(), r.initial_cash), ("OPEN", 5000.0));
        assert_eq!(s.active_register(CASHIER).unwrap().unwrap().id, r.id);
        assert_eq!(s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap_err().code, "USER_HAS_OPEN_REGISTER");
        assert_eq!(s.open_register(ADMIN, CHECKOUT, 0.0, None).unwrap_err().code, "CHECKOUT_ALREADY_OPEN");
        assert_eq!(s.open_register(ADMIN, "no-such", 0.0, None).unwrap_err().code, "CHECKOUT_NOT_FOUND");
        assert_eq!(s.open_register(ADMIN, CHECKOUT, -1.0, None).unwrap_err().code, "INVALID_AMOUNT");
        let out = s.read(|c| edge_store::outbox::list(c, None)).unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].kind, "cashRegister.open");
        assert_eq!(out[0].payload["clientId"], r.id.as_str());
        assert_eq!(out[0].payload["initialCash"], 5000.0);
    }

    #[test]
    fn close_computes_expected_and_missing_money_like_the_cloud() {
        let s = seeded();
        let reg = s.open_register(CASHIER, CHECKOUT, 5000.0, None).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        s.draft_charge(
            CASHIER,
            &[
                PaymentInput { method: "CASH".into(), amount: 8000.0, voucher_identifier: None },
                PaymentInput { method: "CREDIT_CARD".into(), amount: 3000.0, voucher_identifier: Some("V1".into()) },
            ],
        )
        .unwrap();

        let mut counted = Map::new();
        counted.insert("cash".into(), json!(12000.0)); // expected 5000 + 8000 = 13000 -> 1000 missing
        counted.insert("creditCard".into(), json!(3000.0));
        let closed = s.close_register(&reg.id, CASHIER, &counted, Some("ok"), false).unwrap();
        assert_eq!(closed.status, "CLOSED");
        assert_eq!(closed.expected_money.unwrap(), json!({ "cash": 13000.0, "creditCard": 3000.0 }));
        assert_eq!(closed.missing_money.unwrap(), json!({ "cash": 1000.0, "creditCard": 0.0 }));
        assert_eq!(s.close_register(&reg.id, CASHIER, &counted, None, false).unwrap_err().code, "CASH_REGISTER_CLOSED");
        assert!(s.active_register(CASHIER).unwrap().is_none());
    }

    #[test]
    fn automatic_close_assumes_the_count_equals_the_expected_money() {
        let s = seeded();
        let reg = s.open_register(CASHIER, CHECKOUT, 2000.0, None).unwrap();
        let closed = s.close_register(&reg.id, CASHIER, &Map::new(), None, true).unwrap();
        assert_eq!(closed.missing_money.unwrap(), json!({ "cash": 0.0 }));
        let last = s.read(|c| edge_store::outbox::list(c, None)).unwrap().pop().unwrap();
        assert_eq!(last.kind, "cashRegister.close");
        assert_eq!(last.payload["assumeExactCount"], true);
        assert_eq!(last.payload["cashRegisterRef"], json!({ "clientId": reg.id }));
    }

    #[test]
    fn method_keys_are_camel_case() {
        assert_eq!(edge_store::cash::method_key("CREDIT_CARD"), "creditCard");
        assert_eq!(edge_store::cash::method_key("CASH"), "cash");
        assert_eq!(edge_store::cash::method_key("TIGO_MONEY"), "tigoMoney");
    }
}

mod cart {
    use super::*;

    #[test]
    fn needs_an_open_register() {
        let s = seeded();
        assert_eq!(s.draft_get(CASHIER).unwrap_err().code, "NO_CASH_REGISTER");
        assert_eq!(s.draft_add_item(CASHIER, YERBA, 1.0).unwrap_err().code, "NO_CASH_REGISTER");
    }

    #[test]
    fn adds_accumulates_and_validates_quantities() {
        let s = with_register();
        assert!(s.draft_get(CASHIER).unwrap().is_none());
        assert_eq!(s.draft_add_item(CASHIER, YERBA, 1.0).unwrap().items.len(), 1);
        let v = s.draft_add_item(CASHIER, YERBA, 2.0).unwrap();
        assert_eq!((v.items.len(), v.items[0].quantity), (1, 3));
        assert_eq!(s.draft_get(CASHIER).unwrap().unwrap().items[0].quantity, 3);
        for bad in [0.0, -1.0, 1.5, f64::NAN] {
            assert_eq!(s.draft_add_item(CASHIER, YERBA, bad).unwrap_err().code, "INVALID_QUANTITY");
        }
        assert_eq!(s.draft_add_item(CASHIER, "64b000000000000000000000", 1.0).unwrap_err().code, "PRODUCT_NOT_FOUND");
        assert_eq!(s.draft_set_quantity(CASHIER, YERBA, 9.0, None).unwrap().items[0].quantity, 9);
        assert_eq!(s.draft_set_quantity(CASHIER, GALLETITAS, 3.0, None).unwrap_err().code, "ITEM_NOT_FOUND");
    }

    #[test]
    fn removing_needs_an_admin_and_leaves_an_audit_trail() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 2.0).unwrap();
        s.draft_add_item(CASHIER, GALLETITAS, 1.0).unwrap();
        assert_eq!(s.draft_set_quantity(CASHIER, YERBA, 0.0, None).unwrap_err().code, "ADMIN_AUTH_INVALID");
        assert_eq!(s.draft_remove_item(CASHIER, YERBA, "wrong").unwrap_err().code, "ADMIN_AUTH_INVALID");
        assert_eq!(s.draft_get(CASHIER).unwrap().unwrap().items.len(), 2);
        assert_eq!(s.draft_remove_item(CASHIER, YERBA, "admin123").unwrap().items.len(), 1);

        s.draft_charge(CASHIER, &cash(10500.0)).unwrap();
        let cmd =
            s.read(|c| edge_store::outbox::list(c, Some("pending"))).unwrap().into_iter().find(|r| r.kind == "sale.complete").unwrap();
        let items = cmd.payload["items"].as_array().unwrap();
        assert_eq!(items.len(), 2, "the removed line travels for the audit trail");
        let removed = items.iter().find(|i| i["removed"] == true).unwrap();
        assert_eq!((removed["removedById"].as_str(), removed["requestedById"].as_str()), (Some(ADMIN), Some(CASHIER)));
        assert_eq!(cmd.payload["totals"]["total"], 10500.0);
    }

    #[test]
    fn customer_can_be_set_cleared_and_must_exist() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        assert_eq!(s.draft_set_customer(CASHIER, Some("bb0000000000000000000001")).unwrap().customer.unwrap().name, "Marta Benitez");
        assert!(s.draft_set_customer(CASHIER, None).unwrap().customer.is_none());
        assert_eq!(s.draft_set_customer(CASHIER, Some("64b000000000000000000000")).unwrap_err().code, "CUSTOMER_NOT_FOUND");
    }

    #[test]
    fn carts_of_different_cashiers_are_separate() {
        let s = with_register();
        s.apply_page("user_roles", &[]).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        // the admin has no register: no cart
        assert_eq!(s.draft_get(ADMIN).unwrap_err().code, "NO_CASH_REGISTER");
    }
}

mod charging {
    use super::*;

    #[test]
    fn totals_numbers_payments_and_outbox_are_consistent() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 2.0).unwrap(); //  22000 iva10
        s.draft_add_item(CASHIER, GALLETITAS, 1.0).unwrap(); // 10500 iva5
        s.draft_add_item(CASHIER, ACEITE, 3.0).unwrap(); // 27000 iva10 (list 30000, 10 % off)
        s.draft_set_customer(CASHIER, Some("bb0000000000000000000001")).unwrap();
        let number = s
            .draft_charge(
                CASHIER,
                &[
                    PaymentInput { method: "CASH".into(), amount: 60000.0, voucher_identifier: Some("ignored".into()) },
                    PaymentInput { method: "CREDIT_CARD".into(), amount: 0.0, voucher_identifier: Some("V-123".into()) },
                ],
            )
            .unwrap();
        assert_eq!(number, "001-001-0000001");
        assert!(s.draft_get(CASHIER).unwrap().is_none(), "the cart is closed");

        let v = s.sale_view(CASHIER, Some(&number)).unwrap().unwrap();
        assert_eq!((v.status.as_str(), v.total, v.discount), ("COMPLETED", 59500.0, 3000.0));
        let tax = 22000.0 / 11.0 + 10500.0 / 21.0 + 27000.0 / 11.0;
        assert!((v.tax - tax).abs() < 1e-6 && (v.subtotal - (59500.0 - tax)).abs() < 1e-6);
        assert_eq!((v.customer_name.as_deref(), v.customer_ruc.as_deref()), (Some("Marta Benitez"), Some("9988776-5")));
        let oil = v.items.iter().find(|i| i.name == "Aceite 1L").unwrap();
        assert_eq!(
            (oil.quantity, oil.unit_price_with_iva, oil.price, oil.discount_percent, oil.iva_type.as_str()),
            (3, 9000.0, 10000.0, 10.0, "IVA 10%")
        );

        let tx: Vec<(String, Option<String>)> = s
            .read(|c| {
                let mut st = c.prepare("SELECT payment_method, voucher_identifier FROM transactions ORDER BY payment_method").unwrap();
                Ok(st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<_, _>>().unwrap())
            })
            .unwrap();
        assert_eq!(
            tx,
            vec![("CASH".to_string(), None), ("CREDIT_CARD".to_string(), Some("V-123".to_string()))],
            "voucher only on non-cash"
        );

        let cmd =
            s.read(|c| edge_store::outbox::list(c, Some("pending"))).unwrap().into_iter().find(|r| r.kind == "sale.complete").unwrap();
        assert_eq!(cmd.payload["saleNumber"], number.as_str());
        assert_eq!(cmd.payload["customerRef"], json!({ "cloudId": "bb0000000000000000000001" }));
        assert!(cmd.payload["cashRegisterRef"]["clientId"].is_string());
    }

    #[test]
    fn numbers_are_consecutive_and_never_reused() {
        let s = with_register();
        let mut seen = vec![];
        for _ in 0..3 {
            s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
            seen.push(s.draft_charge(CASHIER, &cash(11000.0)).unwrap());
        }
        assert_eq!(seen, ["001-001-0000001", "001-001-0000002", "001-001-0000003"]);
    }

    #[test]
    fn charges_the_frozen_price_not_todays() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 2.0).unwrap();
        s.apply_page(
            "products",
            &[json!({ "id": YERBA, "name": "Yerba Mate 500g", "price": 99999, "iva": 10, "barcode": "7790000000001",
            "stock": 50, "updatedAt": "2026-03-01T00:00:00.000Z" })],
        )
        .unwrap();
        let n = s.draft_charge(CASHIER, &cash(22000.0)).unwrap();
        assert_eq!(s.sale_view(CASHIER, Some(&n)).unwrap().unwrap().total, 22000.0);
    }

    #[test]
    fn stock_is_not_decremented() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 4.0).unwrap();
        s.draft_charge(CASHIER, &cash(44000.0)).unwrap();
        assert_eq!(s.product(YERBA).unwrap().unwrap().stock, 50.0);
    }

    #[test]
    fn refuses_an_empty_cart_and_invalid_payments_without_consuming_a_number() {
        let s = with_register();
        assert_eq!(s.draft_charge(CASHIER, &cash(1.0)).unwrap_err().code, "DRAFT_EMPTY");
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        for bad in [vec![], vec![PaymentInput { method: "BITCOIN".into(), amount: 1.0, voucher_identifier: None }], cash(-5.0)] {
            assert_eq!(s.draft_charge(CASHIER, &bad).unwrap_err().code, "INVALID_PAYMENT");
        }
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap(), "001-001-0000001", "failed attempts burned no number");
    }

    #[test]
    fn runs_out_of_numbers_cleanly_and_the_cart_survives() {
        let s = seeded();
        s.tx(|tx| Ok(tx.execute("DELETE FROM number_blocks", [])?)).unwrap();
        s.add_number_block(CHECKOUT, 7, 7).unwrap();
        s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap(), "001-001-0000007");
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap_err().code, "NO_INVOICE_NUMBERS");
        assert_eq!(s.draft_get(CASHIER).unwrap().unwrap().items.len(), 1, "the cashier keeps the cart");
        // a new block makes it work again
        s.add_number_block(CHECKOUT, 50, 60).unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap(), "001-001-0000050");
    }

    #[test]
    fn uses_the_oldest_block_first_and_moves_on_when_it_is_exhausted() {
        let s = seeded();
        s.tx(|tx| Ok(tx.execute("DELETE FROM number_blocks", [])?)).unwrap();
        s.add_number_block(CHECKOUT, 1, 2).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        s.add_number_block(CHECKOUT, 101, 102).unwrap();
        s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
        let mut got = vec![];
        for _ in 0..4 {
            s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
            got.push(s.draft_charge(CASHIER, &cash(11000.0)).unwrap());
        }
        assert_eq!(got, ["001-001-0000001", "001-001-0000002", "001-001-0000101", "001-001-0000102"]);
    }

    /// A failure while storing the command must undo the whole sale: no number consumed, cart intact.
    #[test]
    fn is_atomic_when_the_outbox_write_fails() {
        let s = with_register();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        s.tx(|tx| {
            tx.execute_batch(
                "CREATE TRIGGER boom BEFORE INSERT ON outbox WHEN NEW.type = 'sale.complete' BEGIN SELECT RAISE(ABORT, 'disk full'); END;",
            )?;
            Ok(())
        })
        .unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap_err().code, "DB_ERROR");

        let (sales, txs, next): (i64, i64, i64) = s
            .read(|c| {
                Ok((
                    c.query_row("SELECT COUNT(*) FROM sales WHERE status <> 'DRAFT'", [], |r| r.get(0)).unwrap(),
                    c.query_row("SELECT COUNT(*) FROM transactions", [], |r| r.get(0)).unwrap(),
                    c.query_row("SELECT next_seq FROM number_blocks", [], |r| r.get(0)).unwrap(),
                ))
            })
            .unwrap();
        assert_eq!((sales, txs, next), (0, 0, 1), "nothing half-done");
        assert_eq!(s.draft_get(CASHIER).unwrap().unwrap().items.len(), 1);

        s.tx(|tx| Ok(tx.execute_batch("DROP TRIGGER boom")?)).unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap(), "001-001-0000001");
    }
}

mod invoices {
    use super::*;

    #[test]
    fn views_link_neighbours_and_return_none_when_there_is_nothing() {
        let s = with_register();
        assert!(s.sale_view(CASHIER, None).unwrap().is_none());
        assert!(s.sale_view(CASHIER, Some("001-001-9999999")).unwrap().is_none());
        let mut n = vec![];
        for _ in 0..3 {
            s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
            n.push(s.draft_charge(CASHIER, &cash(11000.0)).unwrap());
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        let latest = s.sale_view(CASHIER, None).unwrap().unwrap();
        assert_eq!((latest.sale_number.as_str(), latest.previous.as_deref(), latest.next), (n[2].as_str(), Some(n[1].as_str()), None));
        let mid = s.sale_view(CASHIER, Some(&n[1])).unwrap().unwrap();
        assert_eq!((mid.previous.as_deref(), mid.next.as_deref()), (Some(n[0].as_str()), Some(n[2].as_str())));
        let first = s.sale_view(CASHIER, Some(&n[0])).unwrap().unwrap();
        assert_eq!((first.previous, first.next.as_deref()), (None, Some(n[1].as_str())));
    }

    #[test]
    fn history_is_paginated_newest_first() {
        let s = with_register();
        for _ in 0..3 {
            s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
            s.draft_charge(CASHIER, &cash(11000.0)).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        let p = s.sales_history(1, 2).unwrap();
        assert_eq!((p.items.len(), p.total_count, p.total_pages), (2, 3, 2));
        assert_eq!(p.items[0].sale_number, "001-001-0000003");
        assert_eq!(s.sales_history(2, 2).unwrap().items.len(), 1);
    }
}

#[test]
fn applying_the_same_page_twice_changes_nothing() {
    let s = seeded();
    let page = fixture()["products"].as_array().unwrap().clone();
    let before = s.search_products(&Default::default()).unwrap().total_count;
    s.apply_page("products", &page).unwrap();
    s.apply_page("products", &page).unwrap();
    assert_eq!(s.search_products(&Default::default()).unwrap().total_count, before);
}

#[test]
fn undelivered_local_changes_are_not_overwritten_by_a_pull() {
    let s = seeded();
    let c = s.create_customer("Local", "4444444-4", None, None, None).unwrap();
    // the cloud sends a row with the same RUC while the local one is still dirty: the edge keeps its version
    let applied = s
        .apply_page(
            "customers",
            &[json!({ "id": "bb0000000000000000000009", "name": "Nube", "ruc": "4444444-4", "updatedAt": "2026-05-01T00:00:00.000Z" })],
        )
        .unwrap();
    assert_eq!(applied, 0);
    assert_eq!(s.customer_by_ruc("4444444-4").unwrap().unwrap().name, "Local");
    assert_eq!(s.customer_by_ruc("4444444-4").unwrap().unwrap().id, c.id);
}
mod inactivity {
    use super::*;

    fn age_session(s: &Store, minutes: i64) {
        let old = edge_store::time::iso(chrono::Utc::now() - chrono::Duration::minutes(minutes));
        s.tx(|tx| Ok(tx.execute("UPDATE sessions SET last_activity_at = ?1", [old])?)).unwrap();
    }

    #[test]
    fn closes_the_register_of_an_idle_cashier_with_an_exact_count_and_logs_them_out() {
        let s = seeded();
        let token = s.login("cajero@pos.com", "caja123", None, None).unwrap().id;
        let reg = s.open_register(CASHIER, CHECKOUT, 1000.0, None).unwrap();
        assert_eq!(s.sweep_inactivity().unwrap(), 0, "active: nothing happens");

        age_session(&s, 31); // timeout of the fixture: 30 minutes
        assert_eq!(s.sweep_inactivity().unwrap(), 1);
        let closed = s.register_by_id(&reg.id).unwrap().unwrap();
        assert_eq!(closed.status, "CLOSED");
        assert_eq!(closed.missing_money.unwrap(), json!({ "cash": 0.0 }));
        assert_eq!(s.session(&token).unwrap_err().code, "SESSION_EXPIRED");
        let last = s.read(|c| edge_store::outbox::list(c, None)).unwrap().pop().unwrap();
        assert_eq!((last.kind.as_str(), last.payload["assumeExactCount"].clone()), ("cashRegister.close", json!(true)));
    }

    #[test]
    fn does_nothing_when_disabled() {
        let s = seeded();
        s.apply_page(
            "settings",
            &[json!({ "id": "x", "name": "inactivity_setting", "values": { "enabled": false }, "updatedAt": "2026-06-01T00:00:00.000Z" })],
        )
        .unwrap();
        s.login("cajero@pos.com", "caja123", None, None).unwrap();
        s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
        age_session(&s, 600);
        assert_eq!(s.sweep_inactivity().unwrap(), 0);
        assert_eq!(s.active_register(CASHIER).unwrap().unwrap().status, "OPEN");
    }
}

#[test]
fn a_cloud_register_that_clashes_with_the_local_open_one_does_not_stall_the_pull() {
    let s = with_register();
    let applied = s
        .apply_page(
            "cash_registers",
            &[json!({ "id": "64b0000000000000000000f1", "checkoutId": CHECKOUT, "openedById": ADMIN, "openedAt": "2026-12-13T10:00:00.000Z",
                      "status": "OPEN", "initialCash": 0, "updatedAt": "2026-12-13T10:00:00.000Z" })],
        )
        .unwrap();
    assert_eq!(applied, 0, "skipped, not an error");
    assert_eq!(s.active_register(CASHIER).unwrap().unwrap().status, "OPEN", "the local register is untouched");
    // a CLOSED cloud register for the same checkout is still stored (history)
    let closed = s
        .apply_page(
            "cash_registers",
            &[json!({ "id": "64b0000000000000000000f2", "checkoutId": CHECKOUT, "openedById": ADMIN, "openedAt": "2026-12-12T10:00:00.000Z",
                      "closedAt": "2026-12-12T18:00:00.000Z", "closedById": ADMIN, "status": "CLOSED", "initialCash": 0, "updatedAt": "2026-12-12T18:00:00.000Z" })],
        )
        .unwrap();
    assert_eq!(closed, 1);
}
