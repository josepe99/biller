//! Model test: a fake cloud that is idempotent per command id, with failures injected at random (the response is
//! lost after the cloud applied, the request fails before it, only a prefix of the batch is applied...).
//! Whatever the failures, after the engine retries until the queue is empty:
//!   * every command was applied by the cloud EXACTLY ONCE,
//!   * in the order the cashier created them (FIFO),
//!   * and the edge holds no pending command.

mod common;
use common::*;
use proptest::prelude::*;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

#[derive(Default)]
struct FakeCloud {
    /// command id -> cloud id (idempotency record)
    seen: HashMap<String, String>,
    /// ids in the order they were FIRST applied
    order: Vec<String>,
    requests: usize,
}

impl FakeCloud {
    fn apply(&mut self, id: &str) -> String {
        if let Some(cloud_id) = self.seen.get(id) {
            return cloud_id.clone();
        }
        let cloud_id = format!("64b00000000000{:010x}", self.order.len() + 1);
        self.seen.insert(id.to_string(), cloud_id.clone());
        self.order.push(id.to_string());
        cloud_id
    }
}

fn run_case(sales: usize, batch: usize, failures: Vec<u8>) {
    let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    rt.block_on(async move {
        let (s, server) = (store(), MockServer::start().await);
        for _ in 0..sales {
            sell(&s);
        }
        let created: Vec<String> = all(&s).iter().map(|r| r.id.clone()).collect();

        let cloud = Arc::new(Mutex::new(FakeCloud::default()));
        let plan = Arc::new(failures);
        let c = cloud.clone();
        Mock::given(method("POST"))
            .and(path("/api/sync/push"))
            .respond_with(move |req: &wiremock::Request| {
                let body: Value = req.body_json().unwrap();
                let cmds = body["commands"].as_array().unwrap();
                let mut cloud = c.lock().unwrap();
                let n = cloud.requests;
                cloud.requests += 1;
                // after the planned failures are used up the cloud behaves
                let mode = plan.get(n).copied().unwrap_or(0) % 4;
                let apply = |cloud: &mut FakeCloud, upto: usize| -> Vec<Value> {
                    cmds.iter()
                        .take(upto)
                        .map(|c| json!({ "id": c["id"], "status": "APPLIED", "cloudId": cloud.apply(c["id"].as_str().unwrap()) }))
                        .collect()
                };
                match mode {
                    0 => ResponseTemplate::new(200).set_body_json(json!({ "results": apply(&mut cloud, cmds.len()) })),
                    1 => {
                        apply(&mut cloud, cmds.len()); // applied, but the answer never arrives
                        ResponseTemplate::new(503)
                    }
                    2 => ResponseTemplate::new(503), // failed before applying anything
                    _ => {
                        apply(&mut cloud, cmds.len() / 2); // only a prefix was applied, then it died
                        ResponseTemplate::new(500)
                    }
                }
            })
            .mount(&server)
            .await;

        let mut e = engine(s.clone(), &server);
        e.cfg.push_batch = batch;
        for _ in 0..400 {
            let _ = e.push_all().await;
            if pending(&s).is_empty() {
                break;
            }
        }

        let cloud = cloud.lock().unwrap();
        assert!(pending(&s).is_empty(), "the queue must drain");
        assert_eq!(cloud.order, created, "each command applied exactly once, in creation order");
        assert!(all(&s).iter().all(|r| r.status == "applied" && r.cloud_id.is_some()));
    });
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 40, ..ProptestConfig::default() })]

    #[test]
    fn exactly_once_and_in_order_under_random_failures(
        sales in 1usize..8,
        batch in 1usize..6,
        failures in prop::collection::vec(0u8..4, 0..14),
    ) {
        run_case(sales, batch, failures);
    }
}

#[test]
fn the_worst_case_every_response_lost_once_still_delivers() {
    // every request is applied but its answer is lost, 12 times in a row
    run_case(5, 2, vec![1; 12]);
}
