//! Durability: what a crash (kill -9) can and cannot leave behind. The child process is killed in the middle
//! of a charge, after the writes but BEFORE the commit; the parent then reopens the file.

mod common;
use common::*;
use edge_store::Store;

#[test]
fn a_process_killed_in_the_middle_of_a_charge_leaves_no_half_sale() {
    if std::env::var("CRASH_CHILD").is_ok() {
        // CHILD: write a whole sale inside a transaction and die before committing.
        let path = std::env::var("CRASH_DB").unwrap();
        let store = Store::open(std::path::Path::new(&path)).unwrap();
        let conn = store.lock();
        conn.execute_batch("BEGIN IMMEDIATE").unwrap();
        conn.execute("UPDATE number_blocks SET next_seq = next_seq + 1", []).unwrap();
        conn.execute("UPDATE sales SET status = 'COMPLETED', sale_number = '001-001-0000001' WHERE status = 'DRAFT'", []).unwrap();
        // Die without running destructors or committing, like a power cut (exit code 137 = killed by SIGKILL).
        // Not bort(): it leaves a core dump file in the working directory.
        std::process::exit(137);
    }

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("edge.db");
    {
        let s = Store::open(&path).unwrap();
        s.seed(&fixture()).unwrap();
        s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
    }
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["a_process_killed_in_the_middle_of_a_charge_leaves_no_half_sale", "--exact", "--nocapture"])
        .env("CRASH_CHILD", "1")
        .env("CRASH_DB", &path)
        .status()
        .unwrap();
    assert!(!status.success(), "the child must have died");

    let s = Store::open(&path).unwrap();
    let (completed, next): (i64, i64) = s
        .read(|c| {
            Ok((
                c.query_row("SELECT COUNT(*) FROM sales WHERE status = 'COMPLETED'", [], |r| r.get(0)).unwrap(),
                c.query_row("SELECT next_seq FROM number_blocks", [], |r| r.get(0)).unwrap(),
            ))
        })
        .unwrap();
    assert_eq!((completed, next), (0, 1), "the uncommitted sale and its number vanished");
    assert_eq!(s.draft_get(CASHIER).unwrap().unwrap().items.len(), 1, "the cart is intact");
    assert_eq!(s.draft_charge(CASHIER, &[]).unwrap_err().code, "INVALID_PAYMENT");
}

#[test]
fn a_committed_sale_survives_reopening_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("edge.db");
    let number = {
        let s = Store::open(&path).unwrap();
        s.seed(&fixture()).unwrap();
        s.open_register(CASHIER, CHECKOUT, 0.0, None).unwrap();
        s.draft_add_item(CASHIER, YERBA, 1.0).unwrap();
        s.draft_charge(CASHIER, &[edge_store::sales::PaymentInput { method: "CASH".into(), amount: 11000.0, voucher_identifier: None }])
            .unwrap()
    };
    let s = Store::open(&path).unwrap();
    assert!(s.sale_view(CASHIER, Some(&number)).unwrap().is_some());
    assert_eq!(s.read(edge_store::outbox::counts).unwrap().0, 2, "open register + sale are waiting to sync");
}
