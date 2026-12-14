mod common;
use common::*;
use edge_sync::CloudError;
use serde_json::{json, Value};
use wiremock::matchers::{header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn mount_time(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path("/api/sync/time"))
        .respond_with(|_: &wiremock::Request| {
            ResponseTemplate::new(200).set_body_json(json!({ "serverTime": edge_store::time::now_iso() }))
        })
        .mount(server)
        .await;
}

async fn mount_empty_pulls(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path("/api/sync/pull"))
        .respond_with(|req: &wiremock::Request| {
            let entity = req.url.query_pairs().find(|(k, _)| k == "entity").map(|(_, v)| v.to_string()).unwrap_or_default();
            ResponseTemplate::new(200).set_body_json(empty_pull(&entity))
        })
        .mount(server)
        .await;
}

mod push {
    use super::*;

    #[tokio::test]
    async fn sends_commands_in_order_with_credentials_and_records_the_verdicts() {
        let (s, server) = (store(), MockServer::start().await);
        let number = sell(&s);
        let expected: Vec<String> = all(&s).iter().map(|r| r.id.clone()).collect();
        assert_eq!(expected.len(), 2); // register + sale

        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .and(header("authorization", format!("Bearer {}", "k".repeat(40)).as_str()))
            .and(header("x-edge-id", "e0000000000000000000000e"))
            .respond_with(|req: &wiremock::Request| {
                ResponseTemplate::new(200).set_body_json(applied_for(&req.body_json::<Value>().unwrap()))
            })
            .expect(1)
            .mount(&server)
            .await;

        engine(s.clone(), &server).push_all().await.unwrap();

        let received = server.received_requests().await.unwrap();
        let body: Value = received[0].body_json().unwrap();
        let sent: Vec<String> = body["commands"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap().to_string()).collect();
        assert_eq!(sent, expected, "FIFO: the register opens before the sale is sent");
        assert_eq!(body["commands"][1]["payload"]["saleNumber"], number.as_str());

        assert!(pending(&s).is_empty());
        let rows = all(&s);
        assert!(rows.iter().all(|r| r.status == "applied" && r.cloud_id.is_some()));
        // the cloud ids are learned by the local rows
        let (reg_cloud, sale_cloud): (Option<String>, Option<String>) = s
            .read(|c| {
                Ok((
                    c.query_row("SELECT cloud_id FROM cash_registers", [], |r| r.get(0)).unwrap(),
                    c.query_row("SELECT cloud_id FROM sales WHERE status='COMPLETED'", [], |r| r.get(0)).unwrap(),
                ))
            })
            .unwrap();
        assert!(reg_cloud.is_some() && sale_cloud.is_some());
    }

    #[tokio::test]
    async fn a_lost_response_is_resent_with_the_same_ids_and_never_duplicated_locally() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        // 1st answer is lost (server error after the cloud applied the batch); 2nd works
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(ResponseTemplate::new(503))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                ResponseTemplate::new(200).set_body_json(applied_for(&req.body_json::<Value>().unwrap()))
            })
            .mount(&server)
            .await;
        let e = engine(s.clone(), &server);

        assert_eq!(e.push_all().await.unwrap_err(), CloudError::Unavailable(503));
        assert_eq!(pending(&s).len(), 2, "nothing lost: back to pending");
        e.push_all().await.unwrap();

        let reqs: Vec<Value> = server.received_requests().await.unwrap().iter().map(|r| r.body_json().unwrap()).collect();
        assert_eq!(reqs.len(), 2);
        assert_eq!(reqs[0]["commands"], reqs[1]["commands"], "identical ids and payloads: the cloud deduplicates by id");
        assert!(pending(&s).is_empty());
    }

    #[tokio::test]
    async fn network_down_keeps_everything_and_reports_offline() {
        let s = store();
        sell(&s);
        // a port nobody listens on
        let uri = {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            format!("http://{}", l.local_addr().unwrap())
        };
        let client = edge_sync::CloudClient::new(&uri, Some(("e".into(), "k".into()))).unwrap();
        let e = edge_sync::Engine::new(s.clone(), client, edge_sync::SyncHandle::new(), fast_cfg());

        let err = e.cycle().await.unwrap_err();
        assert!(matches!(err, CloudError::Network(_)), "{err:?}");
        assert_eq!(pending(&s).len(), 2);
        let st = e.handle.snapshot();
        assert!(!st.online && st.consecutive_failures == 1 && st.last_error.is_some());
        // the local app keeps working offline
        sell(&s);
        assert_eq!(pending(&s).len(), 3);
    }

    #[tokio::test]
    async fn rejected_commands_are_kept_with_their_reason() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                let body = req.body_json::<Value>().unwrap();
                let cmds = body["commands"].as_array().unwrap();
                ResponseTemplate::new(200).set_body_json(json!({ "results": [
                { "id": cmds[0]["id"], "status": "REJECTED", "code": "CASH_REGISTER_CONFLICT", "message": "caja ya abierta" },
                { "id": cmds[1]["id"], "status": "REJECTED", "code": "DEPENDENCY_REJECTED", "message": "depende de una caja rechazada" },
            ]}))
            })
            .mount(&server)
            .await;
        engine(s.clone(), &server).push_all().await.unwrap();

        let rows = all(&s);
        assert_eq!(
            rows.iter().map(|r| (r.status.as_str(), r.code.as_deref())).collect::<Vec<_>>(),
            vec![("rejected", Some("CASH_REGISTER_CONFLICT")), ("rejected", Some("DEPENDENCY_REJECTED"))]
        );
        assert!(pending(&s).is_empty(), "a rejected command does not block the queue");
        let list = s.read(|c| edge_store::outbox::list(c, Some("rejected"))).unwrap();
        assert_eq!(list[0].message.as_deref(), Some("caja ya abierta"));
    }

    #[tokio::test]
    async fn a_batch_the_cloud_calls_invalid_is_split_to_find_the_bad_command() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        let ids: Vec<String> = all(&s).iter().map(|r| r.id.clone()).collect();
        let bad = ids[1].clone();
        let bad2 = bad.clone();
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(move |req: &wiremock::Request| {
                let body = req.body_json::<Value>().unwrap();
                let cmds = body["commands"].as_array().unwrap();
                if cmds.iter().any(|c| c["id"] == bad2.as_str()) {
                    return ResponseTemplate::new(400).set_body_json(json!({ "code": "INVALID_PAYLOAD", "message": "payload inválido" }));
                }
                ResponseTemplate::new(200).set_body_json(applied_for(&body))
            })
            .mount(&server)
            .await;
        engine(s.clone(), &server).push_all().await.unwrap();

        let rows = all(&s);
        assert_eq!(rows[0].status, "applied");
        assert_eq!((rows[1].status.as_str(), rows[1].code.as_deref()), ("rejected", Some("INVALID_PAYLOAD")));
    }

    #[tokio::test]
    async fn sends_big_queues_in_batches() {
        let (s, server) = (store(), MockServer::start().await);
        for _ in 0..7 {
            sell(&s);
        }
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                ResponseTemplate::new(200).set_body_json(applied_for(&req.body_json::<Value>().unwrap()))
            })
            .mount(&server)
            .await;
        let mut e = engine(s.clone(), &server);
        e.cfg.push_batch = 3;
        e.push_all().await.unwrap();
        let sizes: Vec<usize> = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .map(|r| {
                let v: Value =
                    serde_json::from_slice(&r.body).unwrap_or_else(|e| panic!("{e}: {:?} {}", String::from_utf8_lossy(&r.body), r.url));
                v["commands"].as_array().unwrap().len()
            })
            .collect();
        assert_eq!(sizes, vec![3, 3, 2]); // 1 register + 7 sales
        assert!(pending(&s).is_empty());
    }

    #[tokio::test]
    async fn commands_in_flight_when_the_process_died_go_back_to_pending() {
        let s = store();
        sell(&s);
        let taken = s.outbox_take_batch(10).unwrap();
        assert_eq!(taken.len(), 2);
        assert!(pending(&s).is_empty());
        assert_eq!(s.outbox_requeue_inflight().unwrap(), 2);
        assert_eq!(pending(&s).len(), 2);
    }
}

mod pull {
    use super::*;

    fn page(entity: &str, items: Value, next: Option<&str>, more: bool) -> Value {
        json!({ "entity": entity, "items": items, "nextCursor": next, "hasMore": more, "serverTime": "2026-12-14T12:00:00.000Z" })
    }

    fn product(id: &str, name: &str, barcode: &str) -> Value {
        json!({ "id": id, "name": name, "description": null, "price": 5000, "barcode": barcode, "stock": 3, "categoryId": null, "discount": 0, "unity": "UN", "iva": 10, "deletedAt": null, "updatedAt": "2026-12-10T00:00:00.000Z" })
    }

    #[tokio::test]
    async fn pages_are_applied_and_the_cursor_moves_with_them() {
        let (s, server) = (store(), MockServer::start().await);
        mount_empty_pulls(&server).await;
        // products: 2 pages (more specific mocks win over the generic empty one)
        Mock::given(method("GET"))
            .and(path("/api/sync/pull"))
            .and(query_param("entity", "products"))
            .and(query_param("cursor", "c1"))
            .respond_with(ResponseTemplate::new(200).set_body_json(page(
                "products",
                json!([product("aa00000000000000000000b2", "Segundo", "222")]),
                Some("c2"),
                false,
            )))
            .with_priority(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/api/sync/pull"))
            .and(query_param("entity", "products"))
            .respond_with(ResponseTemplate::new(200).set_body_json(page(
                "products",
                json!([product("aa00000000000000000000b1", "Primero", "111")]),
                Some("c1"),
                true,
            )))
            .with_priority(2)
            .mount(&server)
            .await;

        engine(s.clone(), &server).pull_all().await.unwrap();
        assert_eq!(s.product_by_barcode("111").unwrap().unwrap().name, "Primero");
        assert_eq!(s.product_by_barcode("222").unwrap().unwrap().name, "Segundo");
        assert_eq!(s.cursor("products").unwrap().as_deref(), Some("c2"));
    }

    #[tokio::test]
    async fn the_next_cycle_resumes_from_the_saved_cursor() {
        let (s, server) = (store(), MockServer::start().await);
        s.apply_pull_page("products", &[], Some("saved-cursor")).unwrap();
        mount_empty_pulls(&server).await;
        engine(s.clone(), &server).pull_all().await.unwrap();
        let asked = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .find(|r| r.url.query().unwrap_or("").contains("entity=products"))
            .unwrap()
            .url
            .query()
            .unwrap()
            .to_string();
        assert!(asked.contains("cursor=saved-cursor"), "{asked}");
    }

    #[tokio::test]
    async fn a_failing_page_leaves_neither_rows_nor_cursor_behind() {
        let s = store();
        let before = s.cursor("products").unwrap();
        // second row is invalid (no price): the whole page is rolled back
        let rows = vec![
            product("aa00000000000000000000c1", "Bueno", "333"),
            json!({ "id": "aa00000000000000000000c2", "name": "Malo", "updatedAt": "2026-12-10T00:00:00.000Z" }),
        ];
        assert!(s.apply_pull_page("products", &rows, Some("new")).is_err());
        assert!(s.product_by_barcode("333").unwrap().is_none());
        assert_eq!(s.cursor("products").unwrap(), before);
    }

    #[tokio::test]
    async fn tombstones_remove_rows_and_a_deleted_user_loses_the_session() {
        let (s, server) = (store(), MockServer::start().await);
        let token = s.login("cajero@pos.com", "caja123", None, None).unwrap().id;
        mount_empty_pulls(&server).await;
        Mock::given(method("GET"))
            .and(path("/api/sync/pull"))
            .and(query_param("entity", "tombstones"))
            .respond_with(ResponseTemplate::new(200).set_body_json(page(
                "tombstones",
                json!([
                    { "id": "t1", "entity": "products", "entityId": YERBA, "deletedAt": "2026-12-12T00:00:00.000Z" },
                    { "id": "t2", "entity": "users", "entityId": CASHIER, "deletedAt": "2026-12-12T00:00:00.000Z" },
                ]),
                Some("t"),
                false,
            )))
            .with_priority(1)
            .mount(&server)
            .await;
        engine(s.clone(), &server).pull_all().await.unwrap();
        assert!(s.product(YERBA).unwrap().is_none());
        assert_eq!(s.session(&token).unwrap_err().code, "SESSION_EXPIRED");
    }

    #[tokio::test]
    async fn a_password_changed_in_the_cloud_takes_effect_after_the_pull() {
        let (s, server) = (store(), MockServer::start().await);
        let new_hash = edge_store::auth::hash_password("nueva-clave").unwrap();
        mount_empty_pulls(&server).await;
        Mock::given(method("GET")).and(path("/api/sync/pull")).and(query_param("entity", "users"))
            .respond_with(ResponseTemplate::new(200).set_body_json(page("users", json!([
                { "id": CASHIER, "email": "cajero@pos.com", "name": "Carla", "lastname": "Cajera", "password": new_hash, "role": "USER", "deletedAt": null, "updatedAt": "2026-12-13T00:00:00.000Z" }
            ]), Some("u"), false)))
            .with_priority(1).mount(&server).await;
        engine(s.clone(), &server).pull_all().await.unwrap();
        assert!(s.login("cajero@pos.com", "caja123", None, None).is_err(), "the old password no longer works");
        assert!(s.login("cajero@pos.com", "nueva-clave", None, None).is_ok());
    }

    #[tokio::test]
    async fn local_unsent_customer_is_not_overwritten_and_learns_its_cloud_id_after_push() {
        let (s, server) = (store(), MockServer::start().await);
        let local = s.create_customer("Local", "7000000-1", None, None, None).unwrap();
        // (S10) the cloud already had a customer with that RUC: it answers APPLIED with that customer's id
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                let body = req.body_json::<Value>().unwrap();
                let results: Vec<Value> = body["commands"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|c| json!({ "id": c["id"], "status": "APPLIED", "cloudId": "64b0000000000000000000aa" }))
                    .collect();
                ResponseTemplate::new(200).set_body_json(json!({ "results": results }))
            })
            .mount(&server)
            .await;
        mount_empty_pulls(&server).await;
        Mock::given(method("GET")).and(path("/api/sync/pull")).and(query_param("entity", "customers"))
            .respond_with(ResponseTemplate::new(200).set_body_json(page("customers", json!([
                { "id": "64b0000000000000000000aa", "name": "Existente en la nube", "email": null, "phone": null, "address": null, "ruc": "7000000-1", "deletedAt": null, "updatedAt": "2026-12-13T00:00:00.000Z" }
            ]), Some("c"), false)))
            .with_priority(1).mount(&server).await;
        let e = engine(s.clone(), &server);

        // before the push the local version wins
        e.pull_all().await.unwrap();
        assert_eq!(s.customer_by_ruc("7000000-1").unwrap().unwrap().name, "Local");

        e.push_all().await.unwrap();
        let cloud: Option<String> =
            s.read(|c| Ok(c.query_row("SELECT cloud_id FROM customers WHERE id = ?1", [&local.id], |r| r.get(0)).unwrap())).unwrap();
        assert_eq!(cloud.as_deref(), Some("64b0000000000000000000aa"));
        // from now on the cloud's data is applied to the SAME local row (no duplicate)
        s.apply_pull_page("customers", &[json!({ "id": "64b0000000000000000000aa", "name": "Existente en la nube", "ruc": "7000000-1", "updatedAt": "2026-12-14T00:00:00.000Z" })], None).unwrap();
        let rows: i64 =
            s.read(|c| Ok(c.query_row("SELECT COUNT(*) FROM customers WHERE ruc = '7000000-1'", [], |r| r.get(0)).unwrap())).unwrap();
        assert_eq!(rows, 1);
        assert_eq!(s.customer_by_ruc("7000000-1").unwrap().unwrap().name, "Existente en la nube");
    }
}

mod blocks {
    use super::*;

    fn block_reply(from: i64, to: i64) -> Value {
        json!({ "blockId": format!("64b0000000000000000{from:05x}"), "checkoutId": CHECKOUT, "prefix": "001", "middle": "001", "fromSeq": from, "toSeq": to })
    }

    #[tokio::test]
    async fn asks_for_numbers_only_when_they_are_running_low() {
        let (s, server) = (store(), MockServer::start().await); // the fixture block has 100 numbers
        Mock::given(method("POST"))
            .and(path("/api/sync/number-blocks"))
            .respond_with(ResponseTemplate::new(200).set_body_json(block_reply(1001, 1100)))
            .expect(1)
            .mount(&server)
            .await;
        let e = engine(s.clone(), &server);

        e.refill_blocks().await.unwrap(); // plenty left: no request
        assert!(server.received_requests().await.unwrap().is_empty());

        // sell until under 20 %
        s.tx(|tx| Ok(tx.execute("UPDATE number_blocks SET next_seq = 90", [])?)).unwrap();
        e.refill_blocks().await.unwrap();
        let reports = s.block_reports().unwrap();
        assert_eq!(reports[0].remaining, 11 + 100);
        e.refill_blocks().await.unwrap(); // now plenty again: still one request in total
    }

    #[tokio::test]
    async fn the_same_block_answered_twice_is_stored_once() {
        let s = store();
        s.store_block(CHECKOUT, "64b000000000000000000b01", 500, 599).unwrap();
        s.store_block(CHECKOUT, "64b000000000000000000b01", 500, 599).unwrap();
        assert_eq!(s.blocks_of(CHECKOUT).unwrap().len(), 2); // fixture block + this one
    }

    #[tokio::test]
    async fn a_new_block_lets_the_cashier_sell_again_after_running_out() {
        let (s, server) = (store(), MockServer::start().await);
        s.tx(|tx| Ok(tx.execute("UPDATE number_blocks SET next_seq = to_seq + 1", [])?)).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap_err().code, "NO_INVOICE_NUMBERS");
        Mock::given(method("POST"))
            .and(path("/api/sync/number-blocks"))
            .respond_with(ResponseTemplate::new(200).set_body_json(block_reply(2001, 2100)))
            .mount(&server)
            .await;
        engine(s.clone(), &server).refill_blocks().await.unwrap();
        assert_eq!(s.draft_charge(CASHIER, &cash(11000.0)).unwrap(), "001-001-0002001");
    }

    #[tokio::test]
    async fn the_cloud_refusing_a_block_is_reported_not_hidden() {
        let (s, server) = (store(), MockServer::start().await);
        s.tx(|tx| Ok(tx.execute("UPDATE number_blocks SET next_seq = to_seq + 1", [])?)).unwrap();
        Mock::given(method("POST"))
            .and(path("/api/sync/number-blocks"))
            .respond_with(ResponseTemplate::new(403).set_body_json(json!({ "code": "CHECKOUT_NOT_OWNED", "message": "x" })))
            .mount(&server)
            .await;
        let err = engine(s.clone(), &server).refill_blocks().await.unwrap_err();
        assert!(matches!(err, CloudError::Rejected { status: 403, .. }), "{err:?}");
    }
}

mod lifecycle {
    use super::*;

    #[tokio::test]
    async fn a_full_cycle_pushes_pulls_and_reports_online() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        mount_time(&server).await;
        mount_empty_pulls(&server).await;
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                ResponseTemplate::new(200).set_body_json(applied_for(&req.body_json::<Value>().unwrap()))
            })
            .mount(&server)
            .await;
        let e = engine(s.clone(), &server);
        e.cycle().await.unwrap();
        let st = e.handle.snapshot();
        assert!(st.online && st.last_ok_at.is_some() && st.last_push_at.is_some() && st.last_pull_at.is_some());
        assert_eq!(st.consecutive_failures, 0);
        assert!(st.clock_drift_seconds.unwrap().abs() <= 2);
    }

    #[tokio::test]
    async fn a_clock_that_is_off_is_measured() {
        let (s, server) = (store(), MockServer::start().await);
        let past = (chrono::Utc::now() - chrono::Duration::minutes(7)).to_rfc3339();
        Mock::given(method("GET"))
            .and(path("/api/sync/time"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "serverTime": past })))
            .mount(&server)
            .await;
        let e = engine(s, &server);
        e.check_clock().await.unwrap();
        let drift = e.handle.snapshot().clock_drift_seconds.unwrap();
        assert!((drift - 420).abs() <= 2, "{drift}");
    }

    #[tokio::test]
    async fn a_revoked_server_stops_syncing_and_keeps_its_data() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        Mock::given(method("GET"))
            .and(path("/api/sync/time"))
            .respond_with(ResponseTemplate::new(403).set_body_json(json!({ "code": "EDGE_REVOKED", "message": "x" })))
            .mount(&server)
            .await;
        let e = engine(s.clone(), &server);
        assert_eq!(e.cycle().await.unwrap_err(), CloudError::Revoked);
        assert!(e.handle.snapshot().revoked);
        assert_eq!(pending(&s).len(), 2, "data intact");

        // the loop itself exits instead of hammering the cloud
        let (_tx, rx) = tokio::sync::watch::channel(false);
        tokio::time::timeout(std::time::Duration::from_secs(5), e.run(rx)).await.expect("run() must return after a revocation");
        // and the local sale still works
        sell(&s);
    }

    #[tokio::test]
    async fn bad_credentials_are_reported_as_such() {
        let (s, server) = (store(), MockServer::start().await);
        Mock::given(method("GET"))
            .and(path("/api/sync/time"))
            .respond_with(ResponseTemplate::new(401).set_body_json(json!({ "code": "UNAUTHORIZED", "message": "x" })))
            .mount(&server)
            .await;
        assert_eq!(engine(s, &server).cycle().await.unwrap_err(), CloudError::Unauthorized);
    }

    #[tokio::test]
    async fn backoff_grows_and_is_capped() {
        let (s, server) = (store(), MockServer::start().await);
        let e = engine(s, &server);
        let mut waits = vec![];
        for _ in 0..8 {
            e.handle.update(|st| st.consecutive_failures += 1);
            waits.push(e.backoff());
        }
        assert!(waits.windows(2).all(|w| w[0] <= w[1]), "never shrinks while failing: {waits:?}");
        assert_eq!(*waits.last().unwrap(), e.cfg.max_backoff);
    }

    #[tokio::test]
    async fn run_recovers_by_itself_when_the_cloud_comes_back() {
        let (s, server) = (store(), MockServer::start().await);
        sell(&s);
        // down for the first two cycles, then healthy
        Mock::given(method("GET"))
            .and(path("/api/sync/time"))
            .respond_with(ResponseTemplate::new(503))
            .up_to_n_times(2)
            .with_priority(1)
            .mount(&server)
            .await;
        mount_time(&server).await;
        mount_empty_pulls(&server).await;
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(|req: &wiremock::Request| {
                ResponseTemplate::new(200).set_body_json(applied_for(&req.body_json::<Value>().unwrap()))
            })
            .mount(&server)
            .await;
        let e = std::sync::Arc::new(engine(s.clone(), &server));
        let (tx, rx) = tokio::sync::watch::channel(false);
        let runner = {
            let e = e.clone();
            tokio::spawn(async move { e.run(rx).await })
        };
        for _ in 0..100 {
            if pending(&s).is_empty() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        let _ = tx.send(true);
        runner.await.unwrap();
        assert!(pending(&s).is_empty(), "synced by itself after the outage");
        assert!(e.handle.snapshot().online);
    }
}
