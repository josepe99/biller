//! Contract tests: the SAME schema and fixtures the cloud tests use (`sync-protocol/`).
//! Everything the edge sends must validate, and every row the cloud may send must be accepted by the edge.

mod common;
use common::*;
use serde_json::{json, Value};

fn root() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../sync-protocol")
}

fn load(rel: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(root().join(rel)).unwrap()).unwrap()
}

fn validator(def: &str) -> jsonschema::Validator {
    let schema = load("schemas/sync.schema.json");
    let wrapper = json!({ "$schema": schema["$schema"], "$defs": schema["$defs"], "$ref": format!("#/$defs/{def}") });
    jsonschema::validator_for(&wrapper).unwrap_or_else(|e| panic!("schema {def}: {e}"))
}

#[test]
fn the_valid_fixtures_validate_and_the_invalid_ones_do_not() {
    for file in ["fixtures/valid.json", "fixtures/valid-entities.json"] {
        for case in load(file)["cases"].as_array().unwrap() {
            let v = validator(case["schema"].as_str().unwrap());
            assert!(v.is_valid(&case["value"]), "{file}: {} should be valid", case["name"]);
        }
    }
    for case in load("fixtures/invalid.json")["cases"].as_array().unwrap() {
        let v = validator(case["schema"].as_str().unwrap());
        assert!(!v.is_valid(&case["value"]), "invalid fixture accepted: {}", case["name"]);
    }
}

/// Every row shape in the fixtures can be ingested by the edge (no field it cannot map).
#[test]
fn the_edge_ingests_every_valid_pull_row() {
    let s = store();
    let mut seen = 0;
    for file in ["fixtures/valid.json", "fixtures/valid-entities.json"] {
        for case in load(file)["cases"].as_array().unwrap() {
            if case["schema"] != "PullResponse" {
                continue;
            }
            let page = &case["value"];
            let entity = page["entity"].as_str().unwrap();
            let items = page["items"].as_array().unwrap();
            s.apply_pull_page(entity, items, page["nextCursor"].as_str()).unwrap_or_else(|e| panic!("{file} {entity}: {e}"));
            seen += items.len();
        }
    }
    assert!(seen >= 10, "the fixtures should exercise many rows, got {seen}");
}

/// Commands built by the real operations validate against the contract: register, customer, sale (with a
/// non-cash payment, a customer and a removed line) and close.
#[test]
fn every_command_the_edge_produces_matches_the_schema() {
    let s = store();
    let c = s.create_customer("Cliente Contrato", "1212121-2", Some("c@x.com"), Some("0981"), Some("Calle 1")).unwrap();
    s.draft_add_item(CASHIER, YERBA, 2.0).unwrap();
    s.draft_add_item(CASHIER, "aa0000000000000000000002", 1.0).unwrap();
    s.draft_set_customer(CASHIER, Some(&c.id)).unwrap();
    s.draft_remove_item(CASHIER, "aa0000000000000000000002", "admin123").unwrap();
    s.draft_charge(
        CASHIER,
        &[
            edge_store::sales::PaymentInput { method: "CASH".into(), amount: 10000.0, voucher_identifier: None },
            edge_store::sales::PaymentInput { method: "DEBIT_CARD".into(), amount: 12000.0, voucher_identifier: Some("V9".into()) },
        ],
    )
    .unwrap();
    let reg = s.active_register(CASHIER).unwrap().unwrap();
    s.close_register(&reg.id, CASHIER, &serde_json::Map::new(), Some("fin"), true).unwrap();

    let commands: Vec<Value> =
        all(&s).iter().map(|r| json!({ "id": r.id, "type": r.kind, "occurredAt": r.occurred_at, "payload": r.payload })).collect();
    let kinds: Vec<&str> = commands.iter().map(|c| c["type"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["cashRegister.open", "customer.upsert", "sale.complete", "cashRegister.close"]);

    let v = validator("PushRequest");
    let body = json!({ "commands": commands });
    let errors: Vec<String> = v.iter_errors(&body).map(|e| format!("{} at {}", e, e.instance_path)).collect();
    assert!(errors.is_empty(), "{errors:#?}");
}

#[test]
fn requests_the_edge_makes_validate() {
    assert!(validator("PairRequest").is_valid(&json!({ "code": "ABCD-EF12", "name": "Local Centro", "version": "0.1.0" })));
    assert!(validator("NumberBlockRequest").is_valid(&json!({ "checkoutId": CHECKOUT, "size": 200 })));
    assert!(!validator("NumberBlockRequest").is_valid(&json!({ "checkoutId": CHECKOUT, "size": 5000 })));
}
